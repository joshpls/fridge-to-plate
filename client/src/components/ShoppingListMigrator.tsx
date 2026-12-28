import { useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { importLegacyShoppingList } from '../services/shoppingListService';

export const ShoppingListMigrator = () => {
    const { isAuthenticated, user } = useAuth();
    const ranFor = useRef<string | null>(null);

    useEffect(() => {
        if (!isAuthenticated || !user?.activeHouseholdId) return;
        if (ranFor.current === user.activeHouseholdId) return;
        ranFor.current = user.activeHouseholdId;
        importLegacyShoppingList();
    }, [isAuthenticated, user?.activeHouseholdId]);

    return null;
};
