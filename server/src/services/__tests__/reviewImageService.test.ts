// src/services/__tests__/reviewImageService.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'events';
import http from 'http';
import https from 'https';
import dns from 'dns/promises';
import {
    parseReviewImageUrls,
    isPrivateAddress,
    assertPublicUrl,
    downloadReviewImage,
    MAX_REVIEW_IMAGES,
    MAX_IMAGE_BYTES
} from '../reviewImageService.js';

vi.mock('dns/promises');
vi.mock('http');
vi.mock('https');

const mockLookup = (addresses: string[]) =>
    vi.mocked(dns.lookup).mockResolvedValue(addresses.map((address) => ({ address, family: 4 })) as any);

// --- Fake transport ----------------------------------------------------------
// The service talks to `http.request`/`https.request` directly (DNS-pinned via
// a custom `lookup`), so the transport is simulated with fake request/response
// streams. All emissions are deferred to `process.nextTick` because the
// service attaches its `error` handler *after* `request()` returns; emitting
// synchronously inside the mock would crash on an unhandled 'error' event.

class FakeRequest extends EventEmitter {
    endCalls = 0;
    destroyed = false;
    destroyedError: Error | undefined;

    end(): this {
        this.endCalls += 1;
        return this;
    }

    destroy(err?: Error): this {
        if (this.destroyed) return this;
        this.destroyed = true;
        this.destroyedError = err;
        // Real requests emit 'error' (with the given error) asynchronously.
        process.nextTick(() => this.emit('error', err ?? new Error('socket hang up')));
        return this;
    }
}

class FakeResponse extends EventEmitter {
    resumeCalls = 0;
    destroyCalls = 0;

    constructor(
        public statusCode: number,
        public headers: Record<string, string> = {}
    ) {
        super();
    }

    resume(): this {
        this.resumeCalls += 1;
        return this;
    }

    destroy(): this {
        this.destroyCalls += 1;
        // Real streams emit 'close' after destroy; readWithLimit guards against
        // double settlement via its `finished` flag.
        this.emit('close');
        return this;
    }

    send(chunks: Buffer[], closeWithoutEnd = false): void {
        for (const chunk of chunks) this.emit('data', chunk);
        if (closeWithoutEnd) {
            this.emit('close');
        } else {
            this.emit('end');
        }
    }
}

type ResponseSpec =
    | { kind: 'status'; status: number; headers?: Record<string, string>; bodyChunks?: Buffer[]; closeWithoutEnd?: boolean }
    | { kind: 'error'; error: Error }
    | { kind: 'hang' };

interface RecordedCall {
    options: any;
    isHttps: boolean;
    req: FakeRequest;
    res: FakeResponse;
}

/**
 * Installs fake `http.request`/`https.request` implementations that walk
 * `plans` in order; once plans run out the last one is reused (for redirect
 * loops). Returns the recorded calls so tests can assert request options,
 * DNS pinning and `req.end()` usage.
 */
const installTransport = (plans: ResponseSpec[]) => {
    if (plans.length === 0) throw new Error('installTransport requires at least one plan');
    const requestCalls: RecordedCall[] = [];
    let callIndex = 0;

    const handleRequest = (isHttps: boolean, options: any, callback?: (res: http.IncomingMessage) => void) => {
        const spec = plans[Math.min(callIndex, plans.length - 1)];
        callIndex += 1;

        const req = new FakeRequest();
        const res = new FakeResponse(spec.kind === 'status' ? spec.status : 200, spec.kind === 'status' ? spec.headers ?? {} : {});
        requestCalls.push({ options, isHttps, req, res });

        process.nextTick(() => {
            if (spec.kind === 'hang') return;
            if (spec.kind === 'error') {
                req.emit('error', spec.error);
                return;
            }
            callback?.(res as unknown as http.IncomingMessage);
            process.nextTick(() => {
                res.send(spec.bodyChunks ?? [], spec.closeWithoutEnd === true);
            });
        });

        return req;
    };

    // `isHttps` is derived from which module received the call.
    vi.mocked(http.request).mockImplementation(((options: any, callback?: (res: http.IncomingMessage) => void) =>
        handleRequest(false, options, callback)) as any);
    vi.mocked(https.request).mockImplementation(((options: any, callback?: (res: http.IncomingMessage) => void) =>
        handleRequest(true, options, callback)) as any);

    return { requestCalls };
};

type LookupFn = (hostname: string, options: { all?: boolean }, callback: (err: Error | null, address?: unknown, family?: number) => void) => void;

/** Invokes a pinned `lookup` implementation and returns what it produced. */
const runPinnedLookup = async (lookupFn: LookupFn, hostname: string, all: boolean): Promise<unknown> =>
    new Promise((resolve, reject) => {
        lookupFn(hostname, { all }, (err, address, family) => {
            if (err) return reject(err);
            resolve(all ? address : { address, family });
        });
    });

describe('Review Image Service', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('parseReviewImageUrls', () => {
        it('returns an empty list for missing values', () => {
            expect(parseReviewImageUrls(undefined)).toEqual([]);
            expect(parseReviewImageUrls(null)).toEqual([]);
            expect(parseReviewImageUrls('')).toEqual([]);
            expect(parseReviewImageUrls('   ')).toEqual([]);
        });

        it('accepts a JSON array string (multipart text field)', () => {
            expect(parseReviewImageUrls('["https://a.com/1.jpg", "https://a.com/2.jpg"]'))
                .toEqual(['https://a.com/1.jpg', 'https://a.com/2.jpg']);
        });

        it('accepts a single URL string', () => {
            expect(parseReviewImageUrls('https://a.com/1.jpg')).toEqual(['https://a.com/1.jpg']);
        });

        it('accepts an array (JSON body / repeated form field)', () => {
            expect(parseReviewImageUrls([' https://a.com/1.jpg ', '', 'https://a.com/2.jpg']))
                .toEqual(['https://a.com/1.jpg', 'https://a.com/2.jpg']);
        });

        it('throws for values that are neither string nor array', () => {
            expect(() => parseReviewImageUrls({ url: 'https://a.com/1.jpg' })).toThrow();
            expect(() => parseReviewImageUrls(42)).toThrow();
        });
    });

    describe('isPrivateAddress', () => {
        it('flags private and reserved IPv4 ranges', () => {
            expect(isPrivateAddress('127.0.0.1')).toBe(true);
            expect(isPrivateAddress('10.1.2.3')).toBe(true);
            expect(isPrivateAddress('192.168.1.1')).toBe(true);
            expect(isPrivateAddress('172.16.0.1')).toBe(true);
            expect(isPrivateAddress('172.31.255.255')).toBe(true);
            expect(isPrivateAddress('169.254.1.1')).toBe(true);
            expect(isPrivateAddress('0.1.2.3')).toBe(true);
            expect(isPrivateAddress('100.64.0.1')).toBe(true);
            expect(isPrivateAddress('100.127.255.255')).toBe(true);
            expect(isPrivateAddress('224.0.0.1')).toBe(true);
        });

        it('allows public IPv4 addresses', () => {
            expect(isPrivateAddress('8.8.8.8')).toBe(false);
            expect(isPrivateAddress('172.15.0.1')).toBe(false); // just below the private range
            expect(isPrivateAddress('100.63.0.1')).toBe(false); // just below CGNAT
            expect(isPrivateAddress('100.128.0.1')).toBe(false); // just above CGNAT
        });

        it('flags private IPv6 addresses', () => {
            expect(isPrivateAddress('::1')).toBe(true);
            expect(isPrivateAddress('::')).toBe(true);
            expect(isPrivateAddress('fc00::1')).toBe(true);
            expect(isPrivateAddress('fd12::1')).toBe(true);
            expect(isPrivateAddress('fe80::1')).toBe(true);
            expect(isPrivateAddress('::ffff:127.0.0.1')).toBe(true);
        });

        it('decodes embedded IPv4 in hex-group form (WHATWG URL output)', () => {
            // WHATWG URLs normalize `::ffff:127.0.0.1` to `::ffff:7f00:1`, so
            // the hex-group representation must decode to the same IPv4.
            expect(isPrivateAddress('::ffff:7f00:1')).toBe(true); // 127.0.0.1
            expect(isPrivateAddress('::ffff:0a00:0001')).toBe(true); // 10.0.0.1
            expect(isPrivateAddress('::ffff:0808:0808')).toBe(false); // 8.8.8.8
        });

        it('allows public IPv6 addresses', () => {
            expect(isPrivateAddress('2001:4860:4860::8888')).toBe(false);
            expect(isPrivateAddress('::ffff:8.8.8.8')).toBe(false);
        });
    });

    describe('assertPublicUrl', () => {
        it('rejects malformed URLs', async () => {
            await expect(assertPublicUrl('not a url')).rejects.toThrow('Invalid image URL');
        });

        it('rejects non-http(s) protocols', async () => {
            await expect(assertPublicUrl('ftp://example.com/img.jpg')).rejects.toThrow('http or https');
        });

        it('rejects localhost and .localhost names', async () => {
            await expect(assertPublicUrl('http://localhost/img.jpg')).rejects.toThrow('private network');
            await expect(assertPublicUrl('http://db.localhost/img.jpg')).rejects.toThrow('private network');
        });

        it('rejects private IP literals without DNS lookup', async () => {
            await expect(assertPublicUrl('http://127.0.0.1/img.jpg')).rejects.toThrow('private network');
            await expect(assertPublicUrl('http://192.168.0.5/img.jpg')).rejects.toThrow('private network');
            expect(dns.lookup).not.toHaveBeenCalled();
        });

        it('rejects private IPv6 literals, including hex-group mapped forms', async () => {
            await expect(assertPublicUrl('http://[::1]/img.jpg')).rejects.toThrow('private network');
            await expect(assertPublicUrl('http://[::ffff:7f00:1]/img.jpg')).rejects.toThrow('private network');
            expect(dns.lookup).not.toHaveBeenCalled();
        });

        it('accepts public IPv6 literals without DNS lookup', async () => {
            const url = await assertPublicUrl('http://[2001:4860:4860::8888]/img.jpg');
            expect(url.toString()).toBe('http://[2001:4860:4860::8888]/img.jpg');
            expect(dns.lookup).not.toHaveBeenCalled();
        });

        it('rejects hostnames that resolve to private addresses (SSRF)', async () => {
            mockLookup(['10.0.0.7']);
            await expect(assertPublicUrl('http://internal.example.com/img.jpg')).rejects.toThrow('private network');
        });

        it('rejects hostnames with any private address among several', async () => {
            mockLookup(['93.184.216.34', '127.0.0.1']);
            await expect(assertPublicUrl('http://mixed.example.com/img.jpg')).rejects.toThrow('private network');
        });

        it('accepts hostnames resolving to public addresses', async () => {
            mockLookup(['93.184.216.34']);
            const url = await assertPublicUrl('https://example.com/img.jpg');
            expect(url.toString()).toBe('https://example.com/img.jpg');
        });

        it('rejects unresolvable hostnames', async () => {
            vi.mocked(dns.lookup).mockRejectedValue(new Error('ENOTFOUND'));
            await expect(assertPublicUrl('http://no-such-host.example/img.jpg')).rejects.toThrow('Could not resolve');
        });
    });

    describe('downloadReviewImage', () => {
        it('downloads an image when the host is public', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([{
                kind: 'status',
                status: 200,
                headers: { 'content-type': 'image/webp' },
                bodyChunks: [Buffer.alloc(1024)]
            }]);

            const buffer = await downloadReviewImage('https://example.com/photo.webp');
            expect(buffer).toBeInstanceOf(Buffer);
            expect(buffer.length).toBe(1024);
            expect(requestCalls).toHaveLength(1);
        });

        it('rejects responses that are not images', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([{
                kind: 'status',
                status: 200,
                headers: { 'content-type': 'text/html' },
                bodyChunks: [Buffer.from('<html></html>')]
            }]);

            await expect(downloadReviewImage('https://example.com/page')).rejects.toThrow('does not point to an image');
            // The offending stream is destroyed rather than drained.
            expect(requestCalls[0].res.destroyCalls).toBe(1);
        });

        it('rejects HTTP error statuses', async () => {
            mockLookup(['93.184.216.34']);
            installTransport([{ kind: 'status', status: 404 }]);

            await expect(downloadReviewImage('https://example.com/missing.jpg')).rejects.toThrow('status 404');
        });

        it('enforces the 10MB size limit while streaming', async () => {
            mockLookup(['93.184.216.34']);
            installTransport([{
                kind: 'status',
                status: 200,
                headers: { 'content-type': 'image/webp' },
                bodyChunks: [Buffer.alloc(MAX_IMAGE_BYTES + 1)]
            }]);

            await expect(downloadReviewImage('https://example.com/huge.webp')).rejects.toThrow('10MB limit');
        });

        it('rejects streams that close without ending', async () => {
            mockLookup(['93.184.216.34']);
            installTransport([{
                kind: 'status',
                status: 200,
                headers: { 'content-type': 'image/webp' },
                bodyChunks: [Buffer.from('partial')],
                closeWithoutEnd: true
            }]);

            await expect(downloadReviewImage('https://example.com/broken.webp')).rejects.toThrow('Image download interrupted');
        });

        it('propagates request errors verbatim', async () => {
            mockLookup(['93.184.216.34']);
            installTransport([{ kind: 'error', error: new Error('connect ECONNREFUSED') }]);

            await expect(downloadReviewImage('https://example.com/x.webp')).rejects.toThrow('connect ECONNREFUSED');
        });

        it('times out a hung download after 15 seconds', async () => {
            mockLookup(['93.184.216.34']);
            installTransport([{ kind: 'hang' }]);

            vi.useFakeTimers();
            try {
                const promise = downloadReviewImage('https://example.com/slow.webp');
                // Attach the assertion before firing timers so the rejection is
                // never unhandled.
                const assertion = expect(promise).rejects.toThrow('Image download timed out');
                await vi.advanceTimersByTimeAsync(15_000);
                await assertion;
            } finally {
                vi.useRealTimers();
            }
        });

        it('rejects redirects without a location header', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([{ kind: 'status', status: 302 }]);

            await expect(downloadReviewImage('https://example.com/a')).rejects.toThrow('redirected without a location');
            expect(requestCalls[0].res.resumeCalls).toBeGreaterThan(0);
        });

        it('re-validates redirects and rejects hops into private networks', async () => {
            // First host is public, redirect target resolves to a private IP.
            vi.mocked(dns.lookup).mockImplementation((async (hostname: any) => {
                if (hostname === 'short.link') return [{ address: '93.184.216.34', family: 4 }] as any;
                return [{ address: '10.0.0.7', family: 4 }] as any;
            }) as any);
            const { requestCalls } = installTransport([{
                kind: 'status',
                status: 302,
                headers: { location: 'http://internal.target/img.jpg' }
            }]);

            await expect(downloadReviewImage('https://short.link/a')).rejects.toThrow('private network');
            // The private hop is rejected during validation, before any request.
            expect(requestCalls).toHaveLength(1);
        });

        it('follows public redirects', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([
                { kind: 'status', status: 301, headers: { location: 'https://cdn.example.com/final.webp' } },
                {
                    kind: 'status',
                    status: 200,
                    headers: { 'content-type': 'image/webp' },
                    bodyChunks: [Buffer.alloc(1024)]
                }
            ]);

            const buffer = await downloadReviewImage('http://short.link/a');
            expect(buffer.length).toBe(1024);
            expect(requestCalls).toHaveLength(2);
            // The redirect target switches protocol to https.
            expect(requestCalls[0].isHttps).toBe(false);
            expect(requestCalls[1].isHttps).toBe(true);
        });

        it('resolves relative redirect locations against the current URL', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([
                { kind: 'status', status: 302, headers: { location: '/cdn/final.webp' } },
                {
                    kind: 'status',
                    status: 200,
                    headers: { 'content-type': 'image/webp' },
                    bodyChunks: [Buffer.alloc(512)]
                }
            ]);

            const buffer = await downloadReviewImage('https://example.com/a');
            expect(buffer.length).toBe(512);
            expect(requestCalls[1].options.path).toBe('/cdn/final.webp');
        });

        it('gives up after too many redirect hops', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([{
                kind: 'status',
                status: 302,
                headers: { location: 'https://example.com/loop' }
            }]);

            await expect(downloadReviewImage('https://example.com/loop')).rejects.toThrow('redirected too many times');
            // MAX_REDIRECTS = 3, so at most 4 fetches are made before giving up.
            expect(requestCalls.length).toBeLessThanOrEqual(4);
        });

        it('pins the connection to validated DNS addresses', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([{
                kind: 'status',
                status: 200,
                headers: { 'content-type': 'image/webp' },
                bodyChunks: [Buffer.alloc(1024)]
            }]);

            await downloadReviewImage('https://example.com/photo.webp');

            const [call] = requestCalls;
            expect(call.isHttps).toBe(true);
            expect(call.req.endCalls).toBe(1); // http.request() never flushes on its own
            expect(call.options.method).toBe('GET');
            expect(call.options.hostname).toBe('example.com');
            expect(call.options.path).toBe('/photo.webp');
            // Host header and TLS SNI keep the original hostname...
            expect(call.options.headers.Host).toBe('example.com');
            expect(call.options.headers.Accept).toBe('image/*');

            // ...while the custom lookup pins to the validated public address.
            const lookupFn = call.options.lookup as LookupFn;
            expect(typeof lookupFn).toBe('function');
            expect(await runPinnedLookup(lookupFn, 'example.com', true))
                .toEqual([{ address: '93.184.216.34', family: 4 }]);
            expect(await runPinnedLookup(lookupFn, 'example.com', false))
                .toEqual({ address: '93.184.216.34', family: 4 });
        });

        it('passes bracketed IPv6 literals through the pinning lookup', async () => {
            const { requestCalls } = installTransport([{
                kind: 'status',
                status: 200,
                headers: { 'content-type': 'image/webp' },
                bodyChunks: [Buffer.alloc(64)]
            }]);

            await downloadReviewImage('http://[2001:4860:4860::8888]/img.webp');

            const [call] = requestCalls;
            expect(call.req.endCalls).toBe(1);
            expect(call.options.headers.Host).toBe('[2001:4860:4860::8888]');
            expect(dns.lookup).not.toHaveBeenCalled(); // literal hosts skip DNS

            // Node 26 routes bracketed IPv6 literals through the custom lookup;
            // it must answer with the literal itself, family 6.
            const lookupFn = call.options.lookup as LookupFn;
            expect(await runPinnedLookup(lookupFn, '[2001:4860:4860::8888]', true))
                .toEqual([{ address: '2001:4860:4860::8888', family: 6 }]);
        });

        it('preserves an explicit port in options.port and the Host header', async () => {
            mockLookup(['93.184.216.34']);
            const { requestCalls } = installTransport([{
                kind: 'status',
                status: 200,
                headers: { 'content-type': 'image/webp' },
                bodyChunks: [Buffer.alloc(64)]
            }]);

            await downloadReviewImage('https://example.com:8443/photo.webp');

            const [call] = requestCalls;
            expect(call.options.port).toBe(8443);
            expect(call.options.headers.Host).toBe('example.com:8443');
        });
    });

    describe('constants', () => {
        it('exposes the approved review photo limits', () => {
            expect(MAX_REVIEW_IMAGES).toBe(5);
            expect(MAX_IMAGE_BYTES).toBe(10 * 1024 * 1024);
        });
    });
});