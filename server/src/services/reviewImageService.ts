import dns from 'dns/promises';
import http from 'http';
import net from 'net';
import https from 'https';
import type { Readable } from 'stream';
import type { LookupAddress } from 'dns';

export const MAX_REVIEW_IMAGES = 5;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB per source image
const MAX_REDIRECTS = 3;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const DNS_LOOKUP_TIMEOUT_MS = 5_000;

/**
 * Normalizes the `imageUrls` request field (which may arrive as a JSON array
 * string, a repeated form field, or a single URL string) into a list of
 * trimmed, non-empty URL strings. Throws on values that cannot be parsed.
 */
export const parseReviewImageUrls = (raw: unknown): string[] => {
    if (raw === undefined || raw === null || raw === '') return [];

    let value: unknown = raw;

    // Multipart text fields arrive as string | string[]; JSON bodies as arrays.
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.startsWith('[')) {
            try {
                value = JSON.parse(trimmed);
            } catch {
                value = [trimmed];
            }
        } else {
            value = [trimmed];
        }
    }

    if (!Array.isArray(value)) {
        throw new Error('Image URLs must be provided as an array');
    }

    return value
        .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
        .filter((entry) => entry.length > 0);
};

// --- SSRF address validation -------------------------------------------------

const isPrivateIPv4 = (ip: string): boolean => {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (a === 0) return true;                       // 0.0.0.0/8 "this" network
    if (a === 10) return true;                      // 10.0.0.0/8
    if (a === 127) return true;                     // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true;        // 169.254.0.0/16 link-local
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true;        // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 192 && b === 0 && parts[2] === 2) return true;   // 192.0.2.0/24 TEST-NET-1
    if (a === 198 && (b === 51 || (b === 18 && parts[3] <= 1))) return true; // 198.51.100.0/24 TEST-NET-2, 198.18.0.0/15 benchmarking
    if (a === 203 && b === 0 && parts[2] === 113) return true; // 203.0.113.0/24 TEST-NET-3
    if (a >= 224) return true;                      // 224.0.0.0/4 multicast + reserved
    return false;
};

/**
 * Parses an IPv6 textual address into its eight 16-bit groups, or null when
 * malformed. Supports `::` compression and an embedded IPv4 suffix in either
 * dotted-quad (`::ffff:127.0.0.1`) or hex-group (`::ffff:7f00:1`, the form
 * WHATWG URL produces) representation.
 */
const parseIPv6Groups = (raw: string): number[] | null => {
    const text = raw.toLowerCase().split('%')[0]; // strip zone identifier
    if (!text) return null;

    let headTokens: string[] = [];
    let tailTokens: string[] = [];
    let compressed = false;

    const doubleColon = text.indexOf('::');
    if (doubleColon !== -1) {
        if (text.indexOf('::', doubleColon + 1) !== -1) return null; // more than one `::`
        compressed = true;
        const head = text.slice(0, doubleColon);
        const tail = text.slice(doubleColon + 2);
        headTokens = head === '' ? [] : head.split(':');
        tailTokens = tail === '' ? [] : tail.split(':');
    } else {
        headTokens = text.split(':');
    }

    const parseToken = (token: string): number[] | null => {
        if (token === '') return null;
        if (token.includes('.')) {
            if (!net.isIPv4(token)) return null;
            const parts = token.split('.').map(Number);
            return [(parts[0] << 8) | parts[1], (parts[2] << 8) | parts[3]];
        }
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        return [parseInt(token, 16)];
    };

    const parseTokens = (tokens: string[]): number[] | null => {
        const groups: number[] = [];
        for (const token of tokens) {
            const parsed = parseToken(token);
            if (!parsed) return null;
            groups.push(...parsed);
        }
        return groups;
    };

    const headGroups = parseTokens(headTokens);
    const tailGroups = parseTokens(tailTokens);
    if (!headGroups || !tailGroups) return null;

    let groups: number[];
    if (compressed) {
        const missing = 8 - headGroups.length - tailGroups.length;
        if (missing < 1) return null; // `::` must stand for at least one zero group
        groups = [...headGroups, ...new Array(missing).fill(0), ...tailGroups];
    } else {
        if (headGroups.length !== 8) return null;
        groups = headGroups;
    }

    return groups;
};

/** Builds a dotted-quad IPv4 string from the last two 16-bit groups. */
const ipv4FromGroups = (high: number, low: number): string =>
    `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;

const isPrivateIPv6 = (ip: string): boolean => {
    const groups = parseIPv6Groups(ip);
    if (!groups) return false; // unparseable — treated as not-private (caller already filtered via net.isIPv6)
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;

    if (groups.every((g) => g === 0)) return true; // ::
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 1) return true; // ::1

    const allZeroThrough = (count: number) => groups.slice(0, count).every((g) => g === 0);

    // IPv4-mapped ::ffff:0:0/96 — decode the embedded IPv4 (dotted or hex groups) and recurse
    if (allZeroThrough(5) && g5 === 0xffff) {
        return isPrivateIPv4(ipv4FromGroups(g6, g7));
    }

    // IPv4-compatible ::/96 — same embedded-IPv4 decoding as the mapped form
    if (allZeroThrough(6)) {
        return isPrivateIPv4(ipv4FromGroups(g6, g7));
    }

    if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local (ULA)
    if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if (g0 === 0x64 && g1 === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) return true; // 64:ff9b::/96 NAT64
    if (g0 === 0x2002) return true; // 2002::/16 6to4
    if (g0 === 0x2001 && g1 === 0x0000) return true; // 2001:0000::/32 Teredo

    return false;
};

/** True for private/reserved addresses; unknown forms fail closed. */
export const isPrivateAddress = (address: string): boolean => {
    if (net.isIPv4(address)) return isPrivateIPv4(address);
    if (net.isIPv6(address)) return isPrivateIPv6(address);
    return true;
};

// --- URL validation ----------------------------------------------------------

interface ResolvedTarget {
    url: URL;
    /** Validated public addresses for the target host, used to pin the connection. */
    addresses: string[];
}

/** Rejects with `timeoutError` once `ms` elapse, before the promise settles. */
const withTimeout = <T>(promise: Promise<T>, ms: number, timeoutError: Error): Promise<T> =>
    new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(timeoutError), ms);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (err: unknown) => {
                clearTimeout(timer);
                reject(err);
            }
        );
    });

const lookupWithTimeout = async (hostname: string): Promise<string[]> => {
    try {
        const results = await withTimeout(
            dns.lookup(hostname, { all: true }),
            DNS_LOOKUP_TIMEOUT_MS,
            new Error('Could not resolve image host')
        );
        return results.map((entry) => entry.address);
    } catch {
        throw new Error('Could not resolve image host');
    }
};

/**
 * Parses and SSRF-validates a URL: the scheme, localhost names, IP literals
 * and every DNS-resolved address must be public. Returns the parsed URL
 * together with the validated addresses so callers can pin the connection.
 */
const resolvePublicTarget = async (rawUrl: string): Promise<ResolvedTarget> => {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        throw new Error('Invalid image URL');
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('Image URL must use http or https');
    }

    const hostname = url.hostname.toLowerCase();
    // WHATWG URLs keep IPv6 literals bracketed; strip them for validation.
    const literal = hostname.startsWith('[') && hostname.endsWith(']')
        ? hostname.slice(1, -1)
        : hostname;

    if (literal === 'localhost' || literal.endsWith('.localhost')) {
        throw new Error('Image URL points to a private network');
    }

    if (net.isIPv4(literal) || net.isIPv6(literal)) {
        if (isPrivateAddress(literal)) {
            throw new Error('Image URL points to a private network');
        }
        return { url, addresses: [literal] };
    }

    const addresses = await lookupWithTimeout(literal);
    if (addresses.length === 0) {
        throw new Error('Could not resolve image host');
    }
    if (addresses.some((address) => isPrivateAddress(address))) {
        throw new Error('Image URL points to a private network');
    }

    return { url, addresses };
};

/**
 * Validates that a URL is safely fetchable (public http(s) host) and returns
 * the parsed URL. Throws with a user-safe message otherwise.
 */
export const assertPublicUrl = async (rawUrl: string): Promise<URL> => {
    const { url } = await resolvePublicTarget(rawUrl);
    return url;
};

// --- Fetch layer -------------------------------------------------------------

/** Reads a response stream, rejecting once `limit` bytes are exceeded. */
const readWithLimit = (stream: Readable, limit: number): Promise<Buffer> => {
    return new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let finished = false;

        const finish = (settle: () => void) => {
            if (finished) return;
            finished = true;
            settle();
        };

        stream.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
            size += chunk.length;
            if (size > limit) {
                finish(() => {
                    stream.destroy();
                    reject(new Error('Image exceeds the 10MB limit'));
                });
            }
        });
        stream.on('end', () => finish(() => resolve(Buffer.concat(chunks))));
        stream.on('error', (err: Error) => finish(() => reject(err)));
        // A destroyed stream closes without emitting `end`; treat that as fatal.
        stream.on('close', () => finish(() => reject(new Error('Image download interrupted'))));
    });
};

type HopOutcome =
    | { kind: 'buffer'; buffer: Buffer }
    | { kind: 'redirect'; nextUrl: URL };

/**
 * Performs a single validated fetch. Returns the image buffer, or the resolved
 * redirect target for the caller to follow. The connection is pinned to the
 * DNS addresses validated for the host, while Host header and TLS SNI keep the
 * original hostname.
 */
const fetchHop = (rawUrl: string): Promise<HopOutcome> =>
    resolvePublicTarget(rawUrl).then(
        (target) =>
            new Promise<HopOutcome>((resolve, reject) => {
                const { url, addresses } = target;
                const isHttps = url.protocol === 'https:';

                let settled = false;
                let timedOut = false;
                let timer: NodeJS.Timeout | undefined;

                const settleOnce = (act: () => void) => {
                    if (settled) return;
                    settled = true;
                    if (timer !== undefined) clearTimeout(timer);
                    act();
                };
                const succeed = (buffer: Buffer) => settleOnce(() => resolve({ kind: 'buffer', buffer }));
                const redirect = (nextUrl: URL) => settleOnce(() => resolve({ kind: 'redirect', nextUrl }));
                const fail = (err: Error) => settleOnce(() => reject(err));

                // Custom lookup that pins the connection to validated public
                // addresses. Node 26 routes IP literals through this too (with
                // brackets for IPv6), so literals are handled without recursion.
                const pinLookup: net.LookupFunction = (hostname, options, callback) => {
                    const literal = hostname.startsWith('[') && hostname.endsWith(']')
                        ? hostname.slice(1, -1)
                        : hostname;
                    let entries: LookupAddress[];
                    if (net.isIPv4(literal)) {
                        entries = [{ address: literal, family: 4 }];
                    } else if (net.isIPv6(literal)) {
                        entries = [{ address: literal, family: 6 }];
                    } else {
                        entries = addresses.map((address) => ({
                            address,
                            family: net.isIPv6(address) ? 6 : 4
                        }));
                    }
                    if (options && options.all) {
                        callback(null, entries);
                    } else {
                        callback(null, entries[0].address, entries[0].family);
                    }
                };

                const timeoutMarker = new Error('download timed out');

                const onRes = (res: http.IncomingMessage) => {
                    const status = res.statusCode ?? 300;

                    if (status >= 300 && status < 400) {
                        const location = res.headers.location;
                        res.resume();
                        if (!location) {
                            fail(new Error('Image URL redirected without a location'));
                            return;
                        }
                        try {
                            redirect(new URL(location, url));
                        } catch {
                            fail(new Error('Invalid image URL'));
                        }
                        return;
                    }

                    if (status < 200 || status >= 300) {
                        res.resume();
                        fail(new Error(`Image URL returned status ${status}`));
                        return;
                    }

                    const contentType = res.headers['content-type'];
                    if (!contentType || !contentType.toLowerCase().startsWith('image/')) {
                        res.destroy();
                        fail(new Error('URL does not point to an image'));
                        return;
                    }

                    readWithLimit(res, MAX_IMAGE_BYTES).then(succeed, (err: unknown) => {
                        if (timedOut) {
                            fail(new Error('Image download timed out'));
                        } else {
                            fail(err instanceof Error ? err : new Error('Image download failed'));
                        }
                    });
                };

                const requestOptions: http.RequestOptions = {
                    method: 'GET',
                    hostname: url.hostname,
                    port: url.port === '' ? undefined : Number(url.port),
                    path: `${url.pathname}${url.search}`,
                    headers: {
                        Host: url.host,
                        'User-Agent': 'fridge-to-plate/1.0 (review-image-downloader)',
                        Accept: 'image/*'
                    },
                    lookup: pinLookup
                };

                const req = isHttps
                    ? https.request(requestOptions, onRes)
                    : http.request(requestOptions, onRes);

                req.on('error', (err: Error) => {
                    if (err === timeoutMarker || timedOut) {
                        fail(new Error('Image download timed out'));
                    } else {
                        fail(err);
                    }
                });

                timer = setTimeout(() => {
                    timedOut = true;
                    req.destroy(timeoutMarker);
                }, DOWNLOAD_TIMEOUT_MS);

                // `http.request()` does not flush the request on its own (unlike
                // `http.get()`); without this the connection would hang until the
                // per-hop timeout.
                req.end();
            }),
        (err: unknown) => {
            throw err instanceof Error ? err : new Error('Image download failed');
        }
    );

/**
 * Downloads a review image from a public URL, following up to `MAX_REDIRECTS`
 * redirects (each hop re-validated). Rejects with a user-safe message.
 */
export const downloadReviewImage = async (rawUrl: string): Promise<Buffer> => {
    let currentRaw = rawUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const outcome = await fetchHop(currentRaw);
        if (outcome.kind === 'buffer') return outcome.buffer;
        currentRaw = outcome.nextUrl.toString();
    }
    throw new Error('Image was redirected too many times');
};