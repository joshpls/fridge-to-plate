import { API_BASE } from '../utils/apiConfig';
import { fetchWithAuth } from '../utils/apiClient';

export interface ServerShoppingItem {
    id: string;
    ingredientId: string;
    name: string;
    quantity: string;
    unitId: string | null;
    unit: string;
    bought: boolean;
    addedById: string | null;
    addedByName: string | null;
}

export const notifyShoppingListUpdated = () => {
    window.dispatchEvent(new Event('shoppingListUpdated'));
};

const parseItems = async (res: Response): Promise<ServerShoppingItem[] | null> => {
    if (!res.ok) return null;
    const result = await res.json();
    return result.data || [];
};

export const shoppingListService = {
    getList: async (): Promise<ServerShoppingItem[]> => {
        const res = await fetchWithAuth(`${API_BASE}/shopping`);
        const items = await parseItems(res);
        return items || [];
    },

    addItems: async (items: { ingredientId: string; quantity?: string | number; unitId?: string | null; bought?: boolean }[]) => {
        const res = await fetchWithAuth(`${API_BASE}/shopping/bulk`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items })
        });
        if (!res.ok) throw new Error('Failed to add items');
        const result = await res.json();
        notifyShoppingListUpdated();
        return (result.data?.addedIds || []) as string[];
    },

    updateItem: async (ingredientId: string, data: { quantity?: string; unitId?: string | null; bought?: boolean }) => {
        const res = await fetchWithAuth(`${API_BASE}/shopping/${ingredientId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!res.ok) throw new Error('Failed to update item');
        notifyShoppingListUpdated();
        const result = await res.json();
        return result.data as ServerShoppingItem;
    },

    removeItem: async (ingredientId: string) => {
        const res = await fetchWithAuth(`${API_BASE}/shopping/${ingredientId}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('Failed to remove item');
        notifyShoppingListUpdated();
    },

    clear: async () => {
        const res = await fetchWithAuth(`${API_BASE}/shopping`, { method: 'DELETE' });
        if (!res.ok) throw new Error('Failed to clear list');
        notifyShoppingListUpdated();
    }
};

/**
 * One-time silent migration of the legacy localStorage shopping list
 * (`f2p_shopping_list`) into the active household. Safe to call repeatedly:
 * once the key is cleared it is a no-op.
 */
export const importLegacyShoppingList = async (): Promise<void> => {
    const raw = localStorage.getItem('f2p_shopping_list');
    if (!raw) return;

    let legacy: any[] = [];
    try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) legacy = parsed;
    } catch {
        legacy = [];
    }

    const items = legacy
        .filter((i) => i && typeof i.ingredientId === 'string' && i.ingredientId)
        .map((i) => ({
            ingredientId: i.ingredientId as string,
            quantity: i.quantity === undefined || i.quantity === null || `${i.quantity}`.trim() === '' ? '1' : `${i.quantity}`,
            unitId: i.unitId || null,
            bought: !!i.bought
        }));

    if (items.length === 0) {
        localStorage.removeItem('f2p_shopping_list');
        return;
    }

    try {
        await shoppingListService.addItems(items);
        // Only remove the legacy key after the server accepted the import.
        localStorage.removeItem('f2p_shopping_list');
    } catch (err) {
        // Keep the legacy key so a later authenticated load can retry.
        console.error('Legacy shopping list import failed', err);
    }
};
