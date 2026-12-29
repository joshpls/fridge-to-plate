// src/views/Favorites.tsx
import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { RecipeModal } from '../components/recipes/RecipeModal';
import { useAuth } from '../context/AuthContext';
import { Search, Edit3, Trash2, Heart, ChefHat, X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { API_BASE } from '../utils/apiConfig';
import { fetchWithAuth } from '../utils/apiClient';
import { useConfirm } from '../context/ConfirmContext';
import RecipeCard from '../components/recipes/RecipeCard';

const Favorites = () => {
    const { user, token, isAuthenticated } = useAuth();
    const { confirm } = useConfirm();
    const userId = user?.id;

    // View State
    const [activeTab, setActiveTab] = useState<'favorites' | 'authored'>('favorites');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedRecipe, setSelectedRecipe] = useState<any>(null);
    const [favoritesLoading, setFavoritesLoading] = useState(true);
    const [authoredLoading, setAuthoredLoading] = useState(true);

    // Data State
    const [favorites, setFavorites] = useState<any[]>([]);
    const [authored, setAuthored] = useState<any[]>([]);

    useEffect(() => {
        if (!isAuthenticated || !token) {
            setFavoritesLoading(false);
            setAuthoredLoading(false);
            return;
        }

        const controller = new AbortController();

        const loadFavorites = async () => {
            setFavoritesLoading(true);
            try {
                const res = await fetchWithAuth(`${API_BASE}/recipes/favorites`, { signal: controller.signal });
                if (!res.ok) throw new Error('Failed to load saved recipes');
                const result = await res.json();
                if (!controller.signal.aborted) setFavorites(result.data || []);
            } catch (err: any) {
                if (!controller.signal.aborted && err?.name !== 'AbortError') {
                    console.error('Error fetching saved recipes:', err);
                    toast.error('Failed to load saved recipes');
                }
            } finally {
                if (!controller.signal.aborted) setFavoritesLoading(false);
            }
        };

        const loadAuthored = async () => {
            setAuthoredLoading(true);
            try {
                const res = await fetchWithAuth(`${API_BASE}/recipes/authored`, { signal: controller.signal });
                if (!res.ok) throw new Error('Failed to load authored recipes');
                const result = await res.json();
                if (!controller.signal.aborted) setAuthored(result.data || []);
            } catch (err: any) {
                if (!controller.signal.aborted && err?.name !== 'AbortError') {
                    console.error('Error fetching authored recipes:', err);
                    toast.error('Failed to load my recipes');
                }
            } finally {
                if (!controller.signal.aborted) setAuthoredLoading(false);
            }
        };

        loadFavorites();
        loadAuthored();
        return () => controller.abort();
    }, [userId, token, isAuthenticated]);

    const activeLoading = activeTab === 'favorites' ? favoritesLoading : authoredLoading;
    const activeSource = activeTab === 'favorites' ? favorites : authored;

    // Instant Client-Side Search
    const trimmedQuery = searchQuery.trim().toLowerCase();

    const displayedRecipes = useMemo(() => {
        const sourceData = activeTab === 'favorites' ? favorites : authored;
        if (!trimmedQuery) return sourceData;

        return sourceData.filter((r: any) => {
            const name = r.name?.toLowerCase() ?? '';
            const category = r.category?.name?.toLowerCase() ?? '';
            const tagMatch = (r.tags ?? []).some((t: any) =>
                (t.name?.toLowerCase() ?? '').includes(trimmedQuery) ||
                (t.code?.toLowerCase() ?? '').includes(trimmedQuery)
            );
            return name.includes(trimmedQuery) || category.includes(trimmedQuery) || tagMatch;
        });
    }, [activeTab, favorites, authored, trimmedQuery]);

    const handleDelete = async (e: React.MouseEvent, recipeId: string, recipeName: string) => {
        e.stopPropagation();
        const isConfirmed = await confirm({
            title: "Delete this recipe?",
            message: `Are you sure you want to permanently delete "${recipeName}"?`,
            confirmText: "Yes",
            variant: "warning"
        });

        if (!isConfirmed) return;

        try {
            const res = await fetch(`${API_BASE}/recipes/${recipeId}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            
            if (res.ok) {
                toast.success("Recipe deleted");
                // Remove from local state instantly
                setAuthored(prev => prev.filter(r => r.id !== recipeId));
                // If it was also favorited, remove it there too
                setFavorites(prev => prev.filter(r => r.id !== recipeId)); 
            } else {
                toast.error("Failed to delete recipe");
            }
        } catch (error) {
            toast.error("Network error");
        }
    };

    return (
        <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6 pb-32 animate-in fade-in">
            <header className="border-b border-gray-100 dark:border-gray-800/50 pb-4">
                <h1 className="text-3xl sm:text-4xl font-black text-gray-900 dark:text-white tracking-tight">
                    My Cookbook
                </h1>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mt-1">
                    Recipes you've saved and created.
                </p>
            </header>

            <div className="flex gap-2 p-1 bg-gray-100 dark:bg-gray-800/50 rounded-xl">
                <button
                    onClick={() => setActiveTab('favorites')}
                    className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-2 ${
                        activeTab === 'favorites'
                            ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                            : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                    }`}
                >
                    <Heart size={16} className={activeTab === 'favorites' ? 'text-orange-500 fill-orange-500' : ''} />
                    Saved {!favoritesLoading && `(${favorites.length})`}
                </button>
                <button
                    onClick={() => setActiveTab('authored')}
                    className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-2 ${
                        activeTab === 'authored'
                            ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                            : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                    }`}
                >
                    <ChefHat size={16} className={activeTab === 'authored' ? 'text-orange-500' : ''} />
                    My Recipes {!authoredLoading && `(${authored.length})`}
                </button>
            </div>

            <section className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Escape') setSearchQuery(''); }}
                            placeholder={`Search ${activeTab === 'favorites' ? 'saved recipes' : 'my recipes'}...`}
                            aria-label="Search cookbook"
                            className="w-full pl-9 pr-10 py-2.5 text-sm border border-gray-200 dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:border-orange-500 text-gray-900 dark:text-white"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label="Clear search"
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors"
                            >
                                <X size={16} />
                            </button>
                        )}
                    </div>
                </div>
                {searchQuery.trim() && !activeLoading && (
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                        Showing {displayedRecipes.length} of {activeSource.length}
                    </p>
                )}

                {activeLoading ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 animate-pulse">
                        {[...Array(8)].map((_, i) => (
                            <div key={i} className="h-96 bg-gray-100 dark:bg-gray-800 rounded-3xl" />
                        ))}
                    </div>
                ) : displayedRecipes.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                        {displayedRecipes.map((recipe: any) => (
                            <div key={recipe.id} className="relative group cursor-pointer h-full">

                                {/* The standard Recipe Card */}
                                <div onClick={() => setSelectedRecipe(recipe)} className="h-full">
                                    <RecipeCard
                                        recipe={recipe}
                                        initialFavorite={favorites.some(f => f.id === recipe.id)}
                                    />
                                </div>

                                {/* Hover Actions (Only shown on Authored Tab) */}
                                {activeTab === 'authored' && (
                                    <div className="absolute top-4 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-all duration-300 flex gap-2 z-10 translate-y-2 group-hover:translate-y-0">
                                        <Link
                                            to={`/edit-recipe/${recipe.slug}`}
                                            onClick={(e) => e.stopPropagation()}
                                            className="bg-white dark:bg-gray-900/95 backdrop-blur text-gray-700 dark:text-gray-300 p-2.5 rounded-xl shadow-xl border border-gray-100 dark:border-gray-800/50 hover:text-blue-600 hover:scale-110 transition-all"
                                            title="Edit Recipe"
                                        >
                                            <Edit3 size={18} />
                                        </Link>
                                        <button
                                            onClick={(e) => handleDelete(e, recipe.id, recipe.name)}
                                            className="bg-white dark:bg-gray-900/95 backdrop-blur text-gray-700 dark:text-gray-300 p-2.5 rounded-xl shadow-xl border border-gray-100 dark:border-gray-800/50 hover:text-red-600 hover:scale-110 transition-all"
                                            title="Delete Recipe"
                                        >
                                            <Trash2 size={18} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                ) : (
                    /* Empty States */
                    <div className="text-center py-20 bg-gray-50 dark:bg-gray-800 rounded-3xl border-2 border-dashed border-gray-200 dark:border-gray-800">
                        <span className="text-4xl mb-4 block">
                            {searchQuery.trim() ? '🔍' : activeTab === 'favorites' ? '❤️' : '🍳'}
                        </span>
                        <h3 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-2">
                            {searchQuery.trim()
                                ? 'No matching recipes'
                                : activeTab === 'favorites'
                                    ? 'No saved recipes yet'
                                    : 'No recipes created yet'}
                        </h3>
                        <p className="text-gray-500 dark:text-gray-400 font-medium max-w-md mx-auto">
                            {searchQuery.trim()
                                ? `Nothing in this tab matches "${searchQuery.trim()}".`
                                : activeTab === 'favorites'
                                    ? 'Save recipes you want to cook again and they will show up here.'
                                    : 'Share your favourite dish with the household by creating a recipe.'}
                        </p>
                        {searchQuery.trim() ? (
                            <button
                                onClick={() => setSearchQuery('')}
                                className="mt-6 px-5 py-2.5 bg-gray-900 dark:bg-orange-500 text-white rounded-xl font-bold text-sm hover:opacity-90 transition"
                            >
                                Clear search
                            </button>
                        ) : activeTab === 'favorites' ? (
                            <Link
                                to="/discovery"
                                className="inline-flex mt-6 px-5 py-2.5 bg-gray-900 dark:bg-orange-500 text-white rounded-xl font-bold text-sm hover:opacity-90 transition"
                            >
                                Discover Recipes
                            </Link>
                        ) : (
                            <Link
                                to="/recipe/add"
                                className="inline-flex mt-6 px-5 py-2.5 bg-gray-900 dark:bg-orange-500 text-white rounded-xl font-bold text-sm hover:opacity-90 transition"
                            >
                                Create a Recipe
                            </Link>
                        )}
                    </div>
                )}
            </section>

            {selectedRecipe && (
                <RecipeModal
                    recipe={selectedRecipe}
                    showStaples={false}
                    onClose={() => setSelectedRecipe(null)}
                />
            )}
        </div>
    );
};

export default Favorites;