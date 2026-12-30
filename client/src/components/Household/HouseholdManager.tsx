import { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { fetchWithAuth } from '../../utils/apiClient';
import { API_BASE } from '../../utils/apiConfig';
import { getDisplayName } from '../../utils/userUtils';
import { toast } from 'react-hot-toast';
import {
    Activity,
    AlertTriangle,
    Check,
    Copy,
    Edit3,
    Home,
    Lock,
    LogOut,
    Mail,
    MoreHorizontal,
    Shield,
    Star,
    StarOff,
    UserMinus,
    UserPlus,
    Utensils,
    X
} from 'lucide-react';

const MAX_HOUSEHOLD_SIZE = 6;
type ActivityFilter = 'All' | 'People' | 'Kitchen';

const PEOPLE_ACTIVITY_TYPES = new Set([
    'HOUSEHOLD_CREATED',
    'HOUSEHOLD_RENAMED',
    'MEMBER_JOINED',
    'MEMBER_LEFT',
    'MEMBER_REMOVED',
    'ROLE_CHANGED',
    'INVITE_SENT'
]);

const AVATAR_COLORS = [
    'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300',
    'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300',
    'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300',
    'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
    'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
    'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
];

const getInitials = (userObj: any): string => {
    const label = getDisplayName(userObj) || '?';
    const parts = label.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return label.slice(0, 2).toUpperCase();
};

const formatActivityText = (entry: any): string => {
    const meta = entry.metadata || {};
    switch (entry.type) {
        case 'HOUSEHOLD_CREATED':
            return `created the household${meta.name ? ` "${meta.name}"` : ''}`;
        case 'HOUSEHOLD_RENAMED':
            return `renamed the household${meta.name ? ` to "${meta.name}"` : ''}`;
        case 'MEMBER_JOINED':
            return 'joined the household';
        case 'MEMBER_LEFT':
            return 'left the household';
        case 'MEMBER_REMOVED':
            return `removed ${meta.targetName || 'a member'}`;
        case 'ROLE_CHANGED':
            return `changed ${meta.targetName || 'a member'}'s role to ${meta.role || 'a new role'}`;
        case 'INVITE_SENT':
            return `invited ${meta.email || 'someone'}`;
        case 'RECIPE_SHARED':
            return `shared "${meta.recipeName || 'a recipe'}" with the household`;
        case 'RECIPE_PRIVATE':
            return `made "${meta.recipeName || 'a recipe'}" private`;
        case 'STAPLE_ADDED':
            return `added ${meta.ingredientName || 'an ingredient'} to household staples`;
        case 'STAPLE_REMOVED':
            return `removed ${meta.ingredientName || 'an ingredient'} from household staples`;
        default:
            return 'updated the household';
    }
};

const getActivityIconMeta = (type: string) => {
    switch (type) {
        case 'HOUSEHOLD_CREATED':
            return { Icon: Home, cls: 'bg-orange-100 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400' };
        case 'HOUSEHOLD_RENAMED':
            return { Icon: Edit3, cls: 'bg-orange-100 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400' };
        case 'MEMBER_JOINED':
            return { Icon: UserPlus, cls: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400' };
        case 'MEMBER_LEFT':
            return { Icon: LogOut, cls: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400' };
        case 'MEMBER_REMOVED':
            return { Icon: UserMinus, cls: 'bg-red-100 text-red-600 dark:bg-red-500/20 dark:text-red-400' };
        case 'ROLE_CHANGED':
            return { Icon: Shield, cls: 'bg-blue-100 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400' };
        case 'INVITE_SENT':
            return { Icon: Mail, cls: 'bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400' };
        case 'RECIPE_SHARED':
            return { Icon: Utensils, cls: 'bg-orange-100 text-orange-600 dark:bg-orange-500/20 dark:text-orange-400' };
        case 'RECIPE_PRIVATE':
            return { Icon: Lock, cls: 'bg-purple-100 text-purple-600 dark:bg-purple-500/20 dark:text-purple-400' };
        case 'STAPLE_ADDED':
            return { Icon: Star, cls: 'bg-yellow-100 text-yellow-600 dark:bg-yellow-500/20 dark:text-yellow-400' };
        case 'STAPLE_REMOVED':
            return { Icon: StarOff, cls: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' };
        default:
            return { Icon: Activity, cls: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' };
    }
};

const formatRelativeTime = (iso?: string): string => {
    if (!iso) return '';
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return '';
    const diffMs = Date.now() - then;
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(iso).toLocaleDateString();
};

const renderRoleBadge = (role: string) => {
    if (role === 'OWNER') {
        return (
            <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-400 shrink-0">
                Owner
            </span>
        );
    }
    if (role === 'ADMIN') {
        return (
            <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300 shrink-0">
                Admin
            </span>
        );
    }
    return (
        <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 shrink-0">
            Member
        </span>
    );
};

interface HouseholdManagerProps {
    /** Hub's households-list refetch — keeps the switcher fresh after joins/leaves */
    onHouseholdsChanged?: () => void;
}

export const HouseholdManager = ({ onHouseholdsChanged }: HouseholdManagerProps) => {
    const { user, switchHousehold, updateUserParams } = useAuth();

    const [householdData, setHouseholdData] = useState<any>(null);
    const [myInvites, setMyInvites] = useState<any[]>([]);
    const [inviteLink, setInviteLink] = useState<string>('');
    const [copiedLink, setCopiedLink] = useState(false);
    const [activity, setActivity] = useState<any[]>([]);

    // UI / Redesign state
    const [activityFilter, setActivityFilter] = useState<ActivityFilter>('All');
    const [showAllMobileActivity, setShowAllMobileActivity] = useState(false);
    const [rosterMenuOpen, setRosterMenuOpen] = useState(false);
    const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);
    const [activeModal, setActiveModal] = useState<'invite' | 'create' | 'leave' | null>(null);

    // Form state
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviting, setInviting] = useState(false);
    const [newHouseholdName, setNewHouseholdName] = useState('');
    const [creatingHousehold, setCreatingHousehold] = useState(false);
    const [leavingHousehold, setLeavingHousehold] = useState(false);

    const rosterMenuRef = useRef<HTMLDivElement>(null);
    const rowMenuRef = useRef<HTMLDivElement>(null);

    const fetchAllData = async () => {
        try {
            const [hhRes, invRes, actRes] = await Promise.all([
                fetchWithAuth(`${API_BASE}/household`),
                fetchWithAuth(`${API_BASE}/household/invites/me`),
                fetchWithAuth(`${API_BASE}/household/activity?limit=20`)
            ]);

            if (hhRes.ok) {
                const data = await hhRes.json();
                setHouseholdData(data.data);
            }
            if (invRes.ok) {
                const invData = await invRes.json();
                setMyInvites(invData.data || []);
            }
            if (actRes.ok) {
                const actData = await actRes.json();
                setActivity(actData.data || []);
            }
        } catch (err) {
            console.error(err);
        }
    };

    useEffect(() => {
        fetchAllData();
    }, [user?.activeHouseholdId]);

    // Close open menus on outside click
    useEffect(() => {
        if (!rosterMenuOpen && !openRowMenuId) return;
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (rosterMenuRef.current && !rosterMenuRef.current.contains(target)) {
                setRosterMenuOpen(false);
            }
            if (rowMenuRef.current && !rowMenuRef.current.contains(target)) {
                setOpenRowMenuId(null);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [rosterMenuOpen, openRowMenuId]);

    const myRole = householdData?.members?.find((m: any) => m.user.id === user?.id)?.role;
    const isPrivileged = myRole === 'OWNER' || myRole === 'ADMIN';
    const members: any[] = householdData?.members || [];
    const pendingInvites: any[] = householdData?.invites || [];

    // Filter activity feed (All / People / Kitchen)
    const filteredActivity = useMemo(() => {
        if (activityFilter === 'All') return activity;
        return activity.filter((entry) => {
            const isPeople = PEOPLE_ACTIVITY_TYPES.has(entry.type);
            return activityFilter === 'People' ? isPeople : !isPeople;
        });
    }, [activity, activityFilter]);

    // Derive each member's most recent activity subtitle from the fetched activity list
    const lastActivityByUserId = useMemo(() => {
        const map = new Map<string, string>();
        for (const entry of activity) {
            const actorId = entry.actorId || entry.actor?.id;
            if (!actorId || map.has(actorId)) continue;
            const rel = formatRelativeTime(entry.createdAt);
            const action = formatActivityText(entry);
            map.set(actorId, rel ? `Active ${rel} • ${action}` : action);
        }
        return map;
    }, [activity]);

    const handleInvite = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!inviteEmail.trim()) return;
        setInviting(true);
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/invite`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: inviteEmail })
            });
            const result = await res.json();

            if (res.ok) {
                setInviteLink(result.data.inviteLink);
                setInviteEmail('');
                setCopiedLink(false);
                toast.success('Invite link generated — share it!');
                fetchAllData();
            } else {
                toast.error(result.message || 'Failed to generate link');
            }
        } catch (err) {
            toast.error('Failed to invite');
        } finally {
            setInviting(false);
        }
    };

    const handleCopyInviteLink = async () => {
        if (!inviteLink) return;
        try {
            await navigator.clipboard.writeText(inviteLink);
            setCopiedLink(true);
            toast.success('Invite link copied!');
            setTimeout(() => setCopiedLink(false), 2000);
        } catch {
            toast.error('Could not copy link');
        }
    };

    const handleRevokeInvite = async (inviteId: string) => {
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/invites/revoke`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inviteId })
            });
            if (res.ok) {
                toast.success('Invite revoked');
                fetchAllData();
            } else {
                toast.error('Failed to revoke invite');
            }
        } catch (err) {
            toast.error('Failed to revoke invite');
        }
    };

    const handleRemoveMember = async (targetUserId: string) => {
        setOpenRowMenuId(null);
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/remove-member`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetUserId })
            });
            if (res.ok) {
                toast.success('Member removed');
                fetchAllData();
            } else {
                const result = await res.json();
                toast.error(result.message || 'Failed to remove member');
            }
        } catch (err) {
            toast.error('Failed to remove member');
        }
    };

    const handleToggleRole = async (targetUserId: string) => {
        setOpenRowMenuId(null);
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/toggle-role`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetUserId })
            });
            if (res.ok) {
                toast.success('Member role updated');
                fetchAllData();
            } else {
                const result = await res.json();
                toast.error(result.message || 'Failed to update member role');
            }
        } catch (err) {
            toast.error('Failed to update member role');
        }
    };

    const handleAcceptInvite = async (token: string) => {
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/join`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token })
            });
            const result = await res.json();
            if (res.ok) {
                toast.success('Joined new household!');
                await switchHousehold(result.data.householdId);
                onHouseholdsChanged?.();
            } else {
                toast.error(result.message || 'Failed to join');
            }
        } catch (err) {
            toast.error('Failed to join');
        }
    };

    const handleRejectInvite = async (inviteId: string) => {
        try {
            await fetchWithAuth(`${API_BASE}/household/invites/reject`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inviteId })
            });
            toast.success('Invite rejected');
            fetchAllData();
        } catch (err) {
            toast.error('Failed to reject');
        }
    };

    const handleCreateHousehold = async (e: React.FormEvent) => {
        e.preventDefault();
        const name = newHouseholdName.trim();
        if (!name) return toast.error('Enter a household name');

        setCreatingHousehold(true);
        try {
            const res = await fetchWithAuth(`${API_BASE}/household`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
            const result = await res.json();

            if (!res.ok) {
                toast.error(result.message || 'Failed to create household');
                return;
            }

            const newId = result.data.id;
            setNewHouseholdName('');
            setActiveModal(null);
            onHouseholdsChanged?.();
            const switched = await switchHousehold(newId);
            if (switched) toast.success(`Created ${result.data.name}`);
        } catch (err) {
            toast.error('Failed to create household');
        } finally {
            setCreatingHousehold(false);
        }
    };

    const handleConfirmLeave = async () => {
        setLeavingHousehold(true);
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/leave`, { method: 'POST' });
            const result = await res.json();
            if (res.ok) {
                setActiveModal(null);
                toast.success('Left household');
                updateUserParams({ activeHouseholdId: result.data.newHouseholdId });
                onHouseholdsChanged?.();
            } else {
                toast.error(result.message || 'Failed to leave household');
            }
        } catch (err) {
            toast.error('Failed to leave household');
        } finally {
            setLeavingHousehold(false);
        }
    };

    if (!householdData) {
        return <div className="p-8 text-center font-bold text-gray-400 animate-pulse">Loading household...</div>;
    }

    const remainingMobileCount = Math.max(0, filteredActivity.length - 5);

    return (
        <div className="space-y-5">
            {/* INBOUND INVITES BANNER */}
            {myInvites.length > 0 && (
                <div className="p-4 bg-orange-50 dark:bg-orange-950/30 rounded-2xl border border-orange-200 dark:border-orange-900/60">
                    <h3 className="font-bold text-orange-800 dark:text-orange-200 mb-3 flex items-center gap-2 text-sm">
                        <span>🔔</span> Pending Invitations
                    </h3>
                    <ul className="space-y-2">
                        {myInvites.map((inv) => (
                            <li
                                key={inv.id}
                                className="flex flex-col sm:flex-row justify-between sm:items-center bg-white dark:bg-gray-900 p-3 rounded-xl shadow-sm gap-3"
                            >
                                <span className="font-medium text-sm text-center sm:text-left text-gray-800 dark:text-gray-200">
                                    Join <strong>{inv.household.name}</strong>?
                                </span>
                                <div className="flex gap-2 justify-center sm:justify-end w-full sm:w-auto">
                                    <button
                                        onClick={() => handleAcceptInvite(inv.token)}
                                        className="flex-1 sm:flex-none text-xs bg-green-500 text-white px-4 py-2 sm:py-1.5 rounded-lg hover:bg-green-600 font-bold transition-colors"
                                    >
                                        Accept
                                    </button>
                                    <button
                                        onClick={() => handleRejectInvite(inv.id)}
                                        className="flex-1 sm:flex-none text-xs bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-4 py-2 sm:py-1.5 rounded-lg hover:bg-red-200 dark:hover:bg-red-900/50 font-bold transition-colors"
                                    >
                                        Decline
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {/* OPTION B: SPLIT ACTIVITY FEED (Left 7 cols / Top on Mobile) + MEMBERS CARD (Right 5 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
                {/* RECENT ACTIVITY CARD */}
                <section className="lg:col-span-7 bg-white dark:bg-gray-900 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden flex flex-col">
                    <div className="p-4 sm:p-5 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-black text-gray-900 dark:text-white tracking-tight flex items-center gap-2">
                                Recent Activity
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400">
                                    {filteredActivity.length}
                                </span>
                            </h2>
                            <p className="text-[11px] font-medium text-gray-400">
                                Latest updates across people, recipes, and staples
                            </p>
                        </div>

                        {/* Quick Filter Pills */}
                        <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl w-fit shrink-0">
                            {(['All', 'People', 'Kitchen'] as ActivityFilter[]).map((f) => (
                                <button
                                    key={f}
                                    onClick={() => {
                                        setActivityFilter(f);
                                        setShowAllMobileActivity(false);
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                                        activityFilter === f
                                            ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                                            : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                                    }`}
                                >
                                    {f}
                                </button>
                            ))}
                        </div>
                    </div>

                    {filteredActivity.length === 0 ? (
                        <div className="p-8 text-center text-sm text-gray-400 dark:text-gray-500">
                            No activity yet. Invites, joins, shared recipes, and staple changes will show up here.
                        </div>
                    ) : (
                        <>
                            <div className="relative">
                                <div className="lg:max-h-[460px] lg:overflow-y-auto p-2 sm:p-3 space-y-0.5">
                                    {filteredActivity.map((entry, idx) => {
                                        const actor = entry.actor ? getDisplayName(entry.actor) : 'Someone';
                                        const { Icon, cls } = getActivityIconMeta(entry.type);
                                        const hiddenOnMobile = !showAllMobileActivity && idx >= 5;

                                        return (
                                            <div
                                                key={entry.id}
                                                className={`${hiddenOnMobile ? 'hidden lg:flex' : 'flex'} items-start justify-between gap-3 py-2.5 px-3 rounded-2xl hover:bg-gray-50 dark:hover:bg-gray-800/40 transition-colors`}
                                            >
                                                <div className="flex items-start gap-2.5 min-w-0">
                                                    <span className={`w-7 h-7 rounded-xl ${cls} flex items-center justify-center shrink-0 mt-0.5`}>
                                                        <Icon size={14} />
                                                    </span>
                                                    <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 leading-snug">
                                                        <strong className="font-bold text-gray-900 dark:text-white">{actor}</strong>{' '}
                                                        {formatActivityText(entry)}
                                                    </p>
                                                </div>
                                                <span className="text-[11px] font-semibold text-gray-400 whitespace-nowrap shrink-0 mt-0.5">
                                                    {formatRelativeTime(entry.createdAt)}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>

                                {filteredActivity.length > 7 && (
                                    <div className="hidden lg:flex pointer-events-none absolute bottom-0 inset-x-0 h-8 bg-gradient-to-t from-white dark:from-gray-900 to-transparent items-end justify-center pb-1">
                                        <span className="text-[10px] font-bold text-gray-400/80 uppercase tracking-widest">
                                            Scroll for older
                                        </span>
                                    </div>
                                )}
                            </div>

                            {remainingMobileCount > 0 && (
                                <div className="lg:hidden p-3 pt-1 border-t border-gray-100 dark:border-gray-800/70">
                                    <button
                                        onClick={() => setShowAllMobileActivity((prev) => !prev)}
                                        className="w-full py-2 rounded-xl text-xs font-bold text-orange-600 dark:text-orange-400 bg-orange-50/70 dark:bg-orange-500/10 hover:bg-orange-100 dark:hover:bg-orange-500/20 transition-colors"
                                    >
                                        {showAllMobileActivity
                                            ? 'Show less'
                                            : `Show all ${filteredActivity.length} activities`}
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </section>

                {/* MEMBERS CARD */}
                <aside className="lg:col-span-5 bg-white dark:bg-gray-900 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-visible">
                    <div className="p-4 sm:p-5 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                            <h2 className="text-base font-black text-gray-900 dark:text-white tracking-tight truncate">
                                Members ({members.length}/{MAX_HOUSEHOLD_SIZE})
                            </h2>
                            {isPrivileged && pendingInvites.length > 0 && (
                                <button
                                    onClick={() => setActiveModal('invite')}
                                    className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400 hover:bg-amber-200 dark:hover:bg-amber-500/30 transition-colors whitespace-nowrap shrink-0"
                                >
                                    {pendingInvites.length} pending
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            {isPrivileged && (
                                <button
                                    onClick={() => setActiveModal('invite')}
                                    className="inline-flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 bg-gray-900 dark:bg-orange-500 text-white rounded-xl font-bold text-xs hover:bg-orange-600 transition-colors shadow-sm shrink-0"
                                    title="Invite someone new"
                                    aria-label="Invite someone new"
                                >
                                    <UserPlus size={16} className="sm:w-3.5 sm:h-3.5 shrink-0" />
                                    <span className="hidden sm:inline">Invite</span>
                                </button>
                            )}

                            {/* Overflow Menu: Create Household / Leave Household */}
                            <div className="relative shrink-0" ref={rosterMenuRef}>
                                <button
                                    onClick={() => setRosterMenuOpen((prev) => !prev)}
                                    className="p-2 sm:p-1.5 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors shrink-0"
                                    title="Household options"
                                    aria-label="Household options"
                                >
                                    <MoreHorizontal size={16} />
                                </button>

                                {rosterMenuOpen && (
                                    <div className="absolute right-0 top-full mt-2 w-52 bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl shadow-2xl z-50 overflow-hidden p-1.5 space-y-0.5">
                                        <button
                                            onClick={() => {
                                                setRosterMenuOpen(false);
                                                setActiveModal('create');
                                            }}
                                            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                                        >
                                            <Home size={15} className="text-gray-400" />
                                            Create Household
                                        </button>
                                        <div className="my-1 border-t border-gray-100 dark:border-gray-800" />
                                        <button
                                            onClick={() => {
                                                setRosterMenuOpen(false);
                                                setActiveModal('leave');
                                            }}
                                            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                                        >
                                            <LogOut size={15} />
                                            Leave Household
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="p-2 sm:p-3 space-y-1">
                        {members.map((m: any, idx: number) => {
                            const isSelf = m.user.id === user?.id;
                            const canPromote = myRole === 'OWNER' && !isSelf && m.role !== 'OWNER';
                            const canRemove = isPrivileged && !isSelf && m.role !== 'OWNER';
                            const hasActions = canPromote || canRemove;
                            const displayName = getDisplayName(m.user);
                            const lastActiveText =
                                lastActivityByUserId.get(m.user.id) ||
                                (m.joinedAt ? `Joined ${formatRelativeTime(m.joinedAt)}` : 'No recent activity');

                            return (
                                <div
                                    key={m.user.id}
                                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl hover:bg-gray-50 dark:hover:bg-gray-800/40 transition-colors relative"
                                >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        <div
                                            className={`w-8 h-8 rounded-full ${AVATAR_COLORS[idx % AVATAR_COLORS.length]} font-black text-[11px] flex items-center justify-center shrink-0`}
                                        >
                                            {getInitials(m.user)}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="font-bold text-sm text-gray-900 dark:text-white truncate">
                                                    {displayName}
                                                </span>
                                                {isSelf && (
                                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 shrink-0">
                                                        You
                                                    </span>
                                                )}
                                                {renderRoleBadge(m.role)}
                                            </div>
                                            <p
                                                className="text-[11px] font-medium text-gray-400 dark:text-gray-500 truncate mt-0.5"
                                                title={lastActiveText}
                                            >
                                                {lastActiveText}
                                            </p>
                                        </div>
                                    </div>

                                    {hasActions && (
                                        <div className="shrink-0 flex items-center gap-1 relative">
                                            {/* Desktop inline controls */}
                                            <div className="hidden sm:flex items-center gap-1">
                                                {canPromote && (
                                                    <button
                                                        onClick={() => handleToggleRole(m.user.id)}
                                                        className="text-[11px] font-bold px-2 py-1 rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/15 transition-colors whitespace-nowrap"
                                                    >
                                                        {m.role === 'ADMIN' ? 'Demote' : 'Promote'}
                                                    </button>
                                                )}
                                                {canRemove && (
                                                    <button
                                                        onClick={() => handleRemoveMember(m.user.id)}
                                                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/15 transition-colors"
                                                        title="Remove member"
                                                    >
                                                        <UserMinus size={14} />
                                                    </button>
                                                )}
                                            </div>

                                            {/* Mobile per-row overflow menu */}
                                            <div
                                                className="sm:hidden relative"
                                                ref={openRowMenuId === m.user.id ? rowMenuRef : undefined}
                                            >
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setOpenRowMenuId((prev) =>
                                                            prev === m.user.id ? null : m.user.id
                                                        );
                                                    }}
                                                    className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                                                    aria-label="Member actions"
                                                >
                                                    <MoreHorizontal size={16} />
                                                </button>
                                                {openRowMenuId === m.user.id && (
                                                    <div
                                                        onClick={(e) => e.stopPropagation()}
                                                        className="absolute right-0 top-full mt-1 w-44 bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl shadow-2xl z-40 overflow-hidden p-1"
                                                    >
                                                        {canPromote && (
                                                            <button
                                                                onClick={() => handleToggleRole(m.user.id)}
                                                                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10"
                                                            >
                                                                <Shield size={14} />
                                                                {m.role === 'ADMIN'
                                                                    ? 'Demote to Member'
                                                                    : 'Promote to Admin'}
                                                            </button>
                                                        )}
                                                        {canRemove && (
                                                            <button
                                                                onClick={() => handleRemoveMember(m.user.id)}
                                                                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                                                            >
                                                                <UserMinus size={14} />
                                                                Remove Member
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </aside>
            </div>

            {/* MODAL: INVITE & PENDING OUTBOUND LINKS */}
            {activeModal === 'invite' && (
                <div
                    className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                    onClick={() => setActiveModal(null)}
                >
                    <div
                        className="bg-white dark:bg-gray-900 w-full max-w-md rounded-3xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden max-h-[90vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-5 sm:p-6 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between shrink-0">
                            <div>
                                <h3 className="text-lg font-black text-gray-900 dark:text-white">
                                    Invite Someone New
                                </h3>
                                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                    {members.length} / {MAX_HOUSEHOLD_SIZE} members currently in household
                                </p>
                            </div>
                            <button
                                onClick={() => setActiveModal(null)}
                                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
                            <form onSubmit={handleInvite} className="space-y-3">
                                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400">
                                    Recipient Email
                                </label>
                                <div className="flex flex-col sm:flex-row gap-2">
                                    <input
                                        type="email"
                                        required
                                        value={inviteEmail}
                                        onChange={(e) => setInviteEmail(e.target.value)}
                                        placeholder="friend@example.com"
                                        className="flex-1 px-4 py-2.5 text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl outline-none focus:border-orange-500 font-medium text-gray-900 dark:text-white"
                                    />
                                    <button
                                        type="submit"
                                        disabled={inviting}
                                        className="px-4 py-2.5 rounded-xl font-bold text-sm bg-gray-900 dark:bg-orange-500 text-white hover:bg-orange-600 transition-colors shadow-sm shrink-0 disabled:opacity-50"
                                    >
                                        {inviting ? 'Generating...' : 'Generate Link'}
                                    </button>
                                </div>
                            </form>

                            {inviteLink && (
                                <div className="p-3.5 bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-800 rounded-xl space-y-2">
                                    <p className="text-xs font-bold text-green-700 dark:text-green-400">
                                        Invite link generated — share it:
                                    </p>
                                    <div className="flex gap-2">
                                        <input
                                            readOnly
                                            value={inviteLink}
                                            onClick={(e) => e.currentTarget.select()}
                                            className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-gray-800 border border-green-200 dark:border-green-800 rounded-lg font-mono text-gray-700 dark:text-gray-300"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleCopyInviteLink}
                                            className="px-3 py-1.5 bg-green-600 text-white text-xs font-bold rounded-lg hover:bg-green-700 transition-colors shrink-0 inline-flex items-center gap-1"
                                        >
                                            {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                                            {copiedLink ? 'Copied' : 'Copy'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* OUTBOUND PENDING INVITES */}
                            <div className="pt-4 border-t border-gray-100 dark:border-gray-800 space-y-3">
                                <div className="flex items-center justify-between">
                                    <h4 className="text-[11px] font-black uppercase tracking-widest text-gray-400">
                                        Pending Outbound Links
                                    </h4>
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400">
                                        {pendingInvites.length} pending
                                    </span>
                                </div>

                                {pendingInvites.length === 0 ? (
                                    <p className="text-xs text-gray-400 text-center py-3 bg-gray-50 dark:bg-gray-800/40 rounded-xl">
                                        No pending outbound links.
                                    </p>
                                ) : (
                                    <ul className="space-y-2">
                                        {pendingInvites.map((inv: any) => {
                                            const sentAgo = inv.createdAt
                                                ? `Invite sent ${formatRelativeTime(inv.createdAt)}`
                                                : 'Invite sent';
                                            const daysLeft = Math.max(
                                                0,
                                                Math.ceil(
                                                    (new Date(inv.expiresAt).getTime() - Date.now()) /
                                                        (1000 * 60 * 60 * 24)
                                                )
                                            );
                                            return (
                                                <li
                                                    key={inv.id}
                                                    className="flex items-center justify-between gap-3 p-3 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-100 dark:border-gray-800"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate">
                                                            {inv.email}
                                                        </p>
                                                        <p className="text-[11px] text-gray-400 truncate">
                                                            {sentAgo} • Expires in {daysLeft} day{daysLeft === 1 ? '' : 's'}
                                                        </p>
                                                    </div>
                                                    <button
                                                        onClick={() => handleRevokeInvite(inv.id)}
                                                        className="text-xs font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 px-3 py-1.5 rounded-lg transition-colors shrink-0"
                                                    >
                                                        Revoke
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL: CREATE NEW HOUSEHOLD */}
            {activeModal === 'create' && (
                <div
                    className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                    onClick={() => setActiveModal(null)}
                >
                    <div
                        className="bg-white dark:bg-gray-900 w-full max-w-md rounded-3xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-5 sm:p-6 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
                            <h3 className="text-lg font-black text-gray-900 dark:text-white">
                                Create a New Household
                            </h3>
                            <button
                                onClick={() => setActiveModal(null)}
                                className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <form onSubmit={handleCreateHousehold} className="p-5 sm:p-6 space-y-4">
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5">
                                    Household Name
                                </label>
                                <input
                                    type="text"
                                    required
                                    maxLength={60}
                                    value={newHouseholdName}
                                    onChange={(e) => setNewHouseholdName(e.target.value)}
                                    placeholder="e.g., Sunday Dinner Crew"
                                    className="w-full px-4 py-3 text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl outline-none focus:border-orange-500 font-medium text-gray-900 dark:text-white"
                                />
                            </div>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                Start a fresh shared space for a different group. You'll be its{' '}
                                <strong className="text-gray-800 dark:text-gray-200">Owner</strong> and switched to it
                                immediately.
                            </p>
                            <div className="flex gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setActiveModal(null)}
                                    className="flex-1 py-2.5 rounded-xl font-bold text-sm text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={creatingHousehold}
                                    className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-gray-900 dark:bg-orange-500 text-white hover:bg-orange-600 transition-colors shadow-sm disabled:opacity-50"
                                >
                                    {creatingHousehold ? 'Creating...' : 'Create Household'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL: LEAVE HOUSEHOLD */}
            {activeModal === 'leave' && (
                <div
                    className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                    onClick={() => setActiveModal(null)}
                >
                    <div
                        className="bg-white dark:bg-gray-900 w-full max-w-md rounded-3xl shadow-2xl border border-gray-100 dark:border-gray-800 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="p-6 space-y-3">
                            <div className="w-11 h-11 rounded-2xl bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center">
                                <AlertTriangle size={22} />
                            </div>
                            <h3 className="text-lg font-black text-gray-900 dark:text-white">
                                Leave this household?
                            </h3>
                            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
                                Your pantry items and recipes will be migrated to your new personal household. You can
                                rejoin later with a new invitation link.
                            </p>
                            <div className="flex gap-2 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setActiveModal(null)}
                                    className="flex-1 py-2.5 rounded-xl font-bold text-sm text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    disabled={leavingHousehold}
                                    onClick={handleConfirmLeave}
                                    className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-red-600 text-white hover:bg-red-700 transition-colors shadow-sm disabled:opacity-50"
                                >
                                    {leavingHousehold ? 'Leaving...' : 'Leave Household'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
