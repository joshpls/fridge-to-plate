import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { fetchWithAuth } from '../../utils/apiClient';
import { API_BASE } from '../../utils/apiConfig';
import { getDisplayName } from '../../utils/userUtils';
import { toast } from 'react-hot-toast';

const formatActivity = (entry: any): string => {
    const actor = entry.actor ? getDisplayName(entry.actor) : 'Someone';
    const meta = entry.metadata || {};
    switch (entry.type) {
        case 'HOUSEHOLD_CREATED':
            return `${actor} created the household${meta.name ? ` "${meta.name}"` : ''}`;
        case 'HOUSEHOLD_RENAMED':
            return `${actor} renamed the household${meta.name ? ` to "${meta.name}"` : ''}`;
        case 'MEMBER_JOINED':
            return `${actor} joined the household`;
        case 'MEMBER_LEFT':
            return `${actor} left the household`;
        case 'MEMBER_REMOVED':
            return `${actor} removed ${meta.targetName || 'a member'}`;
        case 'ROLE_CHANGED':
            return `${actor} changed ${meta.targetName || 'a member'}'s role to ${meta.role || 'a new role'}`;
        case 'INVITE_SENT':
            return `${actor} invited ${meta.email || 'someone'}`;
        case 'RECIPE_SHARED':
            return `${actor} shared "${meta.recipeName || 'a recipe'}" with the household`;
        case 'RECIPE_PRIVATE':
            return `${actor} made "${meta.recipeName || 'a recipe'}" private`;
        case 'STAPLE_ADDED':
            return `${actor} added ${meta.ingredientName || 'an ingredient'} to household staples`;
        case 'STAPLE_REMOVED':
            return `${actor} removed ${meta.ingredientName || 'an ingredient'} from household staples`;
        default:
            return `${actor} updated the household`;
    }
};

const formatRelativeTime = (iso: string): string => {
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

interface HouseholdManagerProps {
    /** Hub's households-list refetch — keeps the switcher fresh after joins/leaves */
    onHouseholdsChanged?: () => void;
}

export const HouseholdManager = ({ onHouseholdsChanged }: HouseholdManagerProps) => {
    const { user, switchHousehold, updateUserParams } = useAuth();
    
    const [householdData, setHouseholdData] = useState<any>(null);
    const [myInvites, setMyInvites] = useState<any[]>([]);
    const [inviteLink, setInviteLink] = useState<string>("");
    const [activity, setActivity] = useState<any[]>([]);
    
    const [inviteEmail, setInviteEmail] = useState('');
    const [newHouseholdName, setNewHouseholdName] = useState('');
    const [creatingHousehold, setCreatingHousehold] = useState(false);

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
                setMyInvites(invData.data);
            }
            if (actRes.ok) {
                const actData = await actRes.json();
                setActivity(actData.data || []);
            }
        } catch (err) { console.error(err); }
    };

    useEffect(() => { fetchAllData(); }, [user?.activeHouseholdId]);

    const myRole = householdData?.members?.find((m: any) => m.user.id === user?.id)?.role;
    const isPrivileged = myRole === 'OWNER' || myRole === 'ADMIN';

    const handleInvite = async (e: React.FormEvent) => {
        e.preventDefault();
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
                toast.success("Invite link generated — share it!");
                fetchAllData();
            } else {
                toast.error(result.message || "Failed to generate link");
            }
        } catch (err) { toast.error("Failed to invite"); }
    };

    const handleRevokeInvite = async (inviteId: string) => {
        if (!confirm("Revoke this invitation?")) return;
        try {
            await fetchWithAuth(`${API_BASE}/household/invites/revoke`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inviteId })
            });
            toast.success("Invite revoked");
            fetchAllData();
        } catch (err) { toast.error("Failed to revoke invite"); }
    };

    const handleRemoveMember = async (targetUserId: string) => {
        if (!confirm("Remove this member?")) return;
        try {
            await fetchWithAuth(`${API_BASE}/household/remove-member`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetUserId })
            });
            toast.success("Member removed");
            fetchAllData();
        } catch (err) { toast.error("Failed to remove member"); }
    };

    const handleToggleRole = async (targetUserId: string) => {
        try {
            await fetchWithAuth(`${API_BASE}/household/toggle-role`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetUserId })
            });
            toast.success("Member role updated");
            fetchAllData();
        } catch (err) { 
            toast.error("Failed to update member role"); 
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
                toast.success("Joined new household!");
                await switchHousehold(result.data.householdId);
                // Keep the hub's switcher list fresh (the new household now exists)
                onHouseholdsChanged?.();
            }
        } catch (err) { toast.error("Failed to join"); }
    };

    const handleRejectInvite = async (inviteId: string) => {
        try {
            await fetchWithAuth(`${API_BASE}/household/invites/reject`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ inviteId })
            });
            toast.success("Invite rejected");
            fetchAllData();
        } catch (err) { toast.error("Failed to reject"); }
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
            onHouseholdsChanged?.();
            const switched = await switchHousehold(newId);
            if (switched) toast.success(`Created ${result.data.name}`);
        } catch (err) {
            toast.error('Failed to create household');
        } finally {
            setCreatingHousehold(false);
        }
    };

    const handleLeave = async () => {
        if (!confirm("Leave this household? Your pantry items and recipes will be migrated to your new household.")) return;
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/leave`, { method: 'POST' });
            const result = await res.json();
            if (res.ok) {
                toast.success("Left household");
                // Server assigned a fallback household; adopt it directly
                // (no switchHousehold — that would clear the pantry we just migrated).
                updateUserParams({ activeHouseholdId: result.data.newHouseholdId });
                onHouseholdsChanged?.();
            } else {
                toast.error(result.message || "Failed to leave household");
            }
        } catch (err) { toast.error("Failed to leave household"); }
    };

    if (!householdData) return <div className="animate-pulse">Loading household...</div>;

    return (
        <div className="space-y-6 sm:space-y-8">
            {/* INBOUND INVITES */}
            {myInvites.length > 0 && (
                <div className="p-4 bg-orange-50 dark:bg-orange-900/30 rounded-xl border border-orange-200">
                    <h3 className="font-bold text-orange-800 dark:text-orange-200 mb-3 flex items-center gap-2">
                        <span>🔔</span> Pending Invitations
                    </h3>
                    <ul className="space-y-2">
                        {myInvites.map(inv => (
                            <li key={inv.id} className="flex flex-col sm:flex-row justify-between sm:items-center bg-white dark:bg-gray-800 p-3 rounded-lg shadow-sm gap-3">
                                <span className="font-medium text-sm text-center sm:text-left">Join <strong>{inv.household.name}</strong>?</span>
                                <div className="flex gap-2 justify-center sm:justify-end w-full sm:w-auto">
                                    <button onClick={() => handleAcceptInvite(inv.token)} className="flex-1 sm:flex-none text-xs bg-green-500 text-white px-4 py-2 sm:py-1.5 rounded-lg sm:rounded hover:bg-green-600 font-bold">Accept</button>
                                    <button onClick={() => handleRejectInvite(inv.id)} className="flex-1 sm:flex-none text-xs bg-red-100 text-red-600 px-4 py-2 sm:py-1.5 rounded-lg sm:rounded hover:bg-red-200 font-bold">Decline</button>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {/* MEMBERS LIST */}
            <div>
                <h3 className="text-xs sm:text-sm font-bold text-gray-400 uppercase tracking-widest mb-3">Members</h3>
                <ul className="space-y-2">
                    {householdData.members.map((m: any) => (
                        <li key={m.user.id} className="flex flex-col sm:flex-row justify-between sm:items-center p-3 sm:p-4 border border-gray-100 dark:border-gray-800 rounded-xl bg-white dark:bg-gray-900/50 gap-3 sm:gap-0">
                            <div className="flex items-center gap-3">
                                <span className="font-bold text-gray-900 dark:text-gray-100 text-sm sm:text-base">{m.user.alias || m.user.firstName || m.user.email}</span>
                                {m.user.id === user?.id && <span className="bg-blue-100 text-blue-800 text-[9px] sm:text-[10px] px-2 py-0.5 rounded-full font-bold">YOU</span>}
                                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-2 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded-md">
                                    {m.role}
                                </span>
                            </div>
                            
                            <div className="flex gap-2 w-full sm:w-auto">
                                {myRole === 'OWNER' && m.user.id !== user?.id && m.role !== 'OWNER' && (
                                    <button 
                                        onClick={() => handleToggleRole(m.user.id)} 
                                        className="flex-1 sm:flex-none text-xs text-blue-600 bg-blue-50 hover:bg-blue-100 dark:text-blue-400 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 px-3 py-2 sm:py-1 rounded-lg font-bold transition-colors"
                                    >
                                        {m.role === 'ADMIN' ? 'Demote to Member' : 'Promote to Admin'}
                                    </button>
                                )}
                                {isPrivileged && m.user.id !== user?.id && m.role !== 'OWNER' && (
                                    <button onClick={() => handleRemoveMember(m.user.id)} className="flex-1 sm:flex-none text-xs text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-3 py-2 sm:py-1 rounded-lg font-bold transition-colors">
                                        Remove Member
                                    </button>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>
            </div>

            {/* CREATE HOUSEHOLD */}
            <div className="bg-gray-50 dark:bg-gray-900 p-4 sm:p-5 rounded-xl border border-gray-100 dark:border-gray-800">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-1">Create a New Household</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                    Start a fresh shared space for a different group. You'll be its owner and switched to it.
                </p>
                <form onSubmit={handleCreateHousehold} className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                    <input
                        type="text"
                        maxLength={60}
                        value={newHouseholdName}
                        onChange={(e) => setNewHouseholdName(e.target.value)}
                        placeholder="Household name..."
                        className="flex-1 p-3 text-sm border border-gray-200 dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:border-orange-500"
                    />
                    <button
                        type="submit"
                        disabled={creatingHousehold}
                        className="px-6 py-3 bg-gray-900 dark:bg-orange-500 text-white rounded-xl font-bold text-sm hover:opacity-90 transition disabled:opacity-50"
                    >
                        {creatingHousehold ? 'Creating...' : 'Create Household'}
                    </button>
                </form>
            </div>

            {/* RECENT ACTIVITY */}
            <div>
                <h3 className="text-xs sm:text-sm font-bold text-gray-400 uppercase tracking-widest mb-3">Recent Activity</h3>
                {activity.length === 0 ? (
                    <p className="text-sm text-gray-400 dark:text-gray-500 bg-white dark:bg-gray-900/50 border border-gray-100 dark:border-gray-800 rounded-xl p-4">
                        No activity yet. Invites, joins, shared recipes, and staple changes will show up here.
                    </p>
                ) : (
                    <ul className="space-y-2">
                        {activity.map((entry: any) => (
                            <li key={entry.id} className="flex items-start justify-between gap-3 p-3 border border-gray-100 dark:border-gray-800 rounded-xl bg-white dark:bg-gray-900/50">
                                <span className="text-sm text-gray-700 dark:text-gray-300">{formatActivity(entry)}</span>
                                <span className="text-[11px] font-bold text-gray-400 whitespace-nowrap shrink-0">{formatRelativeTime(entry.createdAt)}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {/* DANGER ZONE: LEAVE HOUSEHOLD */}
            <div>
                <button
                    onClick={handleLeave}
                    className="text-xs text-red-600 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 px-4 py-2 rounded-lg font-bold transition-colors"
                >
                    Leave Household
                </button>
            </div>

            {/* INVITE NEW MEMBER */}
            {isPrivileged && (
                <div className="bg-gray-50 dark:bg-gray-900 p-4 sm:p-5 rounded-xl border border-gray-100 dark:border-gray-800">
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-3">Invite Someone New</h3>
                    <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                        <input 
                            type="email" 
                            required // <-- Add this back
                            value={inviteEmail}
                            onChange={(e) => setInviteEmail(e.target.value)}
                            placeholder="Enter recipient email..."
                            className="flex-1 p-3 text-sm border border-gray-200 dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:border-orange-500"
                        />
                        <button type="submit" className="px-6 py-3 bg-gray-900 dark:bg-orange-500 text-white rounded-xl font-bold text-sm hover:opacity-90 transition">
                            Generate Link
                        </button>
                    </form>

                    {inviteLink && (
                        <div className="mt-4 p-4 bg-green-50 dark:bg-green-900/30 rounded-xl border border-green-200 flex flex-col gap-2">
                            <p className="text-sm font-bold text-green-800 dark:text-green-400">Invite link generated — share it:</p>
                            <input 
                                readOnly 
                                value={inviteLink} 
                                className="w-full p-2.5 text-sm bg-white dark:bg-gray-800 border border-green-200 dark:border-green-800 rounded-lg outline-none font-medium text-gray-700 dark:text-gray-300"
                                onClick={(e) => e.currentTarget.select()}
                            />
                        </div>
                    )}

                    {/* OUTBOUND PENDING INVITES */}
                    {householdData.invites?.length > 0 && (
                        <div className="mt-6 pt-5 border-t border-gray-200 dark:border-gray-800">
                            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">Pending Outbound Links</h4>
                            <ul className="space-y-2">
                                {householdData.invites.map((inv: any) => (
                                    <li key={inv.id} className="text-xs flex flex-col sm:flex-row sm:items-center justify-between bg-white dark:bg-gray-800 p-3 rounded-lg border border-gray-100 dark:border-gray-700 gap-2 sm:gap-0">
                                        <div className="flex flex-col">
                                            <span className="font-bold text-gray-800 dark:text-gray-200">{inv.email}</span>
                                            <span className="text-gray-500">Expires in {Math.ceil((new Date(inv.expiresAt).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))} days</span>
                                        </div>
                                        <button 
                                            onClick={() => handleRevokeInvite(inv.id)} 
                                            className="text-red-500 hover:text-red-700 font-bold bg-red-50 dark:bg-red-900/20 px-3 py-1.5 rounded-md w-full sm:w-auto mt-2 sm:mt-0"
                                        >
                                            Revoke
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
