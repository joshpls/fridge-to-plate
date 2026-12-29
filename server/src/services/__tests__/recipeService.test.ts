import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as recipeService from '../recipeService.js';
import { prisma } from '../../config/db.js';
import { mapRecipeToDto, generateUniqueSlug } from '../../utils/helperFunctions.js';

// --- MOCK DEFINITIONS --- //

vi.mock('../../config/db.js', () => ({
  prisma: {
    // Mock the transaction to immediately execute the callback with the prisma mock
    $transaction: vi.fn(async (cb) => cb(prisma)),
    category: { findUnique: vi.fn() },
    recipe: { 
      create: vi.fn(), 
      update: vi.fn(), 
      delete: vi.fn(), 
      findUnique: vi.fn(), 
      findMany: vi.fn() 
    },
    recipeIngredient: { deleteMany: vi.fn() },
    pantryItem: { findMany: vi.fn() },
    householdStaple: { findMany: vi.fn() },
    favorite: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
    householdActivity: { create: vi.fn() }
  }
}));

vi.mock('../../utils/helperFunctions.js', () => ({
  mapRecipeToDto: vi.fn((recipe) => ({ ...recipe, mapped: true })),
  generateUniqueSlug: vi.fn((name) => `${name}-slug`)
}));

describe('Recipe Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    
    // Set up default household context responses
    vi.mocked(prisma.pantryItem.findMany).mockResolvedValue([]);
    vi.mocked(prisma.householdStaple.findMany).mockResolvedValue([]);
  });

  describe('createRecipe', () => {
    const mockData = {
      name: 'Test Recipe',
      categoryId: 'cat-1',
      ingredients: [{ amount: '2', ingredientId: 'ing-1', unitId: 'unit-1' }]
    };

    it('should throw an error if the category does not exist', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValue(null);

      await expect(recipeService.createRecipe('user-1', 'house-1', mockData))
        .rejects
        .toThrow('Category not found.'); //
    });

    it('should create a recipe successfully', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValue({ id: 'cat-1' } as any);
      vi.mocked(prisma.recipe.create).mockResolvedValue({ id: 'recipe-1', name: 'Test Recipe' } as any);

      const result = await recipeService.createRecipe('user-1', 'house-1', mockData);

      expect(generateUniqueSlug).toHaveBeenCalledWith('Test Recipe'); //
      expect(prisma.recipe.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Test Recipe',
            slug: 'Test Recipe-slug',
            author: { connect: { id: 'user-1' } }, //
            household: { connect: { id: 'house-1' } } //[cite: 4]
          })
        })
      );
      expect(result).toEqual({ id: 'recipe-1', name: 'Test Recipe' });
    });
  });

  describe('updateRecipe', () => {
    const updateData = {
      name: 'Updated Recipe',
      categoryId: 'cat-1',
      ingredients: []
    };

    it('should throw an error if recipe is not found or unauthorized', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'other-user' } as any);

      await expect(recipeService.updateRecipe('recipe-1', 'user-1', updateData, 'USER'))
        .rejects
        .toThrow('Unauthorized or Recipe not found.'); //[cite: 4]
    });

    it('should update the recipe if authorized (as author, ADMIN, or ROOT)', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'other-user', visibility: 'PUBLIC' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1' } as any);

      // Testing ADMIN and ROOT overrides
      await recipeService.updateRecipe('recipe-1', 'user-1', updateData, 'ADMIN');
      await recipeService.updateRecipe('recipe-1', 'user-1', updateData, 'ROOT');

      // It should delete existing ingredients before updating
      expect(prisma.recipeIngredient.deleteMany).toHaveBeenCalledWith({ where: { recipeId: 'recipe-1' } });
      expect(prisma.recipe.update).toHaveBeenCalled();
    });

    it('should connect the active household when updating visibility to HOUSEHOLD', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'PRIVATE' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1' } as any);

      await recipeService.updateRecipe('recipe-1', 'user-1', { ...updateData, visibility: 'HOUSEHOLD' }, 'USER', 'house-9');

      const updateCall = vi.mocked(prisma.recipe.update).mock.calls[0][0] as any;
      expect(updateCall.data.household).toEqual({ connect: { id: 'house-9' } });
      expect(updateCall.data.visibility).toBe('HOUSEHOLD');
    });

    it('should not connect a household when updating visibility to PRIVATE', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'HOUSEHOLD' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1' } as any);

      await recipeService.updateRecipe('recipe-1', 'user-1', { ...updateData, visibility: 'PRIVATE' }, 'USER', 'house-9');

      const updateCall = vi.mocked(prisma.recipe.update).mock.calls[0][0] as any;
      expect(updateCall.data).not.toHaveProperty('household');
      expect(updateCall.data.visibility).toBe('PRIVATE');
    });
  });

  describe('updateRecipeVisibility', () => {
    it('should reject visibility values other than PRIVATE or HOUSEHOLD without hitting prisma', async () => {
      await expect(recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'PUBLIC', 'house-1'))
        .rejects
        .toThrow('Visibility can only be set to PRIVATE or HOUSEHOLD here.');

      await expect(recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'BOGUS', 'house-1'))
        .rejects
        .toThrow('Visibility can only be set to PRIVATE or HOUSEHOLD here.');

      expect(prisma.recipe.findUnique).not.toHaveBeenCalled();
      expect(prisma.recipe.update).not.toHaveBeenCalled();
    });

    it('should throw when the recipe is missing or the user is not the author and not an admin', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue(null as any);
      await expect(recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'HOUSEHOLD', 'house-1'))
        .rejects
        .toThrow('Unauthorized or Recipe not found.');

      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'other-user' } as any);
      await expect(recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'PRIVATE', 'house-1'))
        .rejects
        .toThrow('Unauthorized or Recipe not found.');
    });

    it('should allow the author, ADMIN, and ROOT to update visibility', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1' } as any);

      await expect(recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'PRIVATE', 'house-1'))
        .resolves
        .toEqual({ id: 'recipe-1' });

      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'other-user' } as any);
      await expect(recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'ADMIN', 'PRIVATE', 'house-1'))
        .resolves
        .toEqual({ id: 'recipe-1' });
      await expect(recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'ROOT', 'PRIVATE', 'house-1'))
        .resolves
        .toEqual({ id: 'recipe-1' });
    });

    it('should set householdId when sharing to HOUSEHOLD', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'PRIVATE' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', visibility: 'HOUSEHOLD', householdId: 'house-2' } as any);

      const result = await recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'HOUSEHOLD', 'house-2');

      expect(prisma.recipe.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'recipe-1' },
          data: { visibility: 'HOUSEHOLD', householdId: 'house-2' }
        })
      );
      expect(result).toEqual({ id: 'recipe-1', visibility: 'HOUSEHOLD', householdId: 'house-2' });
    });

    it('should update only visibility when making PRIVATE (no householdId key)', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'HOUSEHOLD', householdId: 'house-2' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', visibility: 'PRIVATE', householdId: 'house-2' } as any);

      await recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'PRIVATE', 'house-2');

      const updateCall = vi.mocked(prisma.recipe.update).mock.calls[0][0] as any;
      expect(updateCall.data).toEqual({ visibility: 'PRIVATE' });
      expect(updateCall.data).not.toHaveProperty('householdId');
    });
  });

  describe('deleteRecipe', () => {
    it('should throw an error if user is not author and not admin or root', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'other-user' } as any);

      await expect(recipeService.deleteRecipe('recipe-1', 'user-1', 'USER'))
        .rejects
        .toThrow('Unauthorized');
    });

    it('should delete the recipe if user is the author, ADMIN, or ROOT', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1' } as any);
      
      await recipeService.deleteRecipe('recipe-1', 'user-1', 'USER');
      expect(prisma.recipe.delete).toHaveBeenCalledWith({ where: { id: 'recipe-1' } });

      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'other-user' } as any);
      await recipeService.deleteRecipe('recipe-1', 'user-1', 'ROOT');
      expect(prisma.recipe.delete).toHaveBeenCalledWith({ where: { id: 'recipe-1' } });
    });
  });

  describe('getRecipeBySlug', () => {
    it('should return null if recipe is PRIVATE and user is not author', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({
        visibility: 'PRIVATE',
        authorId: 'other-user'
      } as any);

      const result = await recipeService.getRecipeBySlug('some-slug', 'user-1');

      expect(result).toBeNull(); //[cite: 4]
    });

    it('should return mapped DTO if recipe is found and public', async () => {
      const mockRecipe = { id: 'recipe-1', visibility: 'PUBLIC' };
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue(mockRecipe as any);

      const result = await recipeService.getRecipeBySlug('some-slug', 'user-1');

      expect(mapRecipeToDto).toHaveBeenCalled(); //[cite: 4]
      expect(result).toEqual({ ...mockRecipe, mapped: true });
    });
  });

  describe('toggleRecipeFavorite', () => {
    it('should throw an error if recipe is not found', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue(null);

      await expect(recipeService.toggleRecipeFavorite('user-1', 'bad-slug'))
        .rejects
        .toThrow('Recipe not found'); //[cite: 4]
    });

    it('should delete favorite if it already exists', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ id: 'recipe-1' } as any);
      vi.mocked(prisma.favorite.findUnique).mockResolvedValue({ userId: 'user-1' } as any);

      const result = await recipeService.toggleRecipeFavorite('user-1', 'some-slug');

      expect(prisma.favorite.delete).toHaveBeenCalledWith({
        where: { userId_recipeId: { userId: 'user-1', recipeId: 'recipe-1' } } //[cite: 4]
      });
      expect(result).toEqual({ favorited: false }); //[cite: 4]
    });

    it('should create favorite if it does not exist', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ id: 'recipe-1' } as any);
      vi.mocked(prisma.favorite.findUnique).mockResolvedValue(null);

      const result = await recipeService.toggleRecipeFavorite('user-1', 'some-slug');

      expect(prisma.favorite.create).toHaveBeenCalledWith({
        data: { userId: 'user-1', recipeId: 'recipe-1' } //[cite: 4]
      });
      expect(result).toEqual({ favorited: true }); //[cite: 4]
    });
  });

  describe('getMatches', () => {
    it('should fetch recipes using household context and map them to DTO', async () => {
      vi.mocked(prisma.recipe.findMany).mockResolvedValue([{ id: 'recipe-1', name: 'Zebra Cake' }] as any);
      
      const result = await recipeService.getMatches('user-1', 'house-1', { limit: 12, page: 1 } as any);

      expect(prisma.pantryItem.findMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1' },
        include: { ingredient: { select: { subGroupId: true } } } //[cite: 4]
      });
      
      expect(prisma.householdStaple.findMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1' } //[cite: 4]
      });

      expect(mapRecipeToDto).toHaveBeenCalled(); //[cite: 4]
      expect(result.totalCount).toBe(1); //[cite: 4]
      expect(result.recipes[0]).toHaveProperty('mapped', true);
    });
  });

  describe('cookbook recipes', () => {
    it('getFavoriteRecipes fetches with the trimmed cookbook include, newest first', async () => {
      vi.mocked(prisma.recipe.findMany).mockResolvedValue([{ id: 'recipe-1' }] as any);
      vi.mocked(prisma.pantryItem.findMany).mockResolvedValue([
        { ingredientId: 'ing-1', ingredient: { subGroupId: 'sg-1' } }
      ] as any);
      vi.mocked(prisma.householdStaple.findMany).mockResolvedValue([
        { ingredientId: 'ing-2' }
      ] as any);

      const result = await recipeService.getFavoriteRecipes('user-1', 'house-1');

      expect(prisma.recipe.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { favorites: { some: { userId: 'user-1' } } },
          orderBy: { createdAt: 'desc' },
          include: expect.objectContaining({
            comments: { select: { rating: true } },
            favorites: { where: { userId: 'user-1' }, select: { userId: true } }
          })
        })
      );

      const findManyCall = vi.mocked(prisma.recipe.findMany).mock.calls[0][0] as any;
      expect(findManyCall.include).not.toHaveProperty('images');
      expect(findManyCall.include.ingredients.include.ingredient.select).toEqual({
        name: true,
        subGroupId: true,
        isDefaultStaple: true
      });

      expect(prisma.pantryItem.findMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1' },
        include: { ingredient: { select: { subGroupId: true } } }
      });
      expect(prisma.householdStaple.findMany).toHaveBeenCalledWith({
        where: { householdId: 'house-1' }
      });

      expect(mapRecipeToDto).toHaveBeenCalledWith(
        { id: 'recipe-1' },
        new Set(['ing-1']),
        new Set(['sg-1']),
        new Set(['ing-2'])
      );
      expect(result).toEqual([{ id: 'recipe-1', mapped: true }]);
    });

    it('getAuthoredRecipes fetches with the same trimmed include filtered by author', async () => {
      vi.mocked(prisma.recipe.findMany).mockResolvedValue([]);

      await recipeService.getAuthoredRecipes('user-1', 'house-1');

      expect(prisma.recipe.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { authorId: 'user-1' },
          orderBy: { createdAt: 'desc' },
          include: expect.objectContaining({
            comments: { select: { rating: true } },
            favorites: { where: { userId: 'user-1' }, select: { userId: true } }
          })
        })
      );

      const findManyCall = vi.mocked(prisma.recipe.findMany).mock.calls[0][0] as any;
      expect(findManyCall.include).not.toHaveProperty('images');
      expect(findManyCall.include.ingredients.include.ingredient.select).toEqual({
        name: true,
        subGroupId: true,
        isDefaultStaple: true
      });
    });
  });

  describe('activity logging', () => {
    it('createRecipe logs RECIPE_SHARED only when visibility is HOUSEHOLD', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValue({ id: 'cat-1' } as any);
      vi.mocked(prisma.recipe.create).mockResolvedValue({ id: 'recipe-1', name: 'Test Recipe', slug: 'test-recipe-slug' } as any);

      await recipeService.createRecipe('user-1', 'house-1', { name: 'Test Recipe', categoryId: 'cat-1', ingredients: [], visibility: 'HOUSEHOLD' });

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'RECIPE_SHARED',
          metadata: { recipeId: 'recipe-1', recipeName: 'Test Recipe', slug: 'test-recipe-slug' }
        })
      });
    });

    it('createRecipe does not log when visibility is not HOUSEHOLD', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValue({ id: 'cat-1' } as any);
      vi.mocked(prisma.recipe.create).mockResolvedValue({ id: 'recipe-1', name: 'Test Recipe' } as any);

      await recipeService.createRecipe('user-1', 'house-1', { name: 'Test Recipe', categoryId: 'cat-1', ingredients: [] });

      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });

    it('updateRecipe logs RECIPE_SHARED when a recipe transitions into HOUSEHOLD', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'PRIVATE' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', name: 'Updated Recipe', slug: 'updated-slug' } as any);

      await recipeService.updateRecipe('recipe-1', 'user-1', { name: 'Updated Recipe', categoryId: 'cat-1', ingredients: [], visibility: 'HOUSEHOLD' }, 'USER', 'house-9');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-9',
          actorId: 'user-1',
          type: 'RECIPE_SHARED',
          metadata: { recipeId: 'recipe-1', recipeName: 'Updated Recipe', slug: 'updated-slug' }
        })
      });
    });

    it('updateRecipe logs RECIPE_PRIVATE when a recipe transitions out of HOUSEHOLD', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'HOUSEHOLD' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', name: 'Updated Recipe', slug: 'updated-slug' } as any);

      await recipeService.updateRecipe('recipe-1', 'user-1', { name: 'Updated Recipe', categoryId: 'cat-1', ingredients: [], visibility: 'PRIVATE' }, 'USER', 'house-9');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-9',
          actorId: 'user-1',
          type: 'RECIPE_PRIVATE',
          metadata: { recipeId: 'recipe-1', recipeName: 'Updated Recipe', slug: 'updated-slug' }
        })
      });
    });

    it('updateRecipe does not log without a visibility transition or household context', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'HOUSEHOLD' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', name: 'Updated Recipe' } as any);

      // Same visibility as before: no transition, no log
      await recipeService.updateRecipe('recipe-1', 'user-1', { name: 'Updated Recipe', categoryId: 'cat-1', ingredients: [], visibility: 'HOUSEHOLD' }, 'USER', 'house-9');
      expect(prisma.householdActivity.create).not.toHaveBeenCalled();

      // Transition, but no active household context
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'PRIVATE' } as any);
      await recipeService.updateRecipe('recipe-1', 'user-1', { name: 'Updated Recipe', categoryId: 'cat-1', ingredients: [], visibility: 'HOUSEHOLD' }, 'USER', undefined);
      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });

    it('updateRecipeVisibility logs RECIPE_SHARED only when visibility changed', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'PRIVATE', householdId: null } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', name: 'N', slug: 's', visibility: 'HOUSEHOLD', householdId: 'house-2' } as any);

      await recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'HOUSEHOLD', 'house-2');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-2',
          actorId: 'user-1',
          type: 'RECIPE_SHARED',
          metadata: { recipeId: 'recipe-1', recipeName: 'N', slug: 's' }
        })
      });
    });

    it('updateRecipeVisibility logs RECIPE_PRIVATE with the recipe household when moving to PRIVATE', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'HOUSEHOLD', householdId: 'house-2' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', name: 'N', slug: 's', visibility: 'PRIVATE', householdId: 'house-2' } as any);

      await recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'PRIVATE', 'house-2');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-2',
          actorId: 'user-1',
          type: 'RECIPE_PRIVATE',
          metadata: { recipeId: 'recipe-1', recipeName: 'N', slug: 's' }
        })
      });
    });

    it('updateRecipeVisibility does not log when visibility is unchanged', async () => {
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ authorId: 'user-1', visibility: 'HOUSEHOLD', householdId: 'house-2' } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'recipe-1', name: 'N', slug: 's', visibility: 'HOUSEHOLD', householdId: 'house-2' } as any);

      await recipeService.updateRecipeVisibility('recipe-1', 'user-1', 'USER', 'HOUSEHOLD', 'house-2');

      expect(prisma.recipe.update).toHaveBeenCalled();
      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });
  });
});
