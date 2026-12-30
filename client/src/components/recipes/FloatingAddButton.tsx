import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { HUB_TAB_EVENT, getHubTab } from '../../utils/events';


const FloatingAddButton = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { isAuthenticated } = useAuth();

    // The /household hub reports its active tab via a window event. The module
    // mirror in events.ts survives navigation, so we can sync it synchronously
    // when (re)entering /household instead of waiting for the next dispatch.
    const [hubTab, setHubTab] = useState<string | null>(getHubTab());

    useEffect(() => {
        setHubTab(getHubTab());
        if (location.pathname !== '/household') return;

        const handler = (e: Event) => setHubTab((e as CustomEvent).detail?.tab ?? null);
        window.addEventListener(HUB_TAB_EVENT, handler);
        return () => window.removeEventListener(HUB_TAB_EVENT, handler);
    }, [location.pathname]);

    // Manual-test issue #6: the FAB is allowed ONLY on Discovery, Favorites
    // (My Cookbook) and the Household hub while its Recipes tab is active.
    const isAllowed =
        location.pathname === '/discovery' ||
        location.pathname === '/favorites' ||
        (location.pathname === '/household' && hubTab === 'recipes');

    return (
        <>
            {isAuthenticated && isAllowed &&
                <button
                    onClick={() => navigate('/recipe/add')}
                    className="fixed bottom-10 right-10 z-50 group flex items-center gap-2 bg-gray-900 dark:bg-orange-500 text-white p-4 rounded-2xl shadow-2xl shadow-orange-200 dark:shadow-none hover:bg-orange-500 dark:hover:bg-orange-600 hover:scale-110 active:scale-95 transition-all duration-300"
                    aria-label="Add New Recipe"
                >
                    <Plus size={28} strokeWidth={3} className="group-hover:rotate-90 transition-transform duration-300" />

                    {/* Optional: Text that expands on hover */}
                    <span className="max-w-0 overflow-hidden whitespace-nowrap group-hover:max-w-xs transition-all duration-300 font-black uppercase tracking-widest text-sm">
                        Add Recipe
                    </span>
                </button>
            }
        </>
    );
};

export default FloatingAddButton;