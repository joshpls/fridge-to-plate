// src/utils/shoppingUtils.tsx
import { toast } from 'react-hot-toast';
import { shoppingListService } from '../services/shoppingListService';

export const addIngredientsToShoppingList = async (
    items: { ingredientId: string; quantity: string; name?: string; unit?: string; unitId: string | null }[]
) => {
    if (items.length === 0) return { success: false, count: 0 };

    try {
        const payload = items.map((item) => ({
            ingredientId: item.ingredientId,
            quantity: item.quantity,
            unitId: item.unitId || null
        }));
        const addedIds = await shoppingListService.addItems(payload);

        if (addedIds.length === 0) {
            toast.success('Already on your household list');
            return { success: true, count: 0 };
        }

        toast.success((t) => (
            <div className="flex items-center gap-3 text-sm font-medium">
                <span>Added {addedIds.length} item{addedIds.length > 1 ? 's' : ''}</span>
                <button
                    onClick={async () => {
                        try {
                            await Promise.all(addedIds.map((id) => shoppingListService.removeItem(id)));
                            toast.dismiss(t.id);
                            toast.error('Add undone', { duration: 2000 });
                        } catch {
                            toast.error('Could not undo');
                        }
                    }}
                    className="bg-white dark:bg-gray-900/20 hover:bg-white hover:dark:bg-gray-900/30 px-2 py-1 rounded text-[10px] font-bold uppercase"
                >
                    Undo
                </button>
            </div>
        ), {
            duration: 4000,
            style: { borderRadius: '8px', background: '#1f2937', color: '#fff', padding: '8px 12px' }
        });

        return { success: true, count: addedIds.length };
    } catch (err) {
        toast.error('Could not update list.');
        return { success: false, count: 0 };
    }
};
