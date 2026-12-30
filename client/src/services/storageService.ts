import type { TaxonomyData } from "../models/Recipe";

// Keys for our storage domains
const KEYS = {
    TAXONOMY: 'f2p_taxonomy_cache',
    PANTRY: 'f2p_pantry_cache',
    FILTERBAR: 'f2p_discovery_filters',
    DISCOVERY_STATE: 'f2p_discovery_state',
};

export const storageService = {
    /**
     * TRANSIENT CACHE (SessionStorage)
     * For API responses that stay the same during a single visit.
     */
    cache: {
        get: <T>(key: string): T | null => {
            const data = sessionStorage.getItem(key);
            try {
                return data ? JSON.parse(data) as T : null;
            } catch (e) {
                console.error(`Error parsing session key: ${key}`, e);
                return null;
            }
        },

        set: (key: string, value: any) => {
            sessionStorage.setItem(key, JSON.stringify(value));
        },

        // Taxonomy
        getTaxonomy: () => storageService.cache.get<TaxonomyData>(KEYS.TAXONOMY),
        setTaxonomy: (data: TaxonomyData) => storageService.cache.set(KEYS.TAXONOMY, data),
        clearTaxonomy: () => sessionStorage.removeItem(KEYS.TAXONOMY),

        // Pantry
        getPantry: () => storageService.cache.get<any[]>(KEYS.PANTRY),
        setPantry: (data: any[]) => {storageService.cache.set(KEYS.PANTRY, data); storageService.cache.clearDiscoveryState(), storageService.cache.clearAllRecipes()},
        clearPantry: () => {sessionStorage.removeItem(KEYS.PANTRY); storageService.cache.clearDiscoveryState(), storageService.cache.clearAllRecipes()},

        // Recipe
        getRecipe: (slug: string, userId?: string | null) =>
            storageService.cache.get<any>(`f2p_recipe_${slug}_${userId || 'guest'}`),
        setRecipe: (slug: string, data: any, userId?: string | null) =>
            storageService.cache.set(`f2p_recipe_${slug}_${userId || 'guest'}`, data),
        clearRecipe: (slug: string, userId?: string | null) => {sessionStorage.removeItem(`f2p_recipe_${slug}_${userId || 'guest'}`)},
        clearAllRecipes: () => {
            Object.keys(sessionStorage)
                .filter(key => key.startsWith('f2p_recipe_'))
                .forEach(key => sessionStorage.removeItem(key));
        },

        // Recipe Cook Mode & Interaction Persistence
        getCheckedIngredients: (slug: string) => {
            const arr = storageService.cache.get<string[]>(`f2p_checked_${slug}`);
            return arr ? new Set(arr) : new Set<string>();
        },
        setCheckedIngredients: (slug: string, set: Set<string>) => {
            storageService.cache.set(`f2p_checked_${slug}`, Array.from(set));
        },
        clearCheckedIngredients: (slug: string) => {
            sessionStorage.removeItem(`f2p_checked_${slug}`);
        },

        getCookModeState: (slug: string) => {
            return storageService.cache.get<{ isOpen: boolean; step: number }>(`f2p_cookmode_${slug}`) || { isOpen: false, step: 0 };
        },
        setCookModeState: (slug: string, state: { isOpen: boolean; step: number }) => {
            storageService.cache.set(`f2p_cookmode_${slug}`, state);
        },
        clearCookModeState: (slug: string) => {
            sessionStorage.removeItem(`f2p_cookmode_${slug}`);
        },

        getScrollPosition: (slug: string) => {
            return storageService.cache.get<number>(`f2p_scroll_${slug}`) || 0;
        },
        setScrollPosition: (slug: string, y: number) => {
            storageService.cache.set(`f2p_scroll_${slug}`, y);
        },

        // Discovery Scroll & Pagination Restoration
        getDiscoveryState: () => storageService.cache.get<{ recipes: any[]; page: number; hasMore: boolean; scrollY: number }>(KEYS.DISCOVERY_STATE),
        setDiscoveryState: (state: { recipes: any[]; page: number; hasMore: boolean; scrollY: number }) => storageService.cache.set(KEYS.DISCOVERY_STATE, state),
        clearDiscoveryState: () => sessionStorage.removeItem(KEYS.DISCOVERY_STATE),

        clearAll: () => sessionStorage.clear()
    }
};
