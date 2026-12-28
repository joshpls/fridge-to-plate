import express from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import {
  getShoppingList,
  addShoppingItems,
  updateShoppingItem,
  removeShoppingItem,
  clearShoppingList
} from '../controllers/shoppingListController.js';

const router = express.Router();

router.use(requireAuth);

router.get('/', getShoppingList);
router.post('/bulk', addShoppingItems);
router.patch('/:ingredientId', updateShoppingItem);
router.delete('/:ingredientId', removeShoppingItem);
router.delete('/', clearShoppingList);

export default router;
