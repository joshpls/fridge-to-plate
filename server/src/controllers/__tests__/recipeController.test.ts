// src/controllers/__tests__/recipeController.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import fs from 'fs/promises';

// Import the controller to test
import * as recipeController from '../recipeController.js';

// Import modules to mock
import * as recipeService from '../../services/recipeService.js';
import * as imageService from '../../services/imageService.js';
import * as reviewImageService from '../../services/reviewImageService.js';
import { sendSuccess, sendError } from '../../utils/responseHandler.js';
import { prisma } from '../../config/db.js';
import path from 'path';

// --- MOCK DEFINITIONS ---

vi.mock('../../services/recipeService.js');
vi.mock('../../utils/responseHandler.js');
vi.mock('jsonwebtoken');
vi.mock('fs/promises');
vi.mock('../../services/imageService.js');
// Keep URL parsing + limits real; mock the network-dependent validation/download.
vi.mock('../../services/reviewImageService.js', async () => {
  const actual = await vi.importActual<typeof import('../../services/reviewImageService.js')>(
    '../../services/reviewImageService.js'
  );
  return {
    ...actual,
    assertPublicUrl: vi.fn(),
    downloadReviewImage: vi.fn()
  };
});

// Mock Prisma deeply
vi.mock('../../config/db.js', () => ({
  prisma: {
    category: { findMany: vi.fn() },
    tag: { findMany: vi.fn() },
    unit: { findMany: vi.fn() },
    ingredient: { findMany: vi.fn() },
    modifier: { findMany: vi.fn() },
    ingredientCategory: { findMany: vi.fn() },
    substitutionGroup: { findMany: vi.fn() },
    user: { findUnique: vi.fn() },
    recipe: { findUnique: vi.fn() },
    comment: { create: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
    commentImage: { create: vi.fn(), findMany: vi.fn(), delete: vi.fn() }
  }
}));

// --- HELPER FUNCTIONS ---

const mockRequest = (overrides = {}) => {
  return {
    query: {},
    params: {},
    body: {},
    headers: {},
    user: undefined, // Used for AuthRequest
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

describe('Recipe Controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getCategories', () => {
    it('should return categories successfully', async () => {
      const req = mockRequest();
      const res = mockResponse();
      const mockCategories = [{ id: '1', name: 'Dinner' }];
      
      // Mock the Prisma call
      vi.mocked(prisma.category.findMany).mockResolvedValue(mockCategories as any);

      await recipeController.getCategories(req, res);

      expect(prisma.category.findMany).toHaveBeenCalledWith({ orderBy: { name: 'asc' } });
      expect(sendSuccess).toHaveBeenCalledWith(res, mockCategories, "Categories retrieved successfully");
    });

    it('should handle database errors', async () => {
      const req = mockRequest();
      const res = mockResponse();
      const dbError = new Error('DB connection failed');
      
      vi.mocked(prisma.category.findMany).mockRejectedValue(dbError);

      await recipeController.getCategories(req, res);

      expect(sendError).toHaveBeenCalledWith(res, "Could not fetch categories", 500, dbError);
    });
  });

  describe('getMatches', () => {
    it('should extract user info from token fallback and call service with parsed filters', async () => {
      const req = mockRequest({
        headers: { authorization: 'Bearer valid-token' },
        query: { page: '2', limit: '20', scope: 'household' }
      });
      const res = mockResponse();
      const mockUserId = 'user-123';
      const mockHouseholdId = 'household-456';
      
      // Mock JWT decoding and DB user lookup
      vi.mocked(jwt.verify).mockReturnValue({ id: mockUserId } as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ activeHouseholdId: mockHouseholdId } as any);
      vi.mocked(recipeService.getMatches).mockResolvedValue({ recipes: [], total: 0 } as any);

      await recipeController.getMatches(req, res);

      expect(jwt.verify).toHaveBeenCalledWith('valid-token', process.env.JWT_SECRET);
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: mockUserId },
        select: { activeHouseholdId: true }
      });

      // Verify the service was called with the correct extracted and parsed data
      expect(recipeService.getMatches).toHaveBeenCalledWith(
        mockUserId,
        mockHouseholdId,
        expect.objectContaining({ scope: 'household' }),
        { page: 2, limit: 20 }
      );
      
      expect(sendSuccess).toHaveBeenCalled();
    });
  });

  describe('createRecipe', () => {
    it('should return 400 if required fields are missing', async () => {
      const req = mockRequest({
        user: { id: 'user-1', activeHouseholdId: 'house-1' },
        body: { name: 'Incomplete Recipe' } // Missing categoryId and instructions
      });
      const res = mockResponse();

      await recipeController.createRecipe(req as any, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ status: 'error', message: 'Missing required fields' });
      expect(recipeService.createRecipe).not.toHaveBeenCalled();
    });

    it('should successfully create a recipe and return 201', async () => {
      const req = mockRequest({
        user: { id: 'user-1', activeHouseholdId: 'house-1' },
        body: { 
          name: 'Good Recipe', 
          categoryId: 'cat-1', 
          instructions: 'Cook it',
          ingredients: [{ id: 'ing-1' }]
        }
      });
      const res = mockResponse();
      const createdRecipe = { id: 'recipe-1', name: 'Good Recipe' };

      vi.mocked(recipeService.createRecipe).mockResolvedValue(createdRecipe as any);

      await recipeController.createRecipe(req as any, res);

      expect(recipeService.createRecipe).toHaveBeenCalledWith('user-1', 'house-1', expect.any(Object));
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ status: 'success', data: createdRecipe });
    });
  });

  describe('deleteRecipe', () => {
    it('should delete recipe and unlink local image if present', async () => {
      const req = mockRequest({
        params: { id: 'recipe-123' },
        user: { id: 'user-1', role: 'ADMIN' }
      });
      const res = mockResponse();
      
      // Mock finding an existing recipe with an image[cite: 3]
      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({ imageUrl: '/uploads/test-image.jpg' } as any);
      vi.mocked(recipeService.deleteRecipe).mockResolvedValue({ id: 'recipe-123' } as any);

      await recipeController.deleteRecipe(req as any, res);

      expect(prisma.recipe.findUnique).toHaveBeenCalledWith({
        where: { id: 'recipe-123' },
        select: {
          imageUrl: true,
          images: { select: { url: true } },
          comments: { select: { images: { select: { url: true } } } }
        }
      });
      expect(recipeService.deleteRecipe).toHaveBeenCalledWith('recipe-123', 'user-1', 'ADMIN');
      
      // Verify the recipe image was deleted via the shared nested-path helper
      expect(imageService.deleteLocalFile).toHaveBeenCalledWith('/uploads/test-image.jpg');
      
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ status: 'success', message: 'Recipe deleted successfully' });
    });

    it('should also delete review photo files when cascading the recipe delete', async () => {
      const req = mockRequest({
        params: { id: 'recipe-123' },
        user: { id: 'user-1', role: 'ADMIN' }
      });
      const res = mockResponse();

      vi.mocked(prisma.recipe.findUnique).mockResolvedValue({
        imageUrl: '/uploads/recipes/2024/01/recipe.webp',
        images: [{ url: '/uploads/recipes/2024/01/gallery.webp' }],
        comments: [
          { images: [{ url: '/uploads/reviews/comment-1/a.webp' }, { url: '/uploads/reviews/comment-1/b.webp' }] }
        ]
      } as any);
      vi.mocked(recipeService.deleteRecipe).mockResolvedValue({ id: 'recipe-123' } as any);

      await recipeController.deleteRecipe(req as any, res);

      expect(imageService.deleteLocalFile).toHaveBeenCalledTimes(4);
      expect(imageService.deleteLocalFile).toHaveBeenCalledWith('/uploads/reviews/comment-1/a.webp');
      expect(imageService.deleteLocalFile).toHaveBeenCalledWith('/uploads/reviews/comment-1/b.webp');
    });
  });

  describe('createComment', () => {
    const commentRow = {
      id: 'comment-1',
      content: 'Yummy',
      rating: 4,
      userId: 'user-1',
      recipeId: 'recipe-1',
      user: { email: 'a@b.com', firstName: 'A', lastName: 'B', alias: null }
    };

    it('should create a plain comment without images', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: { content: 'Yummy', rating: '4' }
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.create).mockResolvedValue(commentRow as any);

      await recipeController.createComment(req as any, res);

      expect(prisma.comment.create).toHaveBeenCalledWith({
        data: { content: 'Yummy', rating: 4, userId: 'user-1', recipeId: 'recipe-1' },
        include: {
          user: { select: { email: true, firstName: true, lastName: true, alias: true } }
        }
      });
      expect(imageService.compressAndSaveImage).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        status: 'success',
        data: { ...commentRow, images: [] }
      });
    });

    it('should compress and store multipart uploads under reviews/{commentId}', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: { content: 'Yummy' },
        files: [{ buffer: Buffer.from('img-bytes'), originalname: 'photo.jpg' }]
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.create).mockResolvedValue(commentRow as any);
      vi.mocked(imageService.compressAndSaveImage).mockResolvedValue({
        url: '/uploads/reviews/comment-1/abc.webp',
        filePath: '/abs/abc.webp'
      } as any);

      await recipeController.createComment(req as any, res);

      expect(imageService.compressAndSaveImage).toHaveBeenCalledWith(
        Buffer.from('img-bytes'),
        path.join('reviews', 'comment-1')
      );
      expect(prisma.commentImage.create).toHaveBeenCalledWith({
        data: { commentId: 'comment-1', url: '/uploads/reviews/comment-1/abc.webp', order: 0 }
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        status: 'success',
        data: expect.objectContaining({
          id: 'comment-1',
          images: [{ url: '/uploads/reviews/comment-1/abc.webp' }]
        })
      });
    });

    it('should validate, download and store image URLs with ordered rows', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: {
          content: 'Look at this',
          imageUrls: '["https://example.com/a.jpg", "https://example.com/b.jpg"]'
        }
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.create).mockResolvedValue(commentRow as any);
      vi.mocked(reviewImageService.assertPublicUrl).mockResolvedValue(new URL('https://example.com/a.jpg'));
      vi.mocked(reviewImageService.downloadReviewImage)
        .mockResolvedValueOnce(Buffer.from('remote-a'))
        .mockResolvedValueOnce(Buffer.from('remote-b'));
      vi.mocked(imageService.compressAndSaveImage)
        .mockResolvedValueOnce({ url: '/uploads/reviews/comment-1/a.webp', filePath: 'a' } as any)
        .mockResolvedValueOnce({ url: '/uploads/reviews/comment-1/b.webp', filePath: 'b' } as any);

      await recipeController.createComment(req as any, res);

      expect(reviewImageService.assertPublicUrl).toHaveBeenCalledTimes(2);
      expect(reviewImageService.downloadReviewImage).toHaveBeenCalledWith('https://example.com/a.jpg');
      expect(reviewImageService.downloadReviewImage).toHaveBeenCalledWith('https://example.com/b.jpg');
      expect(imageService.compressAndSaveImage).toHaveBeenNthCalledWith(
        1, Buffer.from('remote-a'), path.join('reviews', 'comment-1')
      );
      expect(prisma.commentImage.create).toHaveBeenNthCalledWith(1, {
        data: { commentId: 'comment-1', url: '/uploads/reviews/comment-1/a.webp', order: 0 }
      });
      expect(prisma.commentImage.create).toHaveBeenNthCalledWith(2, {
        data: { commentId: 'comment-1', url: '/uploads/reviews/comment-1/b.webp', order: 1 }
      });
      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('should reject submissions with more than 5 photos', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: {
          content: 'Too many',
          imageUrls: ['1', '2', '3', '4', '5', '6'].map((n) => `https://example.com/${n}.jpg`)
        }
      });
      const res = mockResponse();

      await recipeController.createComment(req as any, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        status: 'error',
        message: 'You can attach up to 5 photos per review.'
      });
      expect(prisma.comment.create).not.toHaveBeenCalled();
    });

    it('should count multipart files and URLs together against the limit', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: { content: 'Mixed', imageUrls: ['https://example.com/a.jpg'] },
        files: [
          { buffer: Buffer.from('1'), originalname: 'a.jpg' },
          { buffer: Buffer.from('2'), originalname: 'b.jpg' },
          { buffer: Buffer.from('3'), originalname: 'c.jpg' },
          { buffer: Buffer.from('4'), originalname: 'd.jpg' },
          { buffer: Buffer.from('5'), originalname: 'e.jpg' }
        ]
      });
      const res = mockResponse();

      await recipeController.createComment(req as any, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(prisma.comment.create).not.toHaveBeenCalled();
    });

    it('should reject private-network URLs before creating the comment (SSRF)', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: { content: 'Internal', imageUrls: ['http://127.0.0.1/internal.jpg'] }
      });
      const res = mockResponse();

      vi.mocked(reviewImageService.assertPublicUrl).mockRejectedValue(
        new Error('Image URL points to a private network')
      );

      await recipeController.createComment(req as any, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        status: 'error',
        message: 'Image URL points to a private network'
      });
      expect(prisma.comment.create).not.toHaveBeenCalled();
      expect(reviewImageService.downloadReviewImage).not.toHaveBeenCalled();
    });

    it('should roll back written files and the comment when an image fails mid-submission', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: {
          content: 'Two photos',
          imageUrls: ['https://example.com/a.jpg', 'https://example.com/b.jpg']
        }
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.create).mockResolvedValue(commentRow as any);
      vi.mocked(prisma.comment.delete).mockResolvedValue(commentRow as any);
      vi.mocked(reviewImageService.assertPublicUrl).mockResolvedValue(new URL('https://example.com/a.jpg'));
      vi.mocked(reviewImageService.downloadReviewImage)
        .mockResolvedValueOnce(Buffer.from('remote-a'))
        .mockRejectedValueOnce(new Error('Could not fetch image from URL'));
      vi.mocked(imageService.compressAndSaveImage).mockResolvedValue({
        url: '/uploads/reviews/comment-1/a.webp',
        filePath: 'a'
      } as any);

      await recipeController.createComment(req as any, res);

      // The already-written file and the comment itself must be cleaned up.
      expect(imageService.deleteLocalFile).toHaveBeenCalledWith('/uploads/reviews/comment-1/a.webp');
      expect(prisma.comment.delete).toHaveBeenCalledWith({ where: { id: 'comment-1' } });
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        status: 'error',
        message: 'Could not fetch image from URL'
      });
    });

    it('should return 500 when comment creation fails', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        params: { id: 'recipe-1' },
        body: { content: 'Yummy' }
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.create).mockRejectedValue(new Error('DB down'));

      await recipeController.createComment(req as any, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ status: 'error', message: 'Failed to post comment' });
    });
  });

  describe('deleteUserComment', () => {
    it('should delete the comment and its review photo files', async () => {
      const req = mockRequest({
        user: { id: 'user-1', role: 'USER' },
        params: { commentId: 'comment-1' }
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.findUnique).mockResolvedValue({
        id: 'comment-1',
        userId: 'user-1',
        images: [
          { url: '/uploads/reviews/comment-1/a.webp' },
          { url: '/uploads/reviews/comment-1/b.webp' }
        ]
      } as any);
      vi.mocked(prisma.comment.delete).mockResolvedValue({ id: 'comment-1' } as any);

      await recipeController.deleteUserComment(req as any, res);

      expect(prisma.comment.delete).toHaveBeenCalledWith({ where: { id: 'comment-1' } });
      expect(imageService.deleteLocalFile).toHaveBeenCalledTimes(2);
      expect(imageService.deleteLocalFile).toHaveBeenCalledWith('/uploads/reviews/comment-1/a.webp');
      expect(imageService.deleteLocalFile).toHaveBeenCalledWith('/uploads/reviews/comment-1/b.webp');
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('should allow admins to delete any comment', async () => {
      const req = mockRequest({
        user: { id: 'admin-1', role: 'ADMIN' },
        params: { commentId: 'comment-1' }
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.findUnique).mockResolvedValue({
        id: 'comment-1',
        userId: 'user-1',
        images: []
      } as any);
      vi.mocked(prisma.comment.delete).mockResolvedValue({ id: 'comment-1' } as any);

      await recipeController.deleteUserComment(req as any, res);

      expect(prisma.comment.delete).toHaveBeenCalledWith({ where: { id: 'comment-1' } });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('should reject deleting someone else\'s comment', async () => {
      const req = mockRequest({
        user: { id: 'user-2', role: 'USER' },
        params: { commentId: 'comment-1' }
      });
      const res = mockResponse();

      vi.mocked(prisma.comment.findUnique).mockResolvedValue({
        id: 'comment-1',
        userId: 'user-1',
        images: [{ url: '/uploads/reviews/comment-1/a.webp' }]
      } as any);

      await recipeController.deleteUserComment(req as any, res);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(prisma.comment.delete).not.toHaveBeenCalled();
      expect(imageService.deleteLocalFile).not.toHaveBeenCalled();
    });
  });
});