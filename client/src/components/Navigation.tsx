import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getDisplayName } from '../utils/userUtils';
import { API_BASE } from '../utils/apiConfig';
import { fetchWithAuth } from '../utils/apiClient';
import { BellRing, Menu, X } from 'lucide-react';
import { pantryService } from '../services/pantryService';

export const Navigation = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { user, isAuthenticated, isAdmin, logout } = useAuth();

    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [pantryCount, setPantryCount] = useState(0);
    const [shoppingCount, setShoppingCount] = useState(0);
    const [inviteCount, setInviteCount] = useState(0);

    const fetchAllCounts = async () => {
        try {
            if (isAuthenticated && user?.id) {
                const [pantryData, inviteRes, shoppingRes] = await Promise.all([
                    pantryService.getPantry(),
                    fetchWithAuth(`${API_BASE}/household/invites/me`),
                    fetchWithAuth(`${API_BASE}/shopping`)
                ]);

                if (Array.isArray(pantryData)) {
                    setPantryCount(pantryData.length);
                }

                if (inviteRes.ok) {
                    const iResult = await inviteRes.json();
                    setInviteCount(iResult.data?.length || 0);
                }

                if (shoppingRes.ok) {
                    const sResult = await shoppingRes.json();
                    const sList = sResult.data || [];
                    setShoppingCount(sList.filter((i: any) => !i.bought).length);
                }
            }
        } catch (err) {
            console.error("Failed to refresh counts", err);
        }
    };

    useEffect(() => {
        fetchAllCounts();

        window.addEventListener('pantryUpdated', fetchAllCounts);
        window.addEventListener('shoppingListUpdated', fetchAllCounts);

        return () => {
            window.removeEventListener('pantryUpdated', fetchAllCounts);
            window.removeEventListener('shoppingListUpdated', fetchAllCounts);
        };
    }, [location.pathname, isAuthenticated, user?.id]);

    // Close mobile menu when route changes
    useEffect(() => {
        setIsMobileMenuOpen(false);
    }, [location.pathname]);

    const handleLogout = () => {
        logout();
        navigate('/auth');
    };

    const isActive = (path: string) => location.pathname === path;

    return (
        <>
            {inviteCount > 0 && (
                <div
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') navigate('/household');
                    }}
                    className="bg-orange-500 text-white px-4 py-2.5 text-center text-sm font-bold flex items-center justify-center gap-2 cursor-pointer hover:bg-orange-600 transition-colors z-[60] relative"
                    onClick={() => navigate('/household')}
                >
                    <BellRing size={16} className="animate-bounce shrink-0" />
                    <span>
                        You have {inviteCount} pending household invitation{inviteCount > 1 ? 's' : ''}. Click to view.
                    </span>
                </div>
            )}
            <nav className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 sticky top-0 z-[70] shadow-sm">
                <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">

                    <div className="flex items-center shrink-0">
                        <Link to="/" className="text-xl font-black text-orange-600 tracking-tighter hover:opacity-80 transition-opacity whitespace-nowrap">
                            FRIDGE2PLATE
                        </Link>
                    </div>

                    <div className="hidden lg:flex items-center gap-6 xl:gap-8">
                        <Link to="/discovery" className={`text-sm font-bold transition-colors whitespace-nowrap ${isActive('/discovery') ? 'text-orange-600' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}>
                            Discovery
                        </Link>

                        {isAuthenticated && (
                            <>
                                <Link to="/favorites" className={`text-sm font-bold transition-colors whitespace-nowrap ${isActive('/favorites') ? 'text-orange-600' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}>
                                    My Cookbook
                                </Link>

                                <Link to="/pantry" className={`relative text-sm font-bold transition-colors whitespace-nowrap ${isActive('/pantry') ? 'text-orange-600' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}>
                                    Pantry
                                    {pantryCount > 0 && (
                                        <span className="absolute -top-2 -right-4 bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-[10px] px-1.5 py-0.5 rounded-full">
                                            {pantryCount}
                                        </span>
                                    )}
                                </Link>

                                <Link to="/household" className={`text-sm font-bold transition-colors whitespace-nowrap ${isActive('/household') ? 'text-orange-600' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}>
                                    Household
                                </Link>

                                {isAdmin && (
                                    <Link to="/admin" className={`text-sm font-bold transition-colors whitespace-nowrap ${isActive('/admin') ? 'text-orange-600' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'}`}>
                                        Admin
                                    </Link>
                                )}
                            </>
                        )}

                        {/* Divider */}
                        <div className="h-6 w-px bg-gray-200 dark:bg-gray-700 shrink-0" />

                        {isAuthenticated ? (
                            <div className="flex items-center gap-5 shrink-0">
                                <Link to="/shopping-list" className="relative flex items-center gap-2 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white px-3 py-2 rounded-xl font-bold hover:bg-gray-100 dark:hover:bg-gray-700 transition-all border border-gray-100 dark:border-gray-800/50">
                                    <span className="text-lg leading-none">🛒</span>
                                    {shoppingCount > 0 && (
                                        <span className="absolute -top-2 -right-2 bg-orange-600 dark:bg-orange-500 text-white text-[10px] w-5 h-5 flex items-center justify-center rounded-full border-2 border-white dark:border-gray-900">
                                            {shoppingCount}
                                        </span>
                                    )}
                                </Link>

                                <div className="flex flex-col items-end border-l pl-5 border-gray-100 dark:border-gray-800/50">
                                    <Link to="/profile" className="text-xs font-black text-gray-900 dark:text-white leading-none hover:text-orange-600 dark:hover:text-orange-500 transition-colors whitespace-nowrap">
                                        {getDisplayName(user)}
                                    </Link>
                                    {isAdmin && (
                                        <span className="text-[9px] font-black text-orange-500 uppercase tracking-tighter mt-0.5">
                                            Admin
                                        </span>
                                    )}
                                </div>

                                <button onClick={handleLogout} className="bg-gray-900 text-white px-4 py-2 rounded-xl font-bold text-xs hover:bg-red-600 dark:hover:bg-red-500 transition-all whitespace-nowrap">
                                    Logout
                                </button>
                            </div>
                        ) : (
                            <Link to="/auth" className="bg-orange-600 hover:bg-orange-700 dark:bg-orange-500 dark:hover:bg-orange-600 text-white px-6 py-2 rounded-xl font-bold text-sm transition-all shadow-md shadow-orange-100 dark:shadow-none whitespace-nowrap">
                                Sign In
                            </Link>
                        )}
                    </div>

                    <div className="flex lg:hidden items-center gap-4">
                        {/* Quick Access Mobile Cart */}
                        {isAuthenticated && (
                            <Link to="/shopping-list" className="relative p-1" aria-label="Shopping list">
                                <span className="text-xl">🛒</span>
                                {shoppingCount > 0 && (
                                    <span className="absolute -top-1 -right-1 bg-orange-600 dark:bg-orange-500 text-white text-[9px] w-4 h-4 flex items-center justify-center rounded-full border border-white dark:border-gray-900">
                                        {shoppingCount}
                                    </span>
                                )}
                            </Link>
                        )}

                        <button
                            type="button"
                            aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                            aria-expanded={isMobileMenuOpen}
                            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                            className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg focus:outline-none p-1.5 transition-colors"
                        >
                            {isMobileMenuOpen ? <X size={26} /> : <Menu size={26} />}
                        </button>
                    </div>
                </div>

                {/* MOBILE DROPDOWN MENU */}
                {isMobileMenuOpen && (
                    <div className="lg:hidden absolute top-16 left-0 w-full bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 shadow-xl flex flex-col px-6 py-4 z-[65]">
                        <div className="flex flex-col gap-4">
                            <Link to="/discovery" className={`text-base font-bold ${isActive('/discovery') ? 'text-orange-600 dark:text-orange-500' : 'text-gray-800 dark:text-gray-200'}`}>
                                Discovery
                            </Link>

                            {isAuthenticated && (
                                <>
                                    <Link to="/favorites" className={`text-base font-bold ${isActive('/favorites') ? 'text-orange-600 dark:text-orange-500' : 'text-gray-800 dark:text-gray-200'}`}>
                                        My Cookbook
                                    </Link>

                                    <Link to="/pantry" className={`flex justify-between items-center text-base font-bold ${isActive('/pantry') ? 'text-orange-600 dark:text-orange-500' : 'text-gray-800 dark:text-gray-200'}`}>
                                        <span>Pantry</span>
                                        {pantryCount > 0 && (
                                            <span className="bg-gray-900 text-white dark:bg-orange-500 dark:text-white text-xs px-2 py-0.5 rounded-full">
                                                {pantryCount} items
                                            </span>
                                        )}
                                    </Link>

                                    <Link to="/household" className={`text-base font-bold ${isActive('/household') ? 'text-orange-600 dark:text-orange-500' : 'text-gray-800 dark:text-gray-200'}`}>
                                        Household
                                    </Link>

                                    <Link to="/shopping-list" className={`flex justify-between items-center text-base font-bold ${isActive('/shopping-list') ? 'text-orange-600 dark:text-orange-500' : 'text-gray-800 dark:text-gray-200'}`}>
                                        <span>Shopping List</span>
                                        {shoppingCount > 0 && (
                                            <span className="bg-orange-600 dark:bg-orange-500 text-white text-xs px-2 py-0.5 rounded-full">
                                                {shoppingCount} items
                                            </span>
                                        )}
                                    </Link>

                                    {isAdmin && (
                                        <Link to="/admin" className={`text-base font-bold ${isActive('/admin') ? 'text-orange-600 dark:text-orange-500' : 'text-gray-800 dark:text-gray-200'}`}>
                                            Admin Dashboard
                                        </Link>
                                    )}
                                </>
                            )}
                        </div>

                        <div className="h-px w-full bg-gray-100 dark:bg-gray-800 my-5" />

                        {isAuthenticated ? (
                            <div className="flex justify-between items-center bg-gray-50 dark:bg-gray-800 p-4 rounded-xl border border-gray-100 dark:border-gray-800/50">
                                <div className="flex flex-col">
                                    <Link to="/profile" className="text-sm font-black text-gray-900 dark:text-gray-200 hover:text-orange-600 dark:hover:text-orange-500">
                                        {getDisplayName(user)}
                                    </Link>
                                    <span className="text-xs text-gray-500 dark:text-gray-400">Manage Account</span>
                                </div>
                                <button onClick={handleLogout} className="bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-100 px-4 py-2 rounded-lg font-bold text-sm hover:bg-red-600 dark:hover:bg-red-500 hover:text-white transition-colors">
                                    Logout
                                </button>
                            </div>
                        ) : (
                            <Link to="/auth" className="block text-center bg-orange-600 text-white dark:bg-orange-500 px-6 py-3 rounded-xl font-bold text-base shadow-md shadow-orange-100 dark:shadow-none">
                                Sign In
                            </Link>
                        )}
                    </div>
                )}
            </nav>
        </>
    );
};
