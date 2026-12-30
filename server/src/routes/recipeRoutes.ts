import express from 'express';
import { requireAuth, requireAdmin, requireTrusted } from '../middleware/authMiddleware.js';
import { handleReviewUpload } from '../middleware/handleUpload.js';
import { getMatches, getFavorites, handleToggleFavorite, createRecipe, updateRecipe, updateRecipeVisibility, getRecipeDetail, getCategories, getTags, getTaxonomy, deleteRecipe, createComment, getAuthoredRecipes, deleteUserComment, createIngredient} from '../controllers/recipeController.js';

const router = express.Router();

// STATIC PUBLIC ROUTES (No middleware needed)
router.get('/taxonomy', getTaxonomy);
router.get('/categories', getCategories);
router.get('/tags', getTags);
router.get('/matches', getMatches);

// PROTECTED ROUTES (Requires Login)
router.get('/favorites', requireAuth, getFavorites);
router.get('/authored', requireAuth, getAuthoredRecipes);

// PARAMETERIZED ROUTES
router.get('/:slug', getRecipeDetail);

// ACTION ROUTES
router.post('/', requireAuth, createRecipe);
router.post('/ingredients', requireAuth, requireTrusted, createIngredient);
router.post('/:slug/favorite', requireAuth, handleToggleFavorite);
router.post('/:id/comments', requireAuth, handleReviewUpload, createComment);
router.delete('/comments/:commentId', requireAuth, deleteUserComment);
router.put('/:id', requireAuth, updateRecipe);
router.patch('/:id/visibility', requireAuth, updateRecipeVisibility);
router.delete('/:id', requireAuth, deleteRecipe);

export default router;
