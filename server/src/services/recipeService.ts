import { prisma } from '../config/db.js';
import { mapRecipeToDto, generateUniqueSlug } from '../utils/helperFunctions.js';
import { logActivity } from './activityService.js';

const userProfileSelect = {
    select: { id: true, email: true, firstName: true, lastName: true, alias: true }
};

const recipeIncludes = (userId: string) => ({
  author: userProfileSelect,
  category: true,
  subcategory: true,
  tags: true,
  images: { orderBy: { order: 'asc' as const } },
  favorites: { where: { userId } },
  ingredients: {
    orderBy: { order: 'asc' as const },
    include: { ingredient: true, unit: true, modifier: true }
  },
  comments: {
    include: { user: userProfileSelect, images: { orderBy: { order: 'asc' as const } } },
    orderBy: { createdAt: 'desc' as const }
  }
});

// Cookbook cards + RecipeModal need ingredients, tags, rating average, and
// favorite state — not comment bodies/users/images or the recipe image array.
const cookbookRecipeIncludes = (userId: string) => ({
  author: userProfileSelect,
  category: true,
  subcategory: true,
  tags: true,
  favorites: { where: { userId }, select: { userId: true } },
  comments: { select: { rating: true } },
  ingredients: {
    orderBy: { order: 'asc' as const },
    include: {
      ingredient: { select: { name: true, subGroupId: true, isDefaultStaple: true } },
      unit: { select: { id: true, name: true, abbreviation: true } },
      modifier: { select: { name: true } }
    }
  }
});

const fallbackIncludes = {
    author: userProfileSelect,
    category: true,
    subcategory: true,
    tags: true,
    images: { orderBy: { order: 'asc' as const } },
    ingredients: {
        orderBy: { order: 'asc' as const },
        include: { ingredient: true, unit: true, modifier: true }
    },
    comments: {
        include: { user: userProfileSelect, images: { orderBy: { order: 'asc' as const } } },
        orderBy: { createdAt: 'desc' as const }
    }
};

const getUserHouseholdContext = async (activeHouseholdId?: string) => {
    if (!activeHouseholdId) {
        return { pantryIds: new Set<string>(), pantrySubGroups: new Set<string>(), householdStapleIds: new Set<string>() };
    }

    const [pantryEntries, stapleEntries] = await Promise.all([
        prisma.pantryItem.findMany({ 
            where: { householdId: activeHouseholdId },
            include: { ingredient: { select: { subGroupId: true } } }
        }),
        prisma.householdStaple.findMany({ 
            where: { householdId: activeHouseholdId } 
        })
    ]);

    const pantryIds = new Set<string>(pantryEntries.map(p => p.ingredientId));
    // Extract non-null subGroupIds
    const pantrySubGroups = new Set<string>(pantryEntries.map(p => p.ingredient.subGroupId).filter((id): id is string => id !== null));
    const householdStapleIds = new Set<string>(stapleEntries.map(s => s.ingredientId));

    return { pantryIds, pantrySubGroups, householdStapleIds };
};

export const createRecipe = async (userId: string, activeHouseholdId: string, data: any) => {
    return await prisma.$transaction(async (tx) => {
        const categoryExists = await tx.category.findUnique({ where: { id: data.categoryId } });
        if (!categoryExists) throw new Error(`Category not found.`);
    
        const mainImageUrl = data.imageUrl || (data.images?.find((img: any) => img.isMain)?.url) || data.images?.[0]?.url || null;

        const created = await tx.recipe.create({
          data: {
            name: data.name,
            slug: generateUniqueSlug(data.name),
            imageUrl: mainImageUrl,
            summary: data.summary || null,
            instructions: data.instructions,
            notes: data.notes || null,
            prepTime: Number(data.prepTime) || 0,
            cookTime: Number(data.cookTime) || 0,
            totalTime: (Number(data.prepTime) || 0) + (Number(data.cookTime) || 0),
            servings: Number(data.servings) || 1,
            method: data.method || null,
            nutrition: data.nutrition || {},
            sourceName: data.sourceName || null,
            sourceUrl: data.sourceUrl || null,
            visibility: data.visibility || 'PRIVATE',
            household: activeHouseholdId ? { connect: { id: activeHouseholdId } } : undefined,
            author: { connect: { id: userId } },
            category: { connect: { id: data.categoryId } },
            ...(data.subcategoryId && { subcategory: { connect: { id: data.subcategoryId } } }),
            tags: { connect: data.tagIds?.map((id: string) => ({ id })) || [] },
            images: {
              create: (data.images || []).map((img: any, index: number) => ({
                url: img.url,
                isMain: img.isMain ?? (img.url === mainImageUrl || (index === 0 && !mainImageUrl)),
                order: img.order ?? index
              }))
            },
            ingredients: {
              create: data.ingredients.map((ing: any, index: number) => ({
                amount: typeof ing.amount === 'string' ? parseFloat(ing.amount) : ing.amount,
                order: index,
                sectionName: ing.sectionName,
                isOptional: !!ing.isOptional,
                ingredient: { connect: { id: ing.ingredientId } },
                unit: { connect: { id: ing.unitId } },
                ...(ing.modifierId ? { modifier: { connect: { id: ing.modifierId } } } : {})
              }))
            }
          }
        });

        if (data.visibility === 'HOUSEHOLD' && activeHouseholdId) {
          await logActivity(tx, activeHouseholdId, userId, 'RECIPE_SHARED', { recipeId: created.id, recipeName: created.name, slug: created.slug });
        }

        return created;
      });
};

export const updateRecipe = async (
  recipeId: string,
  userId: string,
  data: any,
  userRole: string,
  activeHouseholdId?: string
) => {
    return await prisma.$transaction(async (tx) => {
        const existingRecipe = await tx.recipe.findUnique({ where: { id: recipeId } });
        if (!existingRecipe || (existingRecipe.authorId !== userId && !['ADMIN', 'ROOT'].includes(userRole))) {
          throw new Error("Unauthorized or Recipe not found.");
        }
    
        await tx.recipeIngredient.deleteMany({ where: { recipeId } });
        if (tx.recipeImage?.deleteMany) {
            await tx.recipeImage.deleteMany({ where: { recipeId } });
        }
    
        const mainImageUrl = data.imageUrl || (data.images?.find((img: any) => img.isMain)?.url) || data.images?.[0]?.url || null;

        const updated = await tx.recipe.update({
          where: { id: recipeId },
          data: {
            name: data.name,
            imageUrl: mainImageUrl,
            summary: data.summary || null,
            instructions: data.instructions,
            notes: data.notes || null,
            prepTime: Number(data.prepTime) || 0,
            cookTime: Number(data.cookTime) || 0,
            totalTime: (Number(data.prepTime) || 0) + (Number(data.cookTime) || 0),
            servings: Number(data.servings) || 1,
            method: data.method || null,
            nutrition: data.nutrition || {},
            sourceName: data.sourceName || null,
            sourceUrl: data.sourceUrl || null,
            visibility: data.visibility || existingRecipe.visibility,
            ...(data.visibility === 'HOUSEHOLD' && activeHouseholdId
              ? { household: { connect: { id: activeHouseholdId } } }
              : {}),
            category: { connect: { id: data.categoryId } },
            subcategory: data.subcategoryId ? { connect: { id: data.subcategoryId } } : { disconnect: true },
            tags: { set: data.tagIds?.map((id: string) => ({ id })) || [] },
            images: {
              create: (data.images || []).map((img: any, index: number) => ({
                url: img.url,
                isMain: img.isMain ?? (img.url === mainImageUrl || (index === 0 && !mainImageUrl)),
                order: img.order ?? index
              }))
            },
            ingredients: {
              create: data.ingredients.map((ing: any, index: number) => ({
                amount: Number(ing.amount),
                order: index,
                sectionName: ing.sectionName,
                isOptional: !!ing.isOptional,
                ingredient: { connect: { id: ing.ingredientId } },
                unit: { connect: { id: ing.unitId } },
                ...(ing.modifierId ? { modifier: { connect: { id: ing.modifierId } } } : {})
              }))
            }
          }
        });

        const finalVisibility = data.visibility || existingRecipe.visibility;
        if (activeHouseholdId) {
          if (finalVisibility === 'HOUSEHOLD' && existingRecipe.visibility !== 'HOUSEHOLD') {
            await logActivity(tx, activeHouseholdId, userId, 'RECIPE_SHARED', { recipeId: updated.id, recipeName: updated.name, slug: updated.slug });
          }
          if (finalVisibility === 'PRIVATE' && existingRecipe.visibility === 'HOUSEHOLD') {
            await logActivity(tx, activeHouseholdId, userId, 'RECIPE_PRIVATE', { recipeId: updated.id, recipeName: updated.name, slug: updated.slug });
          }
        }

        return updated;
      });
};

export const updateRecipeVisibility = async (
  recipeId: string,
  userId: string,
  userRole: string,
  visibility: string,
  activeHouseholdId: string
) => {
  if (!['PRIVATE', 'HOUSEHOLD'].includes(visibility)) {
    throw new Error('Visibility can only be set to PRIVATE or HOUSEHOLD here.');
  }

  const existingRecipe = await prisma.recipe.findUnique({
    where: { id: recipeId },
    select: { id: true, authorId: true, visibility: true, householdId: true }
  });

  if (!existingRecipe || (existingRecipe.authorId !== userId && !['ADMIN', 'ROOT'].includes(userRole))) {
    throw new Error('Unauthorized or Recipe not found.');
  }

  const data: any = { visibility };
  if (visibility === 'HOUSEHOLD') {
    data.householdId = activeHouseholdId;
  }

  const updated = await prisma.recipe.update({
    where: { id: recipeId },
    data,
    select: { id: true, slug: true, name: true, visibility: true, householdId: true }
  });

  if (visibility !== existingRecipe.visibility) {
    const householdForLog = visibility === 'HOUSEHOLD' ? activeHouseholdId : (existingRecipe.householdId || activeHouseholdId);
    if (householdForLog) {
      await logActivity(
        prisma,
        householdForLog,
        userId,
        visibility === 'HOUSEHOLD' ? 'RECIPE_SHARED' : 'RECIPE_PRIVATE',
        { recipeId: updated.id, recipeName: updated.name, slug: updated.slug }
      );
    }
  }

  return updated;
};

export const deleteRecipe = async (recipeId: string, userId: string, userRole: string) => {
    const recipe = await prisma.recipe.findUnique({ where: { id: recipeId }, select: { authorId: true } });
    if (!recipe || (recipe.authorId !== userId && !['ADMIN', 'ROOT'].includes(userRole))) throw new Error("Unauthorized");
    return await prisma.recipe.delete({ where: { id: recipeId } });
};

export const getMatches = async (
  userId?: string,
  activeHouseholdId?: string, 
  filters?: { 
    categoryId?: string; subcategoryId?: string; search?: string; tags?: string;
    includeIngredients?: string; excludeIngredients?: string; 
    favoritesOnly?: string; matchOnly?: string; showStaples?: string; allowSubstitutions?: string;
    scope?: 'all' | 'household' | 'mine';
    sort?: string;
    minRating?: string;
    maxTime?: string;
  },
  pagination?: { page: number, limit: number }
) => {
  const tagIds = filters?.tags ? filters.tags.split(',') : [];
  const includeIngIds = filters?.includeIngredients ? filters.includeIngredients.split(',') : [];
  const excludeIngIds = filters?.excludeIngredients ? filters.excludeIngredients.split(',') : [];
  
  const skip = pagination ? (pagination.page - 1) * pagination.limit : 0;
  const take = pagination?.limit || 12;

  const whereClause: any = { AND: [] };

  if (userId) {
      if (filters?.scope === 'mine') {
          whereClause.AND.push({ authorId: userId });
      } else if (filters?.scope === 'household' && activeHouseholdId) {
          whereClause.AND.push({
              householdId: activeHouseholdId,
              visibility: { in: ['HOUSEHOLD', 'PUBLIC'] }
          });
      } else {
          whereClause.AND.push({
              OR: [
                  { visibility: 'PUBLIC' },
                  { visibility: 'HOUSEHOLD', householdId: activeHouseholdId },
                  { authorId: userId }
              ]
          });
      }
  } else {
      whereClause.AND.push({ visibility: 'PUBLIC' });
  }

  if (filters?.categoryId) whereClause.AND.push({ categoryId: filters.categoryId });
  if (filters?.subcategoryId) whereClause.AND.push({ subcategoryId: filters.subcategoryId });
  if (filters?.search) whereClause.AND.push({ name: { contains: filters.search, mode: 'insensitive' } });
  if (filters?.favoritesOnly === 'true') whereClause.AND.push({ favorites: { some: { userId } } });

  if (tagIds.length > 0) tagIds.forEach(tagId => whereClause.AND.push({ tags: { some: { id: tagId } } }));
  if (includeIngIds.length > 0) includeIngIds.forEach(ingId => whereClause.AND.push({ ingredients: { some: { ingredientId: ingId } } }));
  if (excludeIngIds.length > 0) whereClause.AND.push({ NOT: { ingredients: { some: { ingredientId: { in: excludeIngIds } } } } });

  const finalWhere = whereClause.AND.length > 0 ? whereClause : {};

  const [allRecipes, context] = await Promise.all([
    prisma.recipe.findMany({
        where: finalWhere,
        include: userId ? recipeIncludes(userId) : fallbackIncludes,
    }),
    getUserHouseholdContext(activeHouseholdId)
  ]);

  const showStaplesBool = filters?.showStaples === 'true';
  const allowSubsBool = filters?.allowSubstitutions !== 'false';

  let mappedRecipes = allRecipes.map((recipe: any) =>
    mapRecipeToDto(recipe, context.pantryIds, context.pantrySubGroups, context.householdStapleIds, showStaplesBool, allowSubsBool)
  );

  // --- IN-MEMORY FILTERS ---
  if (filters?.matchOnly === 'true') {
      mappedRecipes = mappedRecipes.filter((r: any) => r.matchPercentage === 100);
  }

  if (filters?.minRating) {
      const min = parseFloat(filters.minRating);
      mappedRecipes = mappedRecipes.filter((r: any) => r.avgRating >= min);
  }

  if (filters?.maxTime) {
      const max = parseInt(filters.maxTime);
      if (!isNaN(max)) {
          // If total time is 0/null, assume it's unlisted and exclude it if user specifically wants under X minutes. 
          mappedRecipes = mappedRecipes.filter((r: any) => r.totalTime > 0 && r.totalTime <= max);
      }
  }

  // --- SORTING ---
  mappedRecipes.sort((a: any, b: any) => {
      // 1. Best Match (Prioritize what they can cook)
      if (filters?.sort === 'match' && userId) {
          if (b.matchPercentage !== a.matchPercentage) return b.matchPercentage - a.matchPercentage;
          // Fallback to alphabetical if match % is tied
          return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      }

      // 2. Rating Sorts
      if (filters?.sort === 'rating_desc') {
          if (b.avgRating !== a.avgRating) return b.avgRating - a.avgRating;
          // Fallback to match percentage if ratings are tied
          return userId ? (b.matchPercentage - a.matchPercentage) : a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      }
      if (filters?.sort === 'rating_asc') {
          if (b.avgRating !== a.avgRating) return a.avgRating - b.avgRating;
          return userId ? (b.matchPercentage - a.matchPercentage) : a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      }

      // 3. Alphabetical Sorts (asc / desc)
      const sortDirection = filters?.sort === 'desc' ? -1 : 1;
      const nameCompare = a.name.toLowerCase().localeCompare(b.name.toLowerCase()) * sortDirection;
      
      if (nameCompare !== 0) return nameCompare;
      
      // Ultimate fallback
      return userId ? (b.matchPercentage - a.matchPercentage) : 0;
  });

  const totalCount = mappedRecipes.length;
  const paginatedRecipes = mappedRecipes.slice(skip, skip + take);
  
  return { recipes: paginatedRecipes, totalCount, hasMore: skip + take < totalCount };
};

export const getRecipeBySlug = async (slug: string, userId?: string, activeHouseholdId?: string) => {
  const [recipe, context] = await Promise.all([
    prisma.recipe.findUnique({
      where: { slug },
      include: {
        ingredients: { orderBy: { order: 'asc' }, include: { ingredient: true, unit: true, modifier: true } },
        category: true, subcategory: true, tags: true, author: userProfileSelect,
        images: { orderBy: { order: 'asc' } },
        comments: { include: { user: userProfileSelect, images: { orderBy: { order: 'asc' as const } } }, orderBy: { createdAt: 'desc' } },
        favorites: { where: { userId } }
      }
    }),
    getUserHouseholdContext(activeHouseholdId)
  ]);

  if (!recipe) return null;

  if (recipe.visibility === 'PRIVATE' && recipe.authorId !== userId) return null;
  if (recipe.visibility === 'HOUSEHOLD' && recipe.householdId !== activeHouseholdId && recipe.authorId !== userId) return null;

  const baseRecipe = mapRecipeToDto(recipe, context.pantryIds, context.pantrySubGroups, context.householdStapleIds);

  if (!baseRecipe) return null;

  // Parse and hydrate linked recipes via [[recipe:slug]] syntax
  const linkRegex = /\[\[recipe:([a-zA-Z0-9-]+)\]\]/g;
  const matches = [...(baseRecipe.instructions?.matchAll(linkRegex) || [])];
  const linkedSlugs = matches.map(m => m[1]);

  const finalRecipe = baseRecipe as typeof baseRecipe & { linkedRecipes?: any[] };

  if (linkedSlugs.length > 0) {
    const linkedRecipes = await prisma.recipe.findMany({
      where: { slug: { in: linkedSlugs } },
      include: fallbackIncludes
    });
    finalRecipe.linkedRecipes = linkedRecipes.map((lr: any) =>
      mapRecipeToDto(lr, context.pantryIds, context.pantrySubGroups, context.householdStapleIds)
    );
  }

  return finalRecipe;
};

export const getFavoriteRecipes = async (userId: string, activeHouseholdId?: string) => {
  const [recipes, context] = await Promise.all([
    prisma.recipe.findMany({
      where: { favorites: { some: { userId } } },
      include: cookbookRecipeIncludes(userId),
      orderBy: { createdAt: 'desc' }
    }),
    getUserHouseholdContext(activeHouseholdId)
  ]);

  return recipes.map((recipe: any) => mapRecipeToDto(recipe, context.pantryIds, context.pantrySubGroups, context.householdStapleIds));
};

export const getAuthoredRecipes = async (userId: string, activeHouseholdId?: string) => {
  const [recipes, context] = await Promise.all([
    prisma.recipe.findMany({
      where: { authorId: userId },
      include: cookbookRecipeIncludes(userId),
      orderBy: { createdAt: 'desc' }
    }),
    getUserHouseholdContext(activeHouseholdId)
  ]);

  return recipes.map((recipe: any) => mapRecipeToDto(recipe, context.pantryIds, context.pantrySubGroups, context.householdStapleIds));
};

export const toggleRecipeFavorite = async (userId: string, recipeSlug: string) => {
    const recipe = await prisma.recipe.findUnique({ where: { slug: recipeSlug }, select: { id: true } });
    if (!recipe) throw new Error('Recipe not found');

    const existingFavorite = await prisma.favorite.findUnique({
      where: { userId_recipeId: { userId, recipeId: recipe.id } },
    });

    if (existingFavorite) {
      await prisma.favorite.delete({
        where: { userId_recipeId: { userId, recipeId: recipe.id } },
      });
      return { favorited: false };
    } else {
      await prisma.favorite.create({
        data: {
          userId,
          recipeId: recipe.id
        },
      });
      return { favorited: true };
    }
  };
