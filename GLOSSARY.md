# Fridge-to-Plate

A meal-planning app where users cook from what's in their pantry, coordinate with the people they live with, and share recipes.

## Language

**Household**:
The group a user shares recipes, pantry staples, and invites with. Every user belongs to at least one Household — a personal one is auto-created at signup — and exactly one Household is marked active at a time. A Household holds at most 6 members; a user may belong to several at once, and joining one is additive (it never removes them from another).
_Avoid_: Family, Group, Circle

**Household Hub**:
The central place where a user manages a **Household**: its members, invites, recipes, and staple ingredients. All household-related actions live here rather than scattered across the app.
_Avoid_: Household settings, household page

**Household Switcher**:
The control in the **Household Hub** header that changes which of a user's households is active. The active Household determines which **Household Recipes** and staples the app shows.

**Household Recipes**:
Recipes available to the active **Household**: those belonging to it, plus those published to everyone. Distinct from the full recipe library.
_Avoid_: Shared recipes, family recipes