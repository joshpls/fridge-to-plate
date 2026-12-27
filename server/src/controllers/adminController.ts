// server/src/controllers/adminController.ts
import type { Request, Response } from 'express';
import { prisma } from '../config/db.js';
import type { AuthRequest } from '../middleware/authMiddleware.js'; // Use .js extension
import { sendSuccess, sendError } from '../utils/responseHandler.js';
import { deleteLocalFile } from '../services/imageService.js';

export const getSystemStats = async (req: AuthRequest, res: Response) => {
    try {
        const [userCount, recipeCount, ingredientCount] = await Promise.all([
            prisma.user.count(),
            prisma.recipe.count(),
            prisma.ingredient.count()
        ]);

        return sendSuccess(res, {
            users: userCount,
            recipes: recipeCount,
            ingredients: ingredientCount
        }, "Stats fetched successfully");
    } catch (error: any) {
        return sendError(res, error.message, 500);
    }
};

// --- USER CRUD ---
export const getAllUsers = async (req: AuthRequest, res: Response) => {
    try {
        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 10;
        const search = (req.query.search as string) || '';
        const sortBy = (req.query.sortBy as string) || 'createdAt';
        const sortOrder = (req.query.sortOrder as string) || 'desc';

        const skip = (page - 1) * limit;

        const whereClause: any = search ? {
            OR: [
                { email: { contains: search, mode: 'insensitive' } },
                { firstName: { contains: search, mode: 'insensitive' } },
                { lastName: { contains: search, mode: 'insensitive' } },
                { alias: { contains: search, mode: 'insensitive' } }
            ]
        } : {};

        const [users, totalCount] = await Promise.all([
            prisma.user.findMany({
                where: whereClause,
                select: { id: true, email: true, firstName: true, lastName: true, alias: true, role: true, createdAt: true, lastActiveAt: true },
                orderBy: { [sortBy]: sortOrder },
                skip,
                take: limit
            }),
            prisma.user.count({ where: whereClause })
        ]);

        return sendSuccess(res, {
            users,
            pagination: { total: totalCount, page, limit, totalPages: Math.ceil(totalCount / limit) }
        }, "Users fetched successfully");
    } catch (error: any) {
        return sendError(res, error.message, 500);
    }
};

export const toggleUserRole = async (req: AuthRequest, res: Response) => {
    try {
        const targetUserId = req.params.id as string;
        const requestingUserId = req.user?.id;
        const requestingUserRole = req.user?.role;

        if (targetUserId === requestingUserId) {
            return sendError(res, "Safety catch: You cannot change your own role.", 400);
        }

        const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
        if (!targetUser) {
            return sendError(res, "User not found", 404);
        }

        // Prevent modifying ROOT user unless requester is ROOT
        if (targetUser.role === 'ROOT' && requestingUserRole !== 'ROOT') {
            return sendError(res, "Forbidden: You cannot modify the ROOT user's role.", 403);
        }

        const requestedRole = req.body.role;
        const validRoles = ['USER', 'TRUSTED', 'ADMIN']; // ROOT cannot be assigned via UI/API
        let newRole: any;

        if (requestedRole && validRoles.includes(requestedRole)) {
            newRole = requestedRole;
        } else {
            // Cycle: USER -> TRUSTED -> ADMIN -> USER
            if (targetUser.role === 'USER') newRole = 'TRUSTED';
            else if (targetUser.role === 'TRUSTED') newRole = 'ADMIN';
            else newRole = 'USER';
        }

        const updatedUser = await prisma.user.update({
            where: { id: targetUserId },
            data: { role: newRole }
        });

        const { password, ...userWithoutPassword } = updatedUser;
        return sendSuccess(res, userWithoutPassword, `User role updated to ${newRole}`);
    } catch (error) {
        return sendError(res, "Failed to update role", 500, error);
    }
};

export const updateUser = async (req: AuthRequest, res: Response) => {
    const userId = req.params.id as string;
    const requestingUserRole = req.user?.role;

    try {
        const targetUser = await prisma.user.findUnique({ where: { id: userId } });
        if (!targetUser) return sendError(res, "User not found", 404);

        // Prevent regular admins from editing ROOT
        if (targetUser.role === 'ROOT' && requestingUserRole !== 'ROOT') {
            return sendError(res, "Forbidden: You cannot edit the ROOT user account.", 403);
        }

        const { firstName, lastName, alias, email } = req.body;

        const updatedUser = await prisma.user.update({
            where: { id: userId },
            data: {
                firstName,
                lastName,
                alias,
                email: email?.toLowerCase()
            },
            select: { id: true, email: true, firstName: true, lastName: true, alias: true, role: true, createdAt: true, lastActiveAt: true }
        });

        return sendSuccess(res, updatedUser, "User updated successfully");
    } catch (error: any) {
        if (error.code === 'P2002') {
            return sendError(res, "That email is already in use by another account.", 400);
        }
        return sendError(res, "Failed to update user", 500, error);
    }
};

export const deleteUser = async (req: AuthRequest, res: Response) => {
    const targetUserId = req.params.id as string;
    const requestingUserId = req.user?.id as string;
    const requestingUserRole = req.user?.role;

    if (targetUserId === requestingUserId) {
        return sendError(res, "Safety catch: You cannot delete your own account.", 400);
    }

    try {
        const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
        if (!targetUser) return sendError(res, "User not found", 404);

        if (targetUser.role === 'ROOT') {
            return sendError(res, "Safety catch: The ROOT user cannot be deleted.", 403);
        }

        await prisma.user.delete({ where: { id: targetUserId } });

        return sendSuccess(res, null, "User deleted successfully");
    } catch (error: any) {
        if (error.code === 'P2003') {
            return sendError(res, "Cannot delete user because they have authored recipes or comments.", 400);
        }
        return sendError(res, "Failed to delete user", 500, error);
    }
};

// --- CATEGORY CRUD ---
export const createCategory = async (req: AuthRequest, res: Response) => {
    try {
        const { name } = req.body;
        if (!name) return sendError(res, "Category name is required", 400);

        const category = await prisma.category.create({
            data: { name }
        });

        return sendSuccess(res, category, "Category created successfully", 201);
    } catch (error) {
        return sendError(res, "Failed to create category", 500, error);
    }
};

export const createSubcategory = async (req: AuthRequest, res: Response) => {
    try {
        const { categoryId } = req.params;
        const { name } = req.body;

        if (typeof categoryId !== 'string') {
            return res.status(400).json({
                status: 'error',
                message: 'Invalid Category ID format'
            });
        }

        if (!name || !categoryId) {
            return sendError(res, "Name and Category ID are required", 400);
        }

        const subcategory = await prisma.subcategory.create({
            data: {
                name,
                categoryId
            }
        });

        return sendSuccess(res, subcategory, "Subcategory created successfully", 201);
    } catch (error) {
        return sendError(res, "Failed to create subcategory", 500, error);
    }
};

export const updateCategory = async (req: Request, res: Response) => {
    const id = req.params.id as string;
    try {
        const { name } = req.body;
        const category = await prisma.category.update({
            where: { id: id },
            data: { name }
        });
        return sendSuccess(res, category, "Category updated");
    } catch (error) {
        return sendError(res, "Failed to update category", 500, error);
    }
};

export const deleteCategory = async (req: Request, res: Response) => {
    const id = req.params.id as string;
    try {
        await prisma.category.delete({ where: { id } });
        return sendSuccess(res, null, "Category deleted");
    } catch (error: any) {
        if (error.code === 'P2003') return sendError(res, "Cannot delete: Category is in use by recipes.", 400);
        return sendError(res, "Failed to delete category", 500, error);
    }
};

// --- SUBCATEGORY CRUD ---
export const updateSubcategory = async (req: Request, res: Response) => {
    const id = req.params.id as string;

    try {
        const { name } = req.body;
        const subcategory = await prisma.subcategory.update({
            where: { id: id },
            data: { name }
        });
        return sendSuccess(res, subcategory, "Subcategory updated");
    } catch (error) {
        return sendError(res, "Failed to update subcategory", 500, error);
    }
};

export const deleteSubcategory = async (req: Request, res: Response) => {
    const id = req.params.id as string;
    try {
        await prisma.subcategory.delete({ where: { id: id } });
        return sendSuccess(res, null, "Subcategory deleted");
    } catch (error: any) {
        if (error.code === 'P2003') return sendError(res, "Cannot delete: Subcategory is in use.", 400);
        return sendError(res, "Failed to delete subcategory", 500, error);
    }
};

// --- INGREDIENT CATEGORIES ---
export const createIngredientCategory = async (req: Request, res: Response) => {
    try {
        const category = await prisma.ingredientCategory.create({ data: { name: req.body.name } });
        res.json({ status: 'success', data: category });
    } catch (error) { res.status(500).json({ status: 'error', message: 'Failed to create' }); }
};

export const updateIngredientCategory = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const category = await prisma.ingredientCategory.update({
            where: { id: id }, data: { name: req.body.name }
        });
        res.json({ status: 'success', data: category });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

export const deleteIngredientCategory = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        await prisma.ingredientCategory.delete({ where: { id: id } });
        res.json({ status: 'success' });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

// --- INGREDIENTS ---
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
        res.json({ status: 'success', data: ingredient });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

export const updateIngredient = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const { name, categoryId, isDefaultStaple } = req.body;
        const ingredient = await prisma.ingredient.update({
            where: { id: id },
            data: { name, categoryId: categoryId || null, isDefaultStaple }
        });
        res.json({ status: 'success', data: ingredient });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

export const deleteIngredient = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        await prisma.ingredient.delete({ where: { id: id } });
        res.json({ status: 'success' });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

// --- SUBSTITUTION GROUPS ---
export const getSubstitutions = async (req: Request, res: Response) => {
    try {
        const groups = await prisma.substitutionGroup.findMany({ include: { ingredients: true } });
        res.json({ status: 'success', data: groups });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

export const createSubstitutionGroup = async (req: Request, res: Response) => {
    try {
        const group = await prisma.substitutionGroup.create({
            data: {
                name: req.body.name,
                ingredients: { connect: req.body.ingredientIds.map((id: string) => ({ id })) }
            }
        });
        res.json({ status: 'success', data: group });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

export const updateSubstitutionGroup = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const group = await prisma.substitutionGroup.update({
            where: { id: id },
            data: {
                name: req.body.name,
                ingredients: { set: req.body.ingredientIds.map((id: string) => ({ id })) }
            }
        });
        res.json({ status: 'success', data: group });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

export const deleteSubstitutionGroup = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        await prisma.substitutionGroup.delete({ where: { id: id } });
        res.json({ status: 'success' });
    } catch (error) { res.status(500).json({ status: 'error' }); }
};

export const getAllRecipes = async (req: Request, res: Response) => {
    try {
        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 10;
        const search = (req.query.search as string) || '';
        const category = (req.query.category as string) || '';
        const sortBy = (req.query.sortBy as string) || 'createdAt';
        const sortOrder = (req.query.sortOrder as string) || 'desc';

        const skip = (page - 1) * limit;

        // Build the dynamic WHERE clause
        const whereClause: any = { AND: [] };

        if (search) {
            whereClause.AND.push({
                OR: [
                    { name: { contains: search, mode: 'insensitive' } },
                    { author: { email: { contains: search, mode: 'insensitive' } } },
                    { subcategory: { name: { contains: search, mode: 'insensitive' } } }
                ]
            });
        }

        if (category) {
            whereClause.AND.push({ category: { name: category } });
        }

        const finalWhere = whereClause.AND.length > 0 ? whereClause : {};

        // Handle relational sorting dynamically
        let orderByClause: any = { [sortBy]: sortOrder };
        if (sortBy === 'author') {
            orderByClause = { author: { email: sortOrder } };
        } else if (sortBy === 'category') {
            orderByClause = { category: { name: sortOrder } };
        }

        // Fetch data and total count concurrently
        const [recipes, totalCount] = await Promise.all([
            prisma.recipe.findMany({
                where: finalWhere,
                include: {
                    author: { select: { id: true, email: true } },
                    category: { select: { name: true } },
                    subcategory: { select: { name: true } }
                },
                orderBy: orderByClause,
                skip,
                take: limit
            }),
            prisma.recipe.count({ where: finalWhere })
        ]);

        res.status(200).json({
            status: 'success',
            data: {
                recipes,
                pagination: {
                    total: totalCount,
                    page,
                    limit,
                    totalPages: Math.ceil(totalCount / limit)
                }
            }
        });
    } catch (error) {
        console.error("Failed to fetch recipes:", error);
        res.status(500).json({ status: 'error', message: 'Failed to fetch recipes' });
    }
}

export const deleteRecipe = async (req: Request, res: Response) => {
    const id = req.params.id as string;
    try {
        const existingRecipe = await prisma.recipe.findUnique({
            where: { id },
            select: { imageUrl: true, images: { select: { url: true } } }
        });

        await prisma.recipe.delete({
            where: { id: id }
        });

        if (existingRecipe) {
            const urlsToDelete = new Set<string>();
            if (existingRecipe.imageUrl) urlsToDelete.add(existingRecipe.imageUrl);
            if (existingRecipe.images) {
                for (const img of existingRecipe.images) {
                    if (img.url) urlsToDelete.add(img.url);
                }
            }
            for (const url of urlsToDelete) {
                await deleteLocalFile(url);
            }
        }

        res.status(200).json({ status: 'success', message: 'Recipe deleted' });
    } catch (error) {
        res.status(500).json({ status: 'error', message: 'Failed to delete recipe' });
    }
};

export const updateRecipeAuthor = async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const { userId } = req.body;

    if (!userId) {
        return res.status(400).json({ status: 'error', message: 'User ID is required' });
    }

    try {
        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            return res.status(404).json({ status: 'error', message: 'User not found' });
        }

        const updatedRecipe = await prisma.recipe.update({
            where: { id },
            data: { authorId: userId },
            include: {
                author: { select: { email: true } },
                category: { select: { name: true } },
                subcategory: { select: { name: true } }
            }
        });

        res.status(200).json({
            status: 'success',
            message: 'Recipe author updated successfully',
            data: updatedRecipe
        });
    } catch (error) {
        console.error("Failed to update recipe author:", error);
        res.status(500).json({ status: 'error', message: 'Failed to update recipe author' });
    }
};

// --- TAGS ---
export const createTag = async (req: Request, res: Response) => {
    try {
        const { name, code } = req.body;

        // Ensure the code is uppercase
        const newTag = await prisma.tag.create({
            data: {
                name,
                code: code.toUpperCase().trim()
            }
        });

        res.status(201).json({ status: 'success', data: newTag });
    } catch (error: any) {
        console.error("Failed to create tag:", error);
        // Handle potential unique constraint errors (e.g., code already exists)
        if (error.code === 'P2002') {
            return res.status(400).json({ status: 'error', message: 'A tag with this code or name already exists.' });
        }
        res.status(500).json({ status: 'error', message: 'Failed to create tag' });
    }
};

export const deleteTag = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;

        await prisma.tag.delete({
            where: { id }
        });

        res.status(200).json({ status: 'success', message: 'Tag deleted successfully' });
    } catch (error) {
        console.error("Failed to delete tag:", error);
        res.status(500).json({ status: 'error', message: 'Failed to delete tag. It may be in use by existing recipes.' });
    }
};

// --- UNITS ---
export const createUnit = async (req: Request, res: Response) => {
    try {
        const { name, abbreviation } = req.body;

        const newUnit = await prisma.unit.create({
            data: {
                name,
                abbreviation: abbreviation.toLowerCase().trim()
            }
        });

        res.status(201).json({ status: 'success', data: newUnit });
    } catch (error: any) {
        console.error("Failed to create unit:", error);
        if (error.code === 'P2002') {
            return res.status(400).json({ status: 'error', message: 'A unit with this abbreviation or name already exists.' });
        }
        res.status(500).json({ status: 'error', message: 'Failed to create unit' });
    }
};

export const deleteUnit = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;

        await prisma.unit.delete({
            where: { id }
        });

        res.status(200).json({ status: 'success', message: 'Unit deleted successfully' });
    } catch (error) {
        console.error("Failed to delete unit:", error);
        res.status(500).json({ status: 'error', message: 'Failed to delete unit. It may be attached to existing ingredients.' });
    }
};

// --- MODIFIERS ---
export const createModifier = async (req: Request, res: Response) => {
    try {
        const { name } = req.body;

        if (!name || name.trim() === '') {
            return res.status(400).json({ status: 'error', message: 'Modifier name is required.' });
        }

        const newModifier = await prisma.modifier.create({
            data: {
                // Capitalize the first letter for consistency (e.g., "chopped" -> "Chopped")
                name: name.trim().charAt(0).toUpperCase() + name.trim().slice(1)
            }
        });

        res.status(201).json({ status: 'success', data: newModifier });
    } catch (error: any) {
        console.error("Failed to create modifier:", error);
        if (error.code === 'P2002') {
            return res.status(400).json({ status: 'error', message: 'A modifier with this name already exists.' });
        }
        res.status(500).json({ status: 'error', message: 'Failed to create modifier' });
    }
};

export const deleteModifier = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;

        await prisma.modifier.delete({
            where: { id }
        });

        res.status(200).json({ status: 'success', message: 'Modifier deleted successfully' });
    } catch (error: any) {
        console.error("Failed to delete modifier:", error);
        if (error.code === 'P2003') {
            return res.status(400).json({ status: 'error', message: 'Failed to delete modifier. It is currently in use by existing recipes.' });
        }
        res.status(500).json({ status: 'error', message: 'Failed to delete modifier.' });
    }
};

// -- COMMENTS --
export const getAllComments = async (req: AuthRequest, res: Response) => {
    try {
        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 10;
        const search = (req.query.search as string) || '';
        const sortBy = (req.query.sortBy as string) || 'createdAt';
        const sortOrder = (req.query.sortOrder as string) || 'desc';

        const skip = (page - 1) * limit;

        const whereClause: any = search ? {
            OR: [
                { content: { contains: search, mode: 'insensitive' } },
                { user: { email: { contains: search, mode: 'insensitive' } } },
                { user: { alias: { contains: search, mode: 'insensitive' } } },
                { recipe: { name: { contains: search, mode: 'insensitive' } } }
            ]
        } : {};

        const [comments, totalCount] = await Promise.all([
            prisma.comment.findMany({
                where: whereClause,
                include: {
                    user: { select: { id: true, email: true, alias: true } },
                    recipe: { select: { id: true, name: true, slug: true } },
                    images: { orderBy: { order: 'asc' } }
                },
                orderBy: { [sortBy]: sortOrder },
                skip,
                take: limit
            }),
            prisma.comment.count({ where: whereClause })
        ]);

        return sendSuccess(res, {
            comments,
            pagination: { total: totalCount, page, limit, totalPages: Math.ceil(totalCount / limit) }
        }, "Comments fetched successfully");
    } catch (error: any) {
        return sendError(res, error.message, 500);
    }
};

export const deleteComment = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const comment = await prisma.comment.findUnique({
            where: { id },
            include: { images: true }
        });
        await prisma.comment.delete({ where: { id } });
        // Remove the review's photos from disk (nested reviews/{id}/ paths).
        await Promise.all((comment?.images || []).map((image: any) => deleteLocalFile(image.url)));
        res.status(200).json({ status: 'success', message: "Comment deleted" });
    } catch (error) {
        res.status(500).json({ status: 'error', message: "Failed to delete comment" });
    }
};
