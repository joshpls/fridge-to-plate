export interface User {
    id: string;
    firstName: string;
    lastName: string;
    alias: string;
    email: string;
    preferences: any;
    role: 'USER' | 'TRUSTED' | 'ADMIN' | 'ROOT';
    activeHouseholdId?: string;
    activeHousehold?: {
        name: string;
    };
}

export interface AuthContextType {
    user: User | null;
    updateUserParams: (data: Partial<User>) => void;
    token: string | null;
    isAuthenticated: boolean;
    isAdmin: boolean;
    isTrusted: boolean;
    canAddIngredients: boolean;
    login: (token: string, userData: User) => void;
    logout: () => void;
    switchHousehold: (id: string) => Promise<boolean>;
    loading: boolean;
}
