import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { RefreshCw, ChevronDown, ChevronRight } from 'lucide-react';
import { fetchWithAuth } from '../../utils/apiClient';
import { API_BASE } from '../../utils/apiConfig';

interface AdminAuditLogEntry {
    id: string;
    actorId: string;
    actorEmail: string;
    actorUsername: string;
    actionType: string;
    targetType: string;
    targetId: string | null;
    targetLabel: string | null;
    details: Record<string, unknown> | null;
    createdAt: string;
}

interface AuditPaginationMeta {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
}

function startOfDay(ts: number): Date {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d;
}

function getBucketKeyAndLabel(createdAt: string, granularity: 'day' | 'week' | 'month') {
    const d = new Date(createdAt);
    const ts = d.getTime();
    if (Number.isNaN(ts)) return { key: 'unknown', label: 'Unknown date' };

    if (granularity === 'day') {
        const dayStart = startOfDay(ts);
        return {
            key: `${dayStart.getFullYear()}-${String(dayStart.getMonth() + 1).padStart(2, '0')}-${String(dayStart.getDate()).padStart(2, '0')}`,
            label: dayStart.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
        };
    }
    if (granularity === 'month') {
        return {
            key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
            label: d.toLocaleDateString([], { month: 'long', year: 'numeric' })
        };
    }
    // Week bucket (Monday start)
    const dayStart = startOfDay(ts);
    const diffToMonday = (dayStart.getDay() + 6) % 7;
    const monday = new Date(dayStart);
    monday.setDate(dayStart.getDate() - diffToMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return {
        key: `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`,
        label: `Week of ${monday.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${sunday.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`
    };
}

function formatAuditTime(createdAt: string): string {
    const d = new Date(createdAt);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatAuditDetails(details: Record<string, unknown> | null): string | null {
    if (!details) return null;
    const entries = Object.entries(details).filter(([, v]) => v !== undefined && v !== null);
    if (entries.length === 0) return null;
    return entries.map(([k, v]) => `${k}: ${String(v)}`).join(' · ');
}

export const AdminAuditLogPanel = () => {
    const [logs, setLogs] = useState<AdminAuditLogEntry[]>([]);
    const [pagination, setPagination] = useState<AuditPaginationMeta>({
        page: 1,
        pageSize: 25,
        total: 0,
        totalPages: 1
    });
    const [loading, setLoading] = useState(true);
    const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('day');
    const [selectedBucketKey, setSelectedBucketKey] = useState('all');
    const [collapsedBuckets, setCollapsedBuckets] = useState<Record<string, boolean>>({});

    const loadAuditLogs = useCallback(async (nextPage = 1, nextPageSize = 25) => {
        setLoading(true);
        try {
            const query = new URLSearchParams({
                page: String(nextPage),
                pageSize: String(nextPageSize)
            });
            const res = await fetchWithAuth(`${API_BASE}/admin/audit-log?${query.toString()}`);
            const result = await res.json();
            if (!res.ok || result.status !== 'success') {
                throw new Error(result?.message || 'Failed to load admin audit log');
            }
            const nextLogs = result.data?.logs ?? [];
            const nextPagination = result.data?.pagination ?? {
                page: 1,
                pageSize: nextPageSize,
                total: 0,
                totalPages: 1
            };
            setLogs(nextLogs);
            setPagination(nextPagination);
            setSelectedBucketKey('all');
        } catch (err: any) {
            console.error('Failed to load admin audit log:', err);
            toast.error(err?.message || 'Failed to load admin audit log');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadAuditLogs(1, 25);
    }, [loadAuditLogs]);

    const groupedBuckets = useMemo(() => {
        const map = new Map<string, { key: string; label: string; items: AdminAuditLogEntry[] }>();
        for (const item of logs) {
            const { key, label } = getBucketKeyAndLabel(item.createdAt, granularity);
            const existing = map.get(key);
            if (existing) {
                existing.items.push(item);
            } else {
                map.set(key, { key, label, items: [item] });
            }
        }
        return Array.from(map.values());
    }, [logs, granularity]);

    const activeBucketKey =
        selectedBucketKey === 'all' || groupedBuckets.some((bucket) => bucket.key === selectedBucketKey)
            ? selectedBucketKey
            : 'all';

    const visibleBuckets = useMemo(() => {
        if (activeBucketKey === 'all') return groupedBuckets;
        return groupedBuckets.filter((b) => b.key === activeBucketKey);
    }, [groupedBuckets, activeBucketKey]);

    function toggleBucketCollapse(key: string) {
        setCollapsedBuckets((prev) => ({ ...prev, [key]: !prev[key] }));
    }

    return (
        <div className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                    <div className="flex items-center gap-2">
                        <h3 className="text-lg font-black text-gray-900 dark:text-white tracking-tight">Admin Activity Log</h3>
                        <span className="bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 text-[10px] font-bold px-2 py-0.5 rounded-full">{pagination.total} total</span>
                    </div>
                    <p className="text-xs text-gray-400">Grouped into {granularity} buckets for cleaner review.</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 p-0.5 text-xs">
                        {(['day', 'week', 'month'] as const).map((mode) => (
                            <button
                                key={mode}
                                type="button"
                                onClick={() => {
                                    setGranularity(mode);
                                    setSelectedBucketKey('all');
                                }}
                                className={`rounded-md px-2.5 py-1 transition-colors ${
                                    granularity === mode
                                        ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm font-bold'
                                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                                }`}
                            >
                                By {mode}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => void loadAuditLogs(pagination.page, pagination.pageSize)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 px-3 py-1.5 text-xs font-bold text-gray-600 dark:text-gray-300 disabled:opacity-50"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                        Refresh
                    </button>
                </div>
            </div>

            {groupedBuckets.length > 0 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 p-3 text-xs">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        <label htmlFor="admin-audit-bucket-filter" className="text-gray-400 shrink-0">
                            Period:
                        </label>
                        <select
                            id="admin-audit-bucket-filter"
                            value={activeBucketKey}
                            onChange={(e) => setSelectedBucketKey(e.target.value)}
                            className="flex-1 min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 py-1.5 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-orange-500"
                        >
                            <option value="all">All periods on page ({groupedBuckets.length})</option>
                            {groupedBuckets.map((bucket) => (
                                <option key={bucket.key} value={bucket.key}>
                                    {bucket.label} ({bucket.items.length})
                                </option>
                            ))}
                        </select>
                    </div>

                    <select
                        aria-label="Audit entries per page"
                        disabled={loading}
                        value={pagination.pageSize}
                        onChange={(e) => void loadAuditLogs(1, Number(e.target.value))}
                        className="flex-1 min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 py-1.5 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-orange-500 disabled:opacity-50"
                    >
                        <option value={15}>15 / page</option>
                        <option value={25}>25 / page</option>
                        <option value={50}>50 / page</option>
                    </select>
                </div>
            )}

            {loading && logs.length === 0 ? (
                <div className="p-8 text-center text-sm font-bold text-gray-400 animate-pulse">Loading audit log...</div>
            ) : visibleBuckets.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 p-8 text-center text-sm text-gray-400">
                    No administrative actions recorded for this view yet.
                </div>
            ) : (
                <div className="space-y-2.5">
                    {visibleBuckets.map((bucket) => {
                        const isCollapsed = Boolean(collapsedBuckets[bucket.key]);
                        return (
                            <div key={bucket.key} className="rounded-2xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 overflow-hidden">
                                <button
                                    type="button"
                                    onClick={() => toggleBucketCollapse(bucket.key)}
                                    className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-800/70 hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-between gap-2 text-left transition-colors"
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        {isCollapsed ? (
                                            <ChevronRight size={14} className="text-gray-400 shrink-0" />
                                        ) : (
                                            <ChevronDown size={14} className="text-gray-400 shrink-0" />
                                        )}
                                        <span className="text-xs font-bold text-gray-800 dark:text-gray-100 truncate">{bucket.label}</span>
                                    </div>
                                    <span className="text-[11px] font-bold rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 py-0.5 text-gray-500 dark:text-gray-400 shrink-0">
                                        {bucket.items.length} event(s)
                                    </span>
                                </button>

                                {!isCollapsed && (
                                    <div className="divide-y divide-gray-100 dark:divide-gray-800">
                                        {bucket.items.map((item) => {
                                            const detailsSummary = formatAuditDetails(item.details);
                                            return (
                                                <div key={item.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 text-xs">
                                                    <div className="min-w-0 space-y-0.5">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 border border-orange-100 dark:border-orange-500/20">
                                                                {item.actionType}
                                                            </span>
                                                            <span className="text-gray-600 dark:text-gray-300" title={item.actorEmail}>
                                                                by <strong className="font-semibold">@{item.actorUsername}</strong>
                                                            </span>
                                                            {item.targetLabel && (
                                                                <span className="text-gray-500 dark:text-gray-400">
                                                                    on <strong className="font-semibold text-gray-800 dark:text-gray-100">{item.targetLabel}</strong>
                                                                </span>
                                                            )}
                                                        </div>
                                                        {detailsSummary && (
                                                            <p className="text-[11px] text-gray-400 font-mono truncate" title={detailsSummary}>
                                                                {detailsSummary}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <span className="text-[11px] text-gray-400 whitespace-nowrap shrink-0">
                                                        {formatAuditTime(item.createdAt)}
                                                    </span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {pagination.totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400 pt-1">
                    <span>
                        Page {pagination.page} of {pagination.totalPages}
                    </span>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            disabled={loading || pagination.page <= 1}
                            onClick={() => void loadAuditLogs(pagination.page - 1, pagination.pageSize)}
                            className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-40 px-3 py-1.5 font-bold text-gray-600 dark:text-gray-300"
                        >
                            Previous
                        </button>
                        <button
                            type="button"
                            disabled={loading || pagination.page >= pagination.totalPages}
                            onClick={() => void loadAuditLogs(pagination.page + 1, pagination.pageSize)}
                            className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-40 px-3 py-1.5 font-bold text-gray-600 dark:text-gray-300"
                        >
                            Next
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};