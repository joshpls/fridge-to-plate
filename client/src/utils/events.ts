export const refreshPantryCount = () => {
  // Use a small timeout to ensure DB transactions have finished
  setTimeout(() => {
    window.dispatchEvent(new Event('pantryUpdated'));
  }, 100);
};

export type HubTabName = 'members' | 'recipes' | 'staples';

export const HUB_TAB_EVENT = 'householdHubTabChanged';

// Module-level mirror of the /household hub's active tab. The hub dispatches
// HUB_TAB_EVENT on every tab change (including its initial mount), and
// FloatingAddButton reads this mirror synchronously so it already knows the
// active tab when it arrives on /household, before the hub reports again.
let currentHubTab: HubTabName | null = null;

export const notifyHubTabChange = (tab: HubTabName | null) => {
  currentHubTab = tab;
  window.dispatchEvent(new CustomEvent(HUB_TAB_EVENT, { detail: { tab } }));
};

export const getHubTab = (): HubTabName | null => currentHubTab;