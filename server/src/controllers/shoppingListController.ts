import type { Response } from 'express';
import * as shoppingListService from '../services/shoppingListService.js';
import { sendSuccess, sendError } from '../utils/responseHandler.js';
import type { AuthRequest } from '../middleware/authMiddleware.js';

export const getShoppingList = async (req: AuthRequest, res: Response) => {
  try {
    const items = await shoppingListService.getShoppingList(req.user!.activeHouseholdId);
    return sendSuccess(res, items, 'Shopping list retrieved successfully');
  } catch (error) {
    return sendError(res, 'Failed to retrieve shopping list', 500, error);
  }
};

export const addShoppingItems = async (req: AuthRequest, res: Response) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items)) {
      return sendError(res, 'items must be an array', 400);
    }
    const result = await shoppingListService.addShoppingItems(
      req.user!.activeHouseholdId,
      req.user!.id,
      items
    );
    return sendSuccess(res, result, 'Items added to shopping list');
  } catch (error) {
    return sendError(res, 'Failed to add items to shopping list', 500, error);
  }
};

export const updateShoppingItem = async (req: AuthRequest, res: Response) => {
  try {
    const ingredientId = req.params.ingredientId as string;
    if (!ingredientId) return sendError(res, 'Ingredient ID is required', 400);

    const { quantity, unitId, bought } = req.body || {};
    const updated = await shoppingListService.updateShoppingItem(
      req.user!.activeHouseholdId,
      ingredientId,
      { quantity, unitId, bought }
    );
    return sendSuccess(res, updated, 'Shopping list item updated');
  } catch (error: any) {
    if (error?.message === 'Shopping list item not found') {
      return sendError(res, error.message, 404);
    }
    return sendError(res, 'Failed to update shopping list item', 500, error);
  }
};

export const removeShoppingItem = async (req: AuthRequest, res: Response) => {
  try {
    const ingredientId = req.params.ingredientId as string;
    await shoppingListService.removeShoppingItem(req.user!.activeHouseholdId, ingredientId);
    return sendSuccess(res, null, 'Item removed from shopping list');
  } catch (error) {
    return sendError(res, 'Failed to remove shopping list item', 500, error);
  }
};

export const clearShoppingList = async (req: AuthRequest, res: Response) => {
  try {
    await shoppingListService.clearShoppingList(req.user!.activeHouseholdId);
    return sendSuccess(res, null, 'Shopping list cleared');
  } catch (error) {
    return sendError(res, 'Failed to clear shopping list', 500, error);
  }
};
