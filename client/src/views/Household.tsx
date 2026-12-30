import { useState, useEffect, useMemo, useRef } from 'react';
import { useInView } from 'react-intersection-observer';
import { useAuth } from '../context/AuthContext';
import { fetchWithAuth } from '../utils/apiClient';
import { API_BASE } from '../utils/apiConfig';
import { taxonomyService } from '../services/taxonomyService';
import { notifyHubTabChange } from '../utils/events';
import { HouseholdManager } from '../components/Household/HouseholdManager';
import RecipeCard from '../components/recipes/RecipeCard';
import { RecipeModal } from '../components/recipes/RecipeModal';
import { toast } from 'react-hot-toast';
import { Star, ChevronDown, ChevronRight, Users, UtensilsCrossed, Package, Search, Check, Plus } from 'lucide-react';

type HubTab = 'members' | 'recipes' | 'staples';

const Household = () => {
    const { user, switchHousehold } = useAuth();

    // --- Hub shell state ---
    const [activeTab, setActiveTab] = useState<HubTab>('members');
    const [switcherOpen, setSwitcherOpen] = useState(false);
    const switcherRef = useRef<HTMLDivElement>(null);

    // --- Household membership (switcher source) ---
    const [households, setHouseholds] = useState<any[]>([]);

    // --- Recipes tab state ---
    const [taxonomy, setTaxonomy] = useState<any>(null);
    const [recipes, setRecipes] = useState<any[]>([]);
    const [selectedRecipe, setSelectedRecipe] = useState<any>(null);
    const [searchInput, setSearchInput] = useState('');   // transient, committed on Enter/click
    const [searchQuery, setSearchQuery] = useState('');   // committed
    const [categoryFilter, setCategoryFilter] = useState('');
    const [reloadKey, setReloadKey] = useState(0);        // bumped on modal close to force refetch
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const lastFiltersRef = useRef('');
    const { ref: loadMoreRef, inView } = useInView({ threshold: 0.1 });

    // --- Staples tab state ---
    const [stapleIds, setStapleIds] = useState<string[]>([]);
    const [staplesLoading, setStaplesLoading] = useState(true);
    const [stapleSearch, setStapleSearch] = useState('');
    const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());

    // --- FAB mirror: report active tab on every change (incl. initial mount),
    //     reset the mirror on unmount so FloatingAddButton hides off-hub ---
    useEffect(() => {
        notifyHubTabChange(activeTab);
    }, [activeTab]);

    useEffect(() => {
        return () => notifyHubTabChange(null);
    }, []);

    // --- Switcher: outside click closes without switching ---
    useEffect(() => {
        if (!switcherOpen) return;
        const handleClickOutside = (e: MouseEvent) => {
            if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
                setSwitcherOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [switcherOpen]);

    // --- Households list (GET /household/mine) ---
    const fetchHouseholds = async () => {
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/mine`);
            if (res.ok) {
                const result = await res.json();
                setHouseholds(result.data || []);
            }
        } catch (err) { console.error(err); }
    };

    useEffect(() => { fetchHouseholds(); }, []);

    // --- Taxonomy: shared by the recipes category filter and the staples base list ---
    useEffect(() => {
        const loadTaxonomy = async () => {
            try {
                const taxData = await taxonomyService.getTaxonomy();
                if (taxData) setTaxonomy(taxData);
            } catch (err) {
                console.error("Failed to load taxonomy", err);
            }
        };
        loadTaxonomy();
    }, []);

    // --- Switcher trigger label: resolve from the fetched households list
    //     (switchHousehold only updates activeHouseholdId, not the name object) ---
    const activeHouseholdName = useMemo(() => {
        const row = households.find((h: any) => h.household.id === user?.activeHouseholdId);
        return row?.household.name || user?.activeHousehold?.name || 'Household';
    }, [households, user]);

    const handleSwitch = async (householdId: string, householdName: string) => {
        setSwitcherOpen(false); // close before the call
        if (householdId === user?.activeHouseholdId) return;
        // AuthContext toasts its own failure message — do not double-toast here.
        const ok = await switchHousehold(householdId);
        if (ok) toast.success(`Switched to ${householdName}`);
    };

    // --- Staples tab: fetch the household's staple ingredient IDs ---
    const fetchStaples = async () => {
        try {
            const res = await fetchWithAuth(`${API_BASE}/household/staples`);
            if (res.ok) {
                const result = await res.json();
                setStapleIds(result.data || []);
            }
        } catch (err) { console.error(err); }
        finally { setStaplesLoading(false); }
    };

    useEffect(() => { fetchStaples(); }, []);

    // Base list = staple-marked ingredients only (isDefaultStaple OR in stapleIds),
    // grouped by ingredient categoryId (Pantry pattern).
    const groupedStaples = useMemo(() => {
        const groups: Record<string, any[]> = { uncategorized: [] };
        if (!taxonomy) return groups;
        if (taxonomy.ingredientCategories) {
            taxonomy.ingredientCategories.forEach((cat: any) => { groups[cat.id] = []; });
        }
        const stapleSet = new Set(stapleIds);
        (taxonomy.ingredients || []).forEach((ing: any) => {
            if (!ing.isDefaultStaple && !stapleSet.has(ing.id)) return;
            if (ing.categoryId && groups[ing.categoryId]) groups[ing.categoryId].push(ing);
            else groups['uncategorized'].push(ing);
        });
        return groups;
    }, [taxonomy, stapleIds]);

    // Visible staple categories: real categories + 'uncategorized' -> "Other Essentials".
    // (Search is an add-candidate input — see filteredStapleResults — it no longer filters the list.)
    const visibleStapleCategories = useMemo(() => {
        if (!taxonomy) return [];
        const cats = taxonomy.ingredientCategories.map((c: any) => ({ ...c, isUncategorized: false }));
        cats.push({ id: 'uncategorized', name: 'Other Essentials', isUncategorized: true });
        return cats;
    }, [taxonomy]);

    // Add-candidate autocomplete (Pantry pattern): taxonomy ingredients matching
    // the search that are not already staples (global or household).
    const filteredStapleResults = useMemo(() => {
        if (!taxonomy || !stapleSearch) return [];
        const stapleSet = new Set(stapleIds);
        return (taxonomy.ingredients || []).filter((ing: any) =>
            ing.name.toLowerCase().includes(stapleSearch.toLowerCase()) &&
            !ing.isDefaultStaple &&
            !stapleSet.has(ing.id)
        );
    }, [taxonomy, stapleSearch, stapleIds]);

    const toggleCategory = (categoryId: string, forceExpand: boolean = false) => {
        setExpandedCategories(prev => {
            const next = new Set(prev);
            if (forceExpand) next.add(categoryId);
            else next.has(categoryId) ? next.delete(categoryId) : next.add(categoryId);
            return next;
        });
    };

    const handleToggleStaple = async (ingredientId: string, currentStatus: boolean) => {
        const newStatus = !currentStatus;

        // Optimistic update of the staples master list
        setStapleIds(prev =>
            newStatus ? [...prev, ingredientId] : prev.filter(id => id !== ingredientId)
        );

        try {
            await fetchWithAuth(`${API_BASE}/household/staples/toggle`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ingredientId })
            });
            toast.success(newStatus ? "Added to Household Staples" : "Removed from Household Staples");
        } catch (error) {
            // Revert on failure
            setStapleIds(prev =>
                currentStatus ? [...prev, ingredientId] : prev.filter(id => id !== ingredientId)
            );
            toast.error("Failed to update staple status");
        }
    };

    // Clicking a search candidate adds it as a household staple (Pantry addToPantry pattern):
    // clear the search and force-expand the ingredient's category so the new staple is visible.
    const handleAddStaple = (ing: any) => {
        handleToggleStaple(ing.id, false);
        setStapleSearch('');
        if (ing.categoryId) toggleCategory(ing.categoryId, true);
    };

    // --- Recipes tab: committed search + category filter (Discovery pattern) ---
    const filtersStr = useMemo(
        () => JSON.stringify({ search: searchQuery, categoryId: categoryFilter }),
        [searchQuery, categoryFilter]
    );

    useEffect(() => {
        let isSubscribed = true;
        const isNewSearch = lastFiltersRef.current !== filtersStr;
        lastFiltersRef.current = filtersStr;

        // Filter change -> reset pagination to page 1 and refetch
        if (isNewSearch && page !== 1) {
            setPage(1);
            return;
        }

        const loadRecipes = async () => {
            if (page > 1 && !hasMore) return;

            try {
                page === 1 ? setLoading(true) : setLoadingMore(true);

                const params = new URLSearchParams({
                    scope: 'household',
                    page: page.toString(),
                    limit: '12'
                });
                if (categoryFilter) params.append('categoryId', categoryFilter);
                if (searchQuery.trim()) params.append('search', searchQuery.trim());

                const response = await fetchWithAuth(`${API_BASE}/recipes/matches?${params.toString()}`);
                const result = await response.json();

                if (isSubscribed && result.status === 'success') {
                    const { recipes: newRecipes, hasMore: moreAvailable } = result.data;
                    setRecipes(prev => {
                        if (page === 1) return newRecipes;
                        const existingIds = new Set(prev.map((r: any) => r.id));
                        const uniqueNew = newRecipes.filter((r: any) => !existingIds.has(r.id));
                        return [...prev, ...uniqueNew];
                    });
                    setHasMore(moreAvailable);
                }
            } catch (error) {
                console.error("Fetch error:", error);
            } finally {
                if (isSubscribed) {
                    setLoading(false);
                    setLoadingMore(false);
                }
            }
        };

        loadRecipes();
        return () => { isSubscribed = false; };
    }, [page, filtersStr, reloadKey]);

    // Trigger next page on scroll
    useEffect(() => {
        if (inView && hasMore && !loadingMore && !loading) {
            setPage(prev => prev + 1);
        }
    }, [inView, hasMore, loadingMore, loading]);

    // Commit the transient search input (Enter key / button click)
    const commitSearch = () => {
        setSearchQuery(searchInput);
        setPage(1);
    };

    // Modal close: reload recipe pages (reset to page 1 + refetch),
    // unlike Discovery's in-place favorite write-back.
    const handleCloseModal = () => {
        setSelectedRecipe(null);
        setPage(1);
        setReloadKey(k => k + 1);
    };

    const hubTabs: { id: HubTab; label: string; Icon: any }[] = [
        { id: 'members', label: 'Members', Icon: Users },
        { id: 'recipes', label: 'Recipes', Icon: UtensilsCrossed },
        { id: 'staples', label: 'Staples', Icon: Package },
    ];

    return (
        <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6 pb-32 animate-in fade-in">
            {/* HEADER: the household name is the switcher trigger (issue 3) */}
            <header className="border-b border-gray-100 dark:border-gray-800/50 pb-4">
                <div className="relative inline-block" ref={switcherRef}>
                    <button
                        onClick={() => setSwitcherOpen(prev => !prev)}
                        className="flex items-center gap-2 text-left"
                        title="Switch household"
                    >
                        <h1 className="text-3xl sm:text-4xl font-black text-gray-900 dark:text-white tracking-tight">
                            {activeHouseholdName}
                        </h1>
                        <ChevronDown size={26} className={`text-gray-400 shrink-0 transition-transform ${switcherOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {switcherOpen && (
                        <div className="absolute left-0 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl shadow-xl z-50 overflow-hidden">
                            {households.length === 0 ? (
                                <div className="p-4 text-sm font-bold text-gray-400">No households yet</div>
                            ) : (
                                households.map((row: any) => {
                                    const h = row.household;
                                    const isActive = h.id === user?.activeHouseholdId;
                                    return (
                                        <button
                                            key={h.id}
                                            onClick={() => handleSwitch(h.id, h.name)}
                                            className={`w-full flex items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${isActive
                                                ? 'bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-400'
                                                : 'hover:bg-gray-50 dark:hover:bg-gray-800/50 text-gray-800 dark:text-gray-200'}`}
                                        >
                                            <span className="font-bold truncate">{h.name}</span>
                                            {isActive && <Check size={16} className="shrink-0" />}
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    )}
                </div>
            </header>

            {/* TABS: exactly members / recipes / staples */}
            <div className="flex gap-2 p-1 bg-gray-100 dark:bg-gray-800/50 rounded-xl">
                {hubTabs.map(({ id, label, Icon }) => (
                    <button
                        key={id}
                        onClick={() => setActiveTab(id)}
                        className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-2 ${activeTab === id
                            ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                            : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
                    >
                        <Icon size={16} className={activeTab === id ? 'text-orange-500' : ''} />
                        {label}
                    </button>
                ))}
            </div>

            {/* --- MEMBERS TAB --- */}
            {activeTab === 'members' && <HouseholdManager onHouseholdsChanged={fetchHouseholds} />}

            {/* --- RECIPES TAB --- */}
            {activeTab === 'recipes' && (
                <section className="space-y-4">
                    {/* Lightweight transient search committed on Enter/click + category select */}
                    <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input
                                type="text"
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') commitSearch(); }}
                                placeholder="Search household recipes..."
                                className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:border-orange-500"
                            />
                        </div>
                        <button
                            onClick={commitSearch}
                            className="px-5 py-2.5 bg-gray-900 dark:bg-orange-500 text-white rounded-xl font-bold text-sm hover:opacity-90 transition"
                        >
                            Search
                        </button>
                        <select
                            value={categoryFilter}
                            onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
                            className="px-3 py-2.5 text-sm border border-gray-200 dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:border-orange-500"
                        >
                            <option value="">All Categories</option>
                            {(taxonomy?.categories || []).map((cat: any) => (
                                <option key={cat.id} value={cat.id}>{cat.name}</option>
                            ))}
                        </select>
                    </div>

                    {loading && page === 1 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 animate-pulse">
                            {[...Array(8)].map((_, i) => <div key={i} className="h-96 bg-gray-100 dark:bg-gray-800 rounded-3xl" />)}
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                            {recipes.map((recipe: any) => (
                                <div
                                    key={recipe.slug}
                                    onClick={() => setSelectedRecipe(recipe)}
                                    className="cursor-pointer"
                                >
                                    <RecipeCard recipe={recipe} initialFavorite={recipe.isFavorite || false} />
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Empty State */}
                    {recipes.length === 0 && !loading && (
                        <div className="text-center py-20 bg-gray-50 dark:bg-gray-800 rounded-3xl border-2 border-dashed border-gray-200 dark:border-gray-800">
                            <span className="text-4xl mb-4 block">🍳</span>
                            <h3 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-2">No recipes found</h3>
                            <p className="text-gray-500 dark:text-gray-400 font-medium max-w-md mx-auto">
                                This household has no matching recipes. Try a different search or category.
                            </p>
                        </div>
                    )}

                    {hasMore && recipes.length > 0 && (
                        <div ref={loadMoreRef} className="py-10 text-center">
                            {loadingMore ? <span className="text-gray-400 font-bold animate-pulse">Loading more recipes...</span> : <span className="text-transparent">Scroll trigger</span>}
                        </div>
                    )}

                    {!hasMore && recipes.length > 0 && (
                        <div className="py-10 text-center text-gray-400 font-bold text-sm uppercase tracking-widest">
                            You've reached the end
                        </div>
                    )}
                </section>
            )}

            {/* --- STAPLES TAB --- */}
            {activeTab === 'staples' && (
                <section className="space-y-4">
                    <div className="relative z-50">
                        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                            type="text"
                            value={stapleSearch}
                            onChange={(e) => setStapleSearch(e.target.value)}
                            placeholder="Search to add ingredients..."
                            className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:border-orange-500"
                        />

                        {stapleSearch && filteredStapleResults.length > 0 && (
                            <ul className="absolute mt-2 w-full bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 shadow-2xl max-h-72 rounded-2xl py-2 overflow-auto focus:outline-none z-50">
                                {filteredStapleResults.slice(0, 10).map((ing: any) => (
                                    <li
                                        key={ing.id}
                                        onClick={() => handleAddStaple(ing)}
                                        className="cursor-pointer select-none py-3 px-5 hover:bg-orange-50 dark:hover:bg-orange-500/15 flex justify-between items-center transition-colors group border-b border-gray-50 dark:border-gray-800/50 last:border-0"
                                    >
                                        <span className="text-gray-700 dark:text-gray-300 font-bold group-hover:text-orange-600">
                                            {ing.name}
                                        </span>
                                        <Plus size={18} className="text-gray-300 group-hover:text-orange-500" />
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    {staplesLoading || !taxonomy ? (
                        <div className="p-20 text-center font-bold text-gray-400 animate-pulse">Loading staples...</div>
                    ) : (
                        <div className="space-y-4">
                            {visibleStapleCategories.map((category: any) => {
                                const items = groupedStaples[category.id] || [];
                                if (items.length === 0) return null;
                                const isExpanded = expandedCategories.has(category.id);

                                return (
                                    <div key={category.id} className="bg-white dark:bg-gray-900 rounded-3xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
                                        <button
                                            onClick={() => toggleCategory(category.id)}
                                            className="w-full flex items-center justify-between p-5 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
                                        >
                                            <div className="flex items-center gap-3">
                                                {isExpanded ? <ChevronDown size={20} className="text-gray-400" /> : <ChevronRight size={20} className="text-gray-400" />}
                                                <h3 className="font-black text-gray-800 dark:text-gray-200 text-lg">{category.name}</h3>
                                                <span className="bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 text-xs font-bold px-2 py-1 rounded-md">{items.length}</span>
                                            </div>
                                        </button>

                                        {isExpanded && (
                                            <div className="px-5 pb-5 space-y-2">
                                                {items.map((ing: any) => {
                                                    const isStaple = ing.isDefaultStaple || stapleIds.includes(ing.id);
                                                    return (
                                                        <div key={ing.id} className="flex items-center justify-between gap-3 p-4 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-100 dark:border-gray-800">
                                                            <span className="font-bold text-gray-800 dark:text-gray-200">{ing.name}</span>
                                                            <button
                                                                onClick={() => handleToggleStaple(ing.id, isStaple)}
                                                                disabled={ing.isDefaultStaple}
                                                                title={ing.isDefaultStaple ? "Global staple (always on)" : "Toggle household staple"}
                                                                className={`p-1.5 rounded-full transition-colors ${ing.isDefaultStaple ? 'bg-yellow-100 text-yellow-400 cursor-not-allowed dark:bg-yellow-900/30 dark:text-yellow-600' : isStaple ? 'bg-yellow-100 text-yellow-500 hover:bg-yellow-200 dark:bg-yellow-500/20 dark:hover:bg-yellow-500/40' : 'bg-gray-200 text-gray-400 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-500 dark:hover:bg-gray-600'}`}
                                                            >
                                                                <Star size={16} className={isStaple ? 'fill-current' : ''} />
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {visibleStapleCategories.every((cat: any) => (groupedStaples[cat.id] || []).length === 0) && (
                                <div className="text-center py-20 bg-gray-50 dark:bg-gray-800 rounded-3xl border-2 border-dashed border-gray-200 dark:border-gray-800">
                                    <span className="text-4xl mb-4 block">🧺</span>
                                    <h3 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-2">No staples yet</h3>
                                    <p className="text-gray-500 dark:text-gray-400 font-medium max-w-md mx-auto">
                                        Star ingredients you always keep stocked — they'll show up here for the whole household.
                                    </p>
                                </div>
                            )}
                        </div>
                    )}
                </section>
            )}

            {/* Recipe modal — showStaples is REQUIRED; the hub passes false */}
            {selectedRecipe && <RecipeModal recipe={selectedRecipe} showStaples={false} onClose={handleCloseModal} />}
        </div>
    );
};

export default Household;