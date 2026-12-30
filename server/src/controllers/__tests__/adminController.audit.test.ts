// src/controllers/__tests__/adminController.audit.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

// Import the controller to test
import * as adminController from '../adminController.js';

// Import modules to mock
import { prisma } from '../../config/db.js';
import { recordAdminAction } from '../../services/adminAuditService.js';
import { deleteLocalFile } from '../../services/imageService.js';

// --- MOCK DEFINITIONS ---

// Mock Prisma deeply (every delegate/method the audited admin handlers call)
vi.mock('../../config/db.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    category: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    subcategory: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    ingredientCategory: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    ingredient: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    substitutionGroup: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    recipe: { update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    tag: { create: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    unit: { create: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    modifier: { create: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    comment: { delete: vi.fn(), findUnique: vi.fn() }
  }
}));

// Audit recording is best-effort; mock it so hooks are observable without side effects.
vi.mock('../../services/adminAuditService.js', () => ({
  recordAdminAction: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('../../services/imageService.js', () => ({
  deleteLocalFile: vi.fn()
}));

// responseHandler stays REAL (pure) so sendSuccess/sendError run against the mock response.

// --- HELPER FUNCTIONS ---

const adminUser = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' };
// audit() only forwards { id, email } from req.user
const expectedActor = { id: 'admin-1', email: 'admin@example.com' };

const mockRequest = (overrides = {}) => {
  return {
    query: {},
    params: {},
    body: {},
    headers: {},
    user: adminUser, // Used for AuthRequest
    ...overrides,
  } as unknown as Request;
};

const mockResponse = () => {
  const res = {} as Response;
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
};

// --- TESTS ---

describe('Admin Controller Audit Hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(recordAdminAction).mockResolvedValue(undefined);
    vi.mocked(deleteLocalFile).mockResolvedValue(undefined as any);
  });

  describe('user mutations', () => {
    it('toggleUserRole logs USER_ROLE_CHANGED with from/to details', async () => {
      const req = mockRequest({ params: { id: 'user-2' }, body: { role: 'ADMIN' } });
      const res = mockResponse();

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-2',
        email: 'user2@example.com',
        role: 'USER',
        password: 'hashed'
      } as any);
      vi.mocked(prisma.user.update).mockResolvedValue({
        id: 'user-2',
        email: 'user2@example.com',
        role: 'ADMIN',
        password: 'hashed'
      } as any);

      await adminController.toggleUserRole(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'USER_ROLE_CHANGED',
        'user',
        'user-2',
        'user2@example.com',
        { from: 'USER', to: 'ADMIN' }
      );
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('toggleUserRole does not log when the target is not found', async () => {
      const req = mockRequest({ params: { id: 'ghost' } });
      const res = mockResponse();

      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

      await adminController.toggleUserRole(req, res);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(recordAdminAction).not.toHaveBeenCalled();
    });

    it('updateUser logs USER_UPDATED with previous and new email', async () => {
      const req = mockRequest({
        params: { id: 'user-2' },
        body: { firstName: 'Jane', lastName: 'Doe', alias: 'jd', email: 'NEW@Example.com' }
      });
      const res = mockResponse();

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-2',
        email: 'old@example.com',
        role: 'TRUSTED'
      } as any);
      vi.mocked(prisma.user.update).mockResolvedValue({
        id: 'user-2',
        email: 'new@example.com',
        role: 'TRUSTED'
      } as any);

      await adminController.updateUser(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'USER_UPDATED',
        'user',
        'user-2',
        'new@example.com',
        { previousEmail: 'old@example.com', email: 'new@example.com' }
      );
    });

    it('deleteUser logs USER_DELETED with the deleted role', async () => {
      const req = mockRequest({ params: { id: 'user-2' } });
      const res = mockResponse();

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-2',
        email: 'user2@example.com',
        role: 'TRUSTED'
      } as any);
      vi.mocked(prisma.user.delete).mockResolvedValue({} as any);

      await adminController.deleteUser(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'USER_DELETED',
        'user',
        'user-2',
        'user2@example.com',
        { role: 'TRUSTED' }
      );
    });
  });

  describe('category mutations', () => {
    it('createCategory logs CATEGORY_CREATED', async () => {
      const req = mockRequest({ body: { name: 'Dairy' } });
      const res = mockResponse();

      vi.mocked(prisma.category.create).mockResolvedValue({ id: 'cat-1', name: 'Dairy' } as any);

      await adminController.createCategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'CATEGORY_CREATED',
        'category',
        'cat-1',
        'Dairy',
        undefined
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('updateCategory logs CATEGORY_UPDATED', async () => {
      const req = mockRequest({ params: { id: 'cat-1' }, body: { name: 'Dairy Products' } });
      const res = mockResponse();

      vi.mocked(prisma.category.update).mockResolvedValue({ id: 'cat-1', name: 'Dairy Products' } as any);

      await adminController.updateCategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'CATEGORY_UPDATED',
        'category',
        'cat-1',
        'Dairy Products',
        undefined
      );
    });

    it('deleteCategory prefetches the name and logs CATEGORY_DELETED', async () => {
      const req = mockRequest({ params: { id: 'cat-1' } });
      const res = mockResponse();

      vi.mocked(prisma.category.findUnique).mockResolvedValue({ name: 'Dairy' } as any);
      vi.mocked(prisma.category.delete).mockResolvedValue({} as any);

      await adminController.deleteCategory(req, res);

      expect(prisma.category.findUnique).toHaveBeenCalledWith({
        where: { id: 'cat-1' },
        select: { name: true }
      });
      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'CATEGORY_DELETED',
        'category',
        'cat-1',
        'Dairy',
        undefined
      );
    });

    it('deleteCategory does not log when the delete fails with P2003', async () => {
      const req = mockRequest({ params: { id: 'cat-1' } });
      const res = mockResponse();

      vi.mocked(prisma.category.findUnique).mockResolvedValue({ name: 'Dairy' } as any);
      vi.mocked(prisma.category.delete).mockRejectedValue({ code: 'P2003' });

      await adminController.deleteCategory(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(recordAdminAction).not.toHaveBeenCalled();
    });
  });

  describe('subcategory mutations', () => {
    it('createSubcategory logs SUBCATEGORY_CREATED with categoryId', async () => {
      const req = mockRequest({ params: { categoryId: 'cat-1' }, body: { name: 'Cheese' } });
      const res = mockResponse();

      vi.mocked(prisma.subcategory.create).mockResolvedValue({ id: 'sub-1', name: 'Cheese' } as any);

      await adminController.createSubcategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'SUBCATEGORY_CREATED',
        'subcategory',
        'sub-1',
        'Cheese',
        { categoryId: 'cat-1' }
      );
    });

    it('updateSubcategory logs SUBCATEGORY_UPDATED', async () => {
      const req = mockRequest({ params: { id: 'sub-1' }, body: { name: 'Cheese' } });
      const res = mockResponse();

      vi.mocked(prisma.subcategory.update).mockResolvedValue({ id: 'sub-1', name: 'Cheese' } as any);

      await adminController.updateSubcategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'SUBCATEGORY_UPDATED',
        'subcategory',
        'sub-1',
        'Cheese',
        undefined
      );
    });

    it('deleteSubcategory prefetches the name and logs SUBCATEGORY_DELETED', async () => {
      const req = mockRequest({ params: { id: 'sub-1' } });
      const res = mockResponse();

      vi.mocked(prisma.subcategory.findUnique).mockResolvedValue({ name: 'Cheese' } as any);
      vi.mocked(prisma.subcategory.delete).mockResolvedValue({} as any);

      await adminController.deleteSubcategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'SUBCATEGORY_DELETED',
        'subcategory',
        'sub-1',
        'Cheese',
        undefined
      );
    });
  });

  describe('ingredient category mutations', () => {
    it('createIngredientCategory logs INGREDIENT_CATEGORY_CREATED', async () => {
      const req = mockRequest({ body: { name: 'Dairy' } });
      const res = mockResponse();

      vi.mocked(prisma.ingredientCategory.create).mockResolvedValue({ id: 'ic-1', name: 'Dairy' } as any);

      await adminController.createIngredientCategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'INGREDIENT_CATEGORY_CREATED',
        'ingredient_category',
        'ic-1',
        'Dairy',
        undefined
      );
    });

    it('updateIngredientCategory logs INGREDIENT_CATEGORY_UPDATED', async () => {
      const req = mockRequest({ params: { id: 'ic-1' }, body: { name: 'Dairy' } });
      const res = mockResponse();

      vi.mocked(prisma.ingredientCategory.update).mockResolvedValue({ id: 'ic-1', name: 'Dairy' } as any);

      await adminController.updateIngredientCategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'INGREDIENT_CATEGORY_UPDATED',
        'ingredient_category',
        'ic-1',
        'Dairy',
        undefined
      );
    });

    it('deleteIngredientCategory prefetches the name and logs INGREDIENT_CATEGORY_DELETED', async () => {
      const req = mockRequest({ params: { id: 'ic-1' } });
      const res = mockResponse();

      vi.mocked(prisma.ingredientCategory.findUnique).mockResolvedValue({ name: 'Dairy' } as any);
      vi.mocked(prisma.ingredientCategory.delete).mockResolvedValue({} as any);

      await adminController.deleteIngredientCategory(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'INGREDIENT_CATEGORY_DELETED',
        'ingredient_category',
        'ic-1',
        'Dairy',
        undefined
      );
    });
  });

  describe('ingredient mutations', () => {
    it('createIngredient logs INGREDIENT_CREATED with category and staple details', async () => {
      const req = mockRequest({ body: { name: 'Milk', categoryId: 'cat-1', isDefaultStaple: true } });
      const res = mockResponse();

      vi.mocked(prisma.ingredient.create).mockResolvedValue({
        id: 'ing-1',
        name: 'Milk',
        categoryId: 'cat-1',
        isDefaultStaple: true
      } as any);

      await adminController.createIngredient(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'INGREDIENT_CREATED',
        'ingredient',
        'ing-1',
        'Milk',
        { categoryId: 'cat-1', isDefaultStaple: true }
      );
    });

    it('updateIngredient logs INGREDIENT_UPDATED', async () => {
      const req = mockRequest({
        params: { id: 'ing-1' },
        body: { name: 'Milk', categoryId: 'cat-1', isDefaultStaple: false }
      });
      const res = mockResponse();

      vi.mocked(prisma.ingredient.update).mockResolvedValue({
        id: 'ing-1',
        name: 'Milk',
        categoryId: 'cat-1',
        isDefaultStaple: false
      } as any);

      await adminController.updateIngredient(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'INGREDIENT_UPDATED',
        'ingredient',
        'ing-1',
        'Milk',
        { categoryId: 'cat-1', isDefaultStaple: false }
      );
    });

    it('deleteIngredient prefetches the name and logs INGREDIENT_DELETED', async () => {
      const req = mockRequest({ params: { id: 'ing-1' } });
      const res = mockResponse();

      vi.mocked(prisma.ingredient.findUnique).mockResolvedValue({ name: 'Milk' } as any);
      vi.mocked(prisma.ingredient.delete).mockResolvedValue({} as any);

      await adminController.deleteIngredient(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'INGREDIENT_DELETED',
        'ingredient',
        'ing-1',
        'Milk',
        undefined
      );
    });
  });

  describe('substitution group mutations', () => {
    it('createSubstitutionGroup logs SUBSTITUTION_GROUP_CREATED with ingredient count', async () => {
      const req = mockRequest({ body: { name: 'Milk swaps', ingredientIds: ['ing-1', 'ing-2'] } });
      const res = mockResponse();

      vi.mocked(prisma.substitutionGroup.create).mockResolvedValue({ id: 'sg-1', name: 'Milk swaps' } as any);

      await adminController.createSubstitutionGroup(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'SUBSTITUTION_GROUP_CREATED',
        'substitution_group',
        'sg-1',
        'Milk swaps',
        { ingredientCount: 2 }
      );
    });

    it('updateSubstitutionGroup logs SUBSTITUTION_GROUP_UPDATED', async () => {
      const req = mockRequest({ params: { id: 'sg-1' }, body: { name: 'Milk swaps', ingredientIds: ['ing-1'] } });
      const res = mockResponse();

      vi.mocked(prisma.substitutionGroup.update).mockResolvedValue({ id: 'sg-1', name: 'Milk swaps' } as any);

      await adminController.updateSubstitutionGroup(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'SUBSTITUTION_GROUP_UPDATED',
        'substitution_group',
        'sg-1',
        'Milk swaps',
        { ingredientCount: 1 }
      );
    });

    it('deleteSubstitutionGroup prefetches the name and logs SUBSTITUTION_GROUP_DELETED', async () => {
      const req = mockRequest({ params: { id: 'sg-1' } });
      const res = mockResponse();

      vi.mocked(prisma.substitutionGroup.findUnique).mockResolvedValue({ name: 'Milk swaps' } as any);
      vi.mocked(prisma.substitutionGroup.delete).mockResolvedValue({} as any);

      await adminController.deleteSubstitutionGroup(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'SUBSTITUTION_GROUP_DELETED',
        'substitution_group',
        'sg-1',
        'Milk swaps',
        undefined
      );
    });
  });

  describe('recipe mutations', () => {
    it('deleteRecipe logs RECIPE_DELETED with the prefetched recipe name', async () => {
      const req = mockRequest({ params: { id: 'rec-1' } });
      const res = mockResponse();

      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({
        name: 'Pancakes',
        imageUrl: 'http://example.com/a.png',
        images: [{ url: 'http://example.com/b.png' }]
      } as any);
      vi.mocked(prisma.recipe.delete).mockResolvedValue({} as any);

      await adminController.deleteRecipe(req, res);

      expect(prisma.recipe.findUnique).toHaveBeenCalledWith({
        where: { id: 'rec-1' },
        select: { name: true, imageUrl: true, images: { select: { url: true } } }
      });
      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'RECIPE_DELETED',
        'recipe',
        'rec-1',
        'Pancakes',
        undefined
      );
      expect(deleteLocalFile).toHaveBeenCalledWith('http://example.com/a.png');
      expect(deleteLocalFile).toHaveBeenCalledWith('http://example.com/b.png');
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('updateRecipeAuthor logs RECIPE_AUTHOR_CHANGED with the new author', async () => {
      const req = mockRequest({ params: { id: 'rec-1' }, body: { userId: 'user-2' } });
      const res = mockResponse();

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-2',
        email: 'user2@example.com'
      } as any);
      vi.mocked(prisma.recipe.update).mockResolvedValue({ id: 'rec-1', name: 'Pancakes' } as any);

      await adminController.updateRecipeAuthor(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'RECIPE_AUTHOR_CHANGED',
        'recipe',
        'rec-1',
        'Pancakes',
        { authorId: 'user-2', authorEmail: 'user2@example.com' }
      );
    });
  });

  describe('tag mutations', () => {
    it('createTag logs TAG_CREATED with the code', async () => {
      const req = mockRequest({ body: { name: 'Gluten-Free', code: 'gf' } });
      const res = mockResponse();

      vi.mocked(prisma.tag.create).mockResolvedValue({ id: 'tag-1', name: 'Gluten-Free', code: 'GF' } as any);

      await adminController.createTag(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'TAG_CREATED',
        'tag',
        'tag-1',
        'Gluten-Free',
        { code: 'GF' }
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('deleteTag logs TAG_DELETED with the prefetched name and code', async () => {
      const req = mockRequest({ params: { id: 'tag-1' } });
      const res = mockResponse();

      vi.mocked(prisma.tag.findUnique).mockResolvedValue({ name: 'Gluten-Free', code: 'GF' } as any);
      vi.mocked(prisma.tag.delete).mockResolvedValue({} as any);

      await adminController.deleteTag(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'TAG_DELETED',
        'tag',
        'tag-1',
        'Gluten-Free',
        { code: 'GF' }
      );
    });
  });

  describe('unit mutations', () => {
    it('createUnit logs UNIT_CREATED with the abbreviation', async () => {
      const req = mockRequest({ body: { name: 'Grams', abbreviation: 'g' } });
      const res = mockResponse();

      vi.mocked(prisma.unit.create).mockResolvedValue({ id: 'unit-1', name: 'Grams', abbreviation: 'g' } as any);

      await adminController.createUnit(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'UNIT_CREATED',
        'unit',
        'unit-1',
        'Grams',
        { abbreviation: 'g' }
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('deleteUnit logs UNIT_DELETED with the prefetched name and abbreviation', async () => {
      const req = mockRequest({ params: { id: 'unit-1' } });
      const res = mockResponse();

      vi.mocked(prisma.unit.findUnique).mockResolvedValue({ name: 'Grams', abbreviation: 'g' } as any);
      vi.mocked(prisma.unit.delete).mockResolvedValue({} as any);

      await adminController.deleteUnit(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'UNIT_DELETED',
        'unit',
        'unit-1',
        'Grams',
        { abbreviation: 'g' }
      );
    });
  });

  describe('modifier mutations', () => {
    it('createModifier logs MODIFIER_CREATED', async () => {
      const req = mockRequest({ body: { name: 'chopped' } });
      const res = mockResponse();

      vi.mocked(prisma.modifier.create).mockResolvedValue({ id: 'mod-1', name: 'Chopped' } as any);

      await adminController.createModifier(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'MODIFIER_CREATED',
        'modifier',
        'mod-1',
        'Chopped',
        undefined
      );
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('deleteModifier prefetches the name and logs MODIFIER_DELETED', async () => {
      const req = mockRequest({ params: { id: 'mod-1' } });
      const res = mockResponse();

      vi.mocked(prisma.modifier.findUnique).mockResolvedValue({ name: 'Chopped' } as any);
      vi.mocked(prisma.modifier.delete).mockResolvedValue({} as any);

      await adminController.deleteModifier(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'MODIFIER_DELETED',
        'modifier',
        'mod-1',
        'Chopped',
        undefined
      );
    });
  });

  describe('comment mutations', () => {
    it('deleteComment logs COMMENT_DELETED with truncated content and recipeId', async () => {
      const req = mockRequest({ params: { id: 'cmt-1' } });
      const res = mockResponse();

      const longContent = 'a'.repeat(100);
      vi.mocked(prisma.comment.findUnique).mockResolvedValue({
        id: 'cmt-1',
        content: longContent,
        recipeId: 'rec-1',
        images: [{ url: 'http://example.com/c.png' }]
      } as any);
      vi.mocked(prisma.comment.delete).mockResolvedValue({} as any);

      await adminController.deleteComment(req, res);

      expect(recordAdminAction).toHaveBeenCalledWith(
        prisma,
        expectedActor,
        'COMMENT_DELETED',
        'comment',
        'cmt-1',
        'a'.repeat(80),
        { recipeId: 'rec-1' }
      );
      expect(deleteLocalFile).toHaveBeenCalledWith('http://example.com/c.png');
    });
  });
});