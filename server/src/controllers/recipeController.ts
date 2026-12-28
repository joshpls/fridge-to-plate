import type { Request, Response } from 'express';
import * as recipeService from '../services/recipeService.js';
import { sendSuccess, sendError } from '../utils/responseHandler.js';
import { prisma } from '../config/db.js';
import type { AuthRequest } from '../middleware/authMiddleware.js';
import { deleteLocalFile, compressAndSaveImage } from '../services/imageService.js';
import {
    MAX_REVIEW_IMAGES,
    parseReviewImageUrls,
    assertPublicUrl,
    downloadReviewImage
} from '../services/reviewImageService.js';
import jwt from 'jsonwebtoken';
import fs from 'fs/promises';
import path from 'path';

export const getMatches = async (req: Request, res: Response) => {
  try {
    let userId = (req as any).user?.id;
    let activeHouseholdId = (req as any).user?.activeHouseholdId;

    // The manual fallback for routes not wrapped in requireAuth
    if (!userId && req.headers.authorization?.startsWith('Bearer ')) {
        try {
            const token = req.headers.authorization.split(' ')[1];
            const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as any;
            userId = decoded.id;
            
            const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { activeHouseholdId: true }
            });
            
            if (user) {
                activeHouseholdId = user.activeHouseholdId;
            }
        } catch (e) {
            // Ignore token errors here, they just get treated as a guest
        }
    }

    const { 
      categoryId, subcategoryId, search, tags, includeIngredients, 
      excludeIngredients, favoritesOnly, matchOnly, showStaples, allowSubstitutions,
      sort, page, limit, scope, minRating, maxTime
    } = req.query;
    
    const filters = {
      categoryId: categoryId as string,
      subcategoryId: subcategoryId as string,
      search: search as string,
      tags: tags as string,
      includeIngredients: includeIngredients as string,
      excludeIngredients: excludeIngredients as string,
      favoritesOnly: favoritesOnly as string,
      matchOnly: matchOnly as string,
      showStaples: showStaples as string,
      allowSubstitutions: allowSubstitutions as string,
      scope: scope as 'all' | 'household' | 'mine',
      sort: sort as string,
      minRating: minRating as string,
      maxTime: maxTime as string
    };
    
    const pagination = {
      page: parseInt(page as string) || 1,
      limit: parseInt(limit as string) || 12,
    };

    const matchData = await recipeService.getMatches(userId, activeHouseholdId, filters, pagination);
    
    return sendSuccess(res, matchData, "Recipe matches found");
  } catch (error) {
    return sendError(res, "Failed to match recipes", 500, error);
  }
};

export const getCategories = async (req: Request, res: Response) => {
    try {
        const categories = await prisma.category.findMany({ orderBy: { name: 'asc' } });
        return sendSuccess(res, categories, "Categories retrieved successfully");
    } catch (error) {
        return sendError(res, "Could not fetch categories", 500, error);
    }
};

export const getTags = async (req: Request, res: Response) => {
    try {
        const tags = await prisma.tag.findMany({ orderBy: { name: 'asc' } });
        return sendSuccess(res, tags, "Tags retrieved successfully");
    } catch (error) {
        return sendError(res, "Could not fetch tags", 500, error);
    }
};

export const getTaxonomy = async (req: Request, res: Response) => {
    try {
        const [
            categories, tags, units, ingredients, modifiers,
            ingredientCategories, substitutionGroups // [NEW]
        ] = await Promise.all([
            prisma.category.findMany({ 
                orderBy: { name: 'asc' },
                include: { subcategories: { orderBy: { name: 'asc' } } }
            }),
            prisma.tag.findMany({ orderBy: { name: 'asc' } }),
            prisma.unit.findMany({ orderBy: { name: 'asc' } }),
            prisma.ingredient.findMany({ 
                orderBy: { name: 'asc' },
                include: { user: { select: { id: true, email: true, firstName: true, lastName: true, alias: true } } }
            }),
            prisma.modifier.findMany({ orderBy: { name: 'asc' } }),
            
            prisma.ingredientCategory.findMany({ orderBy: { order: 'asc' } }),
            prisma.substitutionGroup.findMany({ orderBy: { name: 'asc' } })
        ]);
        
        return sendSuccess(res, { 
            categories, tags, units, ingredients, modifiers,
            ingredientCategories, substitutionGroups
        }, "Taxonomy retrieved");
    } catch (error) {
        return sendError(res, "Could not fetch taxonomy", 500, error);
    }
};

export const createRecipe = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id; 
        const activeHouseholdId = req.user!.activeHouseholdId;
        const { userId: fakeId, ...recipeData } = req.body; 

      if (!recipeData.name || !recipeData.categoryId || !recipeData.instructions) {
        return res.status(400).json({ status: 'error', message: 'Missing required fields' });
      }

      if (!recipeData.ingredients || recipeData.ingredients.length === 0) {
        return res.status(400).json({ status: 'error', message: 'A recipe must have at least one ingredient.' });
      }

        const newRecipe = await recipeService.createRecipe(userId, activeHouseholdId, recipeData);

        return res.status(201).json({ status: 'success', data: newRecipe });
    } catch (error: any) {
        return res.status(500).json({ status: 'error', message: error.message });
    }
};

export const updateRecipe = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const activeHouseholdId = req.user!.activeHouseholdId;
    const recipeData = req.body;

    if (typeof id !== 'string') {
      return res.status(400).json({ status: 'error', message: 'Invalid recipe ID format' });
    }

    const existingRecipe = await prisma.recipe.findUnique({ 
        where: { id }, select: { imageUrl: true } 
    });

    const updatedRecipe = await recipeService.updateRecipe(id, userId, recipeData, userRole, activeHouseholdId);

    if (existingRecipe?.imageUrl && existingRecipe.imageUrl !== recipeData.imageUrl) {
        await deleteLocalImage(existingRecipe.imageUrl);
    }

    return res.status(200).json({
        status: 'success',
        data: updatedRecipe,
        message: 'Recipe updated successfully'
    });
  } catch (error: any) {
    console.error("Error updating recipe:", error);
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

export const updateRecipeVisibility = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { visibility } = req.body || {};

    if (typeof id !== 'string') {
      return res.status(400).json({ status: 'error', message: 'Invalid recipe ID format' });
    }

    if (!['PRIVATE', 'HOUSEHOLD'].includes(visibility)) {
      return res.status(400).json({ status: 'error', message: 'Visibility must be PRIVATE or HOUSEHOLD' });
    }

    const updated = await recipeService.updateRecipeVisibility(
      id,
      req.user!.id,
      req.user!.role,
      visibility,
      req.user!.activeHouseholdId
    );

    return res.status(200).json({
      status: 'success',
      data: updated,
      message: visibility === 'HOUSEHOLD' ? 'Recipe shared with household' : 'Recipe is now private'
    });
  } catch (error: any) {
    const status = error.message === 'Unauthorized or Recipe not found.' ? 403 : 500;
    return res.status(status).json({ status: 'error', message: error.message });
  }
};

export const deleteRecipe = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user!.id;
    const userRole = req.user!.role;

    if (!id || typeof id !== 'string') {
      return res.status(400).json({
        status: 'error',
        message: 'A valid Recipe ID string is required'
      });
    }

    const existingRecipe = await prisma.recipe.findUnique({
      where: { id },
      select: {
        imageUrl: true,
        images: { select: { url: true } },
        comments: { select: { images: { select: { url: true } } } }
      }
    });

    await recipeService.deleteRecipe(id, userId, userRole);

    if (existingRecipe) {
      const urlsToDelete = new Set<string>();
      if (existingRecipe.imageUrl) urlsToDelete.add(existingRecipe.imageUrl);
      if (existingRecipe.images) {
        for (const img of existingRecipe.images) {
          if (img.url) urlsToDelete.add(img.url);
        }
      }
      // Review photos live in nested folders (reviews/{commentId}/...) and must
      // be removed when the recipe (and its comments) is deleted.
      for (const comment of existingRecipe.comments || []) {
        for (const img of comment.images || []) {
          if (img.url) urlsToDelete.add(img.url);
        }
      }
      for (const url of urlsToDelete) {
        await deleteLocalFile(url);
      }
    }

    return res.status(200).json({
      status: 'success',
      message: 'Recipe deleted successfully'
    });
  } catch (error: any) {
    if (error.message === "Unauthorized or Recipe not found.") {
      return res.status(403).json({ status: 'error', message: error.message });
    }

    console.error("Error deleting recipe:", error);
    if (error.code === 'P2025') {
      return res.status(404).json({ status: 'error', message: 'Recipe not found' });
    }
    return res.status(500).json({ status: 'error', message: error.message });
  }
};

export const getRecipeDetail = async (req: Request, res: Response) => {
  const slug = req.params.slug as string;
  let userId = (req as any).user?.id || req.query.userId as string | undefined;
  let activeHouseholdId = (req as any).user?.activeHouseholdId;

  if (!activeHouseholdId && req.headers.authorization?.startsWith('Bearer ')) {
      try {
          const token = req.headers.authorization.split(' ')[1];
          const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as any;
          userId = decoded.id; // Also guarantees userId is accurate
          
          const user = await prisma.user.findUnique({
              where: { id: userId },
              select: { activeHouseholdId: true }
          });
          
          if (user) {
              activeHouseholdId = user.activeHouseholdId;
          }
      } catch (e) {
          // Ignore token errors here, they just get treated as a guest
      }
  }

  if (!slug) return res.status(400).json({ status: 'error', message: 'Missing slug' });

  try {
    const recipeDto = await recipeService.getRecipeBySlug(slug, userId, activeHouseholdId);
    if (!recipeDto) return res.status(404).json({ status: 'error', message: 'Recipe not found or private' });
    res.status(200).json({ status: 'success', data: recipeDto });
  } catch (error) {
    res.status(500).json({ status: 'error', message: 'Server error' });
  }
};

export const handleToggleFavorite = async (req: AuthRequest, res: Response) => {
  const slug = req.params.slug as string;
  const userId = req.user!.id;

  if (!slug) return res.status(400).json({ status: 'error', message: 'Missing recipe slug' });

  try {
    const result = await recipeService.toggleRecipeFavorite(userId, slug);
    res.status(200).json({ status: 'success', data: result });
  } catch (error: any) {
    const statusCode = error.message === 'Recipe not found' ? 404 : 500;
    res.status(statusCode).json({ status: 'error', message: error.message });
  }
};

export const getFavorites = async (req: AuthRequest, res: Response) => {
  const userId = req.user!.id;
  const activeHouseholdId = req.user!.activeHouseholdId;

  try {
    const favorites = await recipeService.getFavoriteRecipes(userId, activeHouseholdId);
    res.status(200).json({ status: 'success', data: favorites });
  } catch (error: any) {
    res.status(500).json({ status: 'error', message: 'Failed to retrieve favorites' });
  }
};

export const createComment = async (req: AuthRequest, res: Response) => {
    try {
        const { content, rating, imageUrls } = req.body;
        const userId = req.user!.id;
        const recipeId = req.params.id as string;
        const uploadedFiles = (req.files as Express.Multer.File[]) || [];

        // Combine uploaded files and pasted/typed URLs (URLs first, matching
        // the client's preview ordering: pasted URLs then file uploads).
        let urlList: string[] = [];
        try {
            urlList = parseReviewImageUrls(imageUrls);
        } catch {
            return res.status(400).json({ status: 'error', message: 'Image URLs must be provided as an array' });
        }

        if (urlList.length + uploadedFiles.length > MAX_REVIEW_IMAGES) {
            return res.status(400).json({ status: 'error', message: `You can attach up to ${MAX_REVIEW_IMAGES} photos per review.` });
        }

        // Validate every URL up front so a rejected one doesn't leave files behind.
        for (const rawUrl of urlList) {
            try {
                await assertPublicUrl(rawUrl);
            } catch (err: any) {
                return res.status(400).json({ status: 'error', message: err.message || 'Invalid image URL' });
            }
        }

        // Create the comment first so review images can live under its id
        // (`public/uploads/reviews/{commentId}/`), mirroring the recipe image flow.
        const newComment = await prisma.comment.create({
            data: { 
                content, 
                rating: rating ? Number(rating) : null, 
                userId,
                recipeId 
            },
            include: { 
                user: { 
                    select: { 
                        email: true,
                        firstName: true,
                        lastName: true,
                        alias: true
                    } 
                } 
            }
        });

        // Persist image rows for every attached photo, keeping submission order.
        const savedImages: Array<{ url: string }> = [];
        try {
            let nextOrder = 0;

            for (const rawUrl of urlList) {
                const buffer = await downloadReviewImage(rawUrl);
                const { url } = await compressAndSaveImage(buffer, path.join('reviews', newComment.id));
                savedImages.push({ url });
                await prisma.commentImage.create({
                    data: { commentId: newComment.id, url, order: nextOrder++ }
                });
            }

            for (const file of uploadedFiles) {
                const { url } = await compressAndSaveImage(file.buffer, path.join('reviews', newComment.id));
                savedImages.push({ url });
                await prisma.commentImage.create({
                    data: { commentId: newComment.id, url, order: nextOrder++ }
                });
            }
        } catch (imageError: any) {
            // Roll back partial work: remove any files already written and the
            // comment itself so a failed submission leaves no orphans.
            await Promise.all(savedImages.map(({ url }) => deleteLocalFile(url)));
            await prisma.comment.delete({ where: { id: newComment.id } }).catch(() => {});

            return res.status(400).json({ status: 'error', message: imageError.message || 'Failed to process images' });
        }

        res.status(201).json({ status: 'success', data: { ...newComment, images: savedImages } });
    } catch (error) {
        console.error("Comment Post Error:", error);
        res.status(500).json({ status: 'error', message: "Failed to post comment" });
    }
};

export const deleteUserComment = async (req: AuthRequest, res: Response) => {
    try {
        const commentId = req.params.commentId as string;
        const userId = req.user!.id;
        const userRole = req.user!.role;

        const comment = await prisma.comment.findUnique({
            where: { id: commentId },
            include: { images: true }
        });
        if (!comment || (comment.userId !== userId && userRole !== 'ADMIN')) {
            return res.status(403).json({ status: 'error', message: 'Unauthorized' });
        }

        await prisma.comment.delete({ where: { id: commentId } });
        // Remove the review's photos from disk (nested reviews/{id}/ paths).
        await Promise.all((comment.images || []).map((image: any) => deleteLocalFile(image.url)));

        res.status(200).json({ status: 'success', message: 'Comment deleted' });
    } catch (error) {
        res.status(500).json({ status: 'error', message: 'Failed to delete comment' });
    }
};

export const getAuthoredRecipes = async (req: AuthRequest, res: Response) => {
    try {
        const userId = req.user!.id;
        const activeHouseholdId = req.user!.activeHouseholdId;
        const recipes = await recipeService.getAuthoredRecipes(userId, activeHouseholdId);
        res.status(200).json({ status: 'success', data: recipes });
    } catch (error) {
        res.status(500).json({ status: 'error', message: 'Failed to fetch authored recipes' });
    }
};

const deleteLocalImage = async (imageUrl?: string | null) => {
    if (!imageUrl || !imageUrl.startsWith('/uploads/')) return;
    try {
        const filename = path.basename(imageUrl);
        const filePath = path.join(process.cwd(), 'public/uploads', filename);
        await fs.unlink(filePath);
    } catch (err: any) {
        if (err.code !== 'ENOENT') console.error('Failed to delete old recipe image:', err);
    }
};

export const createIngredient = async (req: AuthRequest, res: Response) => {
    try {
        const { name, categoryId, isDefaultStaple } = req.body;
        const userId = req.user?.id;
        const ingredient = await prisma.ingredient.create({
            data: { 
                name, 
                categoryId: categoryId || null, 
                isDefaultStaple: !!isDefaultStaple,
                userId: userId || null
            },
            include: { user: { select: { id: true, email: true, firstName: true, lastName: true, alias: true } } }
        });
        return sendSuccess(res, ingredient, "Ingredient created successfully");
    } catch (error: any) {
        return sendError(res, error.message || "Failed to create ingredient", 500, error);
    }
};
