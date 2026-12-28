import { prisma } from '../config/db.js';
import crypto from 'crypto';
import { logActivity } from './activityService.js';

export { getHouseholdActivity } from './activityService.js';

// Product constraint: a household holds at most this many members.
export const MAX_HOUSEHOLD_SIZE = 6;

// --- Safe Removal & Ownership Transfer ---
const safelyRemoveUserFromHousehold = async (tx: any, userId: string, householdId: string) => {
    const memberRecord = await tx.householdMember.findUnique({
        where: { userId_householdId: { userId, householdId } }
    });

    if (!memberRecord) return;

    if (memberRecord.role === 'OWNER') {
        const nextMember = await tx.householdMember.findFirst({
            where: { householdId, userId: { not: userId } },
            orderBy: { joinedAt: 'asc' } // [FIX] Changed from createdAt to joinedAt
        });

        if (nextMember) {
            await tx.householdMember.update({
                where: { userId_householdId: { userId: nextMember.userId, householdId } },
                data: { role: 'OWNER' }
            });
        } else {
            await tx.household.delete({ where: { id: householdId } });
            return; 
        }
    }
    
    await tx.householdMember.delete({
        where: { userId_householdId: { userId, householdId } }
    });
};

// --- Migrate User Content to New Household ---
const migrateUserContent = async (tx: any, userId: string, newHouseholdId: string) => {
    // Move all recipes authored by this user
    await tx.recipe.updateMany({
        where: { authorId: userId },
        data: { householdId: newHouseholdId }
    });
};

const assignFallbackHousehold = async (tx: any, user: any) => {
    const newHousehold = await tx.household.create({
        data: { name: `${user.firstName || 'Personal'} Household` }
    });
    await tx.householdMember.create({
        data: { userId: user.id, householdId: newHousehold.id, role: 'OWNER' }
    });
    await tx.user.update({
        where: { id: user.id },
        data: { activeHouseholdId: newHousehold.id }
    });
    return newHousehold;
};

export const getHouseholdDetails = async (householdId: string) => {
    return await prisma.household.findUnique({
        where: { id: householdId },
        include: {
            members: {
                include: { user: { select: { id: true, firstName: true, lastName: true, alias: true, email: true } } }
            },
            invites: { where: { status: 'PENDING' } }
        }
    });
};

export const getMyHouseholds = async (userId: string) => {
    return await prisma.householdMember.findMany({
        where: { userId },
        include: { household: { select: { id: true, name: true } } },
        orderBy: { joinedAt: 'asc' }
    });
};

export const createHousehold = async (userId: string, rawName: string) => {
    const name = (rawName || '').trim();
    if (!name) throw new Error('Household name is required.');
    if (name.length > 60) throw new Error('Household name must be 60 characters or fewer.');

    return await prisma.$transaction(async (tx) => {
        const household = await tx.household.create({
            data: { name }
        });

        await tx.householdMember.create({
            data: { userId, householdId: household.id, role: 'OWNER' }
        });

        await logActivity(tx, household.id, userId, 'HOUSEHOLD_CREATED', { name });

        return household;
    });
};

export const toggleMemberRole = async (ownerId: string, householdId: string, targetUserId: string) => {
    return await prisma.$transaction(async (tx) => {
        // Verify the requester is the OWNER of this household
        const owner = await tx.householdMember.findUnique({
            where: { userId_householdId: { userId: ownerId, householdId } }
        });

        if (!owner || owner.role !== 'OWNER') {
            throw new Error("Unauthorized. Only the owner can change roles.");
        }

        // Find the target user's membership record
        const targetMember = await tx.householdMember.findUnique({
            where: { userId_householdId: { userId: targetUserId, householdId } },
            include: { user: { select: { id: true, alias: true, firstName: true, email: true } } }
        });

        if (!targetMember) throw new Error("Target user is not in this household");
        if (targetMember.role === 'OWNER') throw new Error("Cannot change the role of the household owner.");

        // Toggle their role strictly on the HouseholdMember record
        await tx.householdMember.update({
            where: { userId_householdId: { userId: targetUserId, householdId } },
            data: { role: targetMember.role === 'MEMBER' ? 'ADMIN' : 'MEMBER' }
        });

        await logActivity(tx, householdId, ownerId, 'ROLE_CHANGED', {
            targetUserId,
            targetName: targetMember.user?.alias || targetUserId,
            role: targetMember.role === 'MEMBER' ? 'ADMIN' : 'MEMBER'
        });

        return true;
    });
};

export const createInvite = async (householdId: string, email: string, actorId: string) => {
    if (!email || !email.trim()) throw new Error("An email address is required to send an invitation.");

    // Normalize on write so lookups and storage are consistent regardless of input casing
    const normalizedEmail = email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUser) {
        const isMember = await prisma.householdMember.findUnique({
            where: { userId_householdId: { userId: existingUser.id, householdId } }
        });
        if (isMember) throw new Error("User is already in this household.");
    }

    // Capacity guard: block new invites once the household is full
    const memberCount = await prisma.householdMember.count({ where: { householdId } });
    if (memberCount >= MAX_HOUSEHOLD_SIZE) {
        throw new Error(`This household is full (maximum ${MAX_HOUSEHOLD_SIZE} members).`);
    }

    // Deduplication check (case-insensitive so legacy mixed-case invites are still caught)
    const existingInvite = await prisma.householdInvite.findFirst({
        where: {
            householdId,
            email: { equals: normalizedEmail, mode: 'insensitive' },
            status: 'PENDING',
            expiresAt: { gt: new Date() }
        }
    });
    if (existingInvite) return existingInvite; 

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    // Save with the mandatory email
    const invite = await prisma.householdInvite.create({
        data: { householdId, email: normalizedEmail, token, expiresAt, status: 'PENDING' }
    });

    await logActivity(prisma, householdId, actorId, 'INVITE_SENT', { email: normalizedEmail });
    return invite;
};

export const acceptInvite = async (userId: string, token: string) => {
    return await prisma.$transaction(async (tx) => {
        const invite = await tx.householdInvite.findUnique({ where: { token } });
        
        if (!invite) throw new Error("Invalid invitation token.");
        if (invite.status !== 'PENDING') throw new Error("Invitation has already been used or revoked.");
        if (invite.expiresAt < new Date()) throw new Error("Invitation has expired.");

        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user) throw new Error("User not found.");

        // Verify the logged-in user matches the invited email (case-insensitive)
        if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
            throw new Error(`This invitation was sent to ${invite.email}. Please log in with that account.`);
        }

        // Joining is additive: the user keeps existing household memberships and content.
        // If they are already a member of the invited household, just consume the invite and switch to it.
        const existingMembership = await tx.householdMember.findUnique({
            where: { userId_householdId: { userId, householdId: invite.householdId } }
        });

        if (existingMembership) {
            await tx.householdInvite.update({
                where: { id: invite.id },
                data: { status: 'ACCEPTED' }
            });

            await tx.user.update({
                where: { id: userId },
                data: { activeHouseholdId: invite.householdId }
            });

            return { householdId: invite.householdId };
        }

        // Capacity guard: joining adds a member, so block when the household is full
        const memberCount = await tx.householdMember.count({ where: { householdId: invite.householdId } });
        if (memberCount >= MAX_HOUSEHOLD_SIZE) {
            throw new Error(`This household is full (maximum ${MAX_HOUSEHOLD_SIZE} members).`);
        }

        await tx.householdMember.create({
            data: { userId, householdId: invite.householdId, role: 'MEMBER' }
        });

        await logActivity(tx, invite.householdId, userId, 'MEMBER_JOINED', {});

        await tx.householdInvite.update({
            where: { id: invite.id },
            data: { status: 'ACCEPTED' }
        });

        await tx.user.update({
            where: { id: userId },
            data: { activeHouseholdId: invite.householdId }
        });

        return { householdId: invite.householdId };
    });
};

export const revokeInvite = async (adminId: string, householdId: string, inviteId: string) => {
    const admin = await prisma.householdMember.findUnique({
        where: { userId_householdId: { userId: adminId, householdId } }
    });

    if (!admin || (admin.role !== 'OWNER' && admin.role !== 'ADMIN')) {
        throw new Error("Only Admins and Owners can revoke invites.");
    }

    return await prisma.householdInvite.delete({
        where: { id: inviteId }
    });
};

export const updateHouseholdName = async (householdId: string, userId: string, newName: string) => {
    const member = await prisma.householdMember.findUnique({
        where: { userId_householdId: { userId, householdId } }
    });

    if (!member || (member.role !== 'OWNER' && member.role !== 'ADMIN')) {
        throw new Error("Only an Owner or Admin can change the household name.");
    }

    const updated = await prisma.household.update({
        where: { id: householdId },
        data: { name: newName }
    });

    await logActivity(prisma, householdId, userId, 'HOUSEHOLD_RENAMED', { name: newName });
    return updated;
};

export const leaveHousehold = async (userId: string, householdId: string) => {
    return await prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user) throw new Error("User not found");

        const memberCount = await tx.householdMember.count({ where: { householdId } });
        if (memberCount <= 1) {
            throw new Error("You cannot leave a household if you are the only member. (Invite someone else, or join a new household).");
        }

        await safelyRemoveUserFromHousehold(tx, userId, householdId);
        await logActivity(tx, householdId, userId, 'MEMBER_LEFT', {});
        const fallback = await assignFallbackHousehold(tx, user);

        await migrateUserContent(tx, userId, fallback.id);
        
        return { newHouseholdId: fallback.id };
    });
};

export const removeMember = async (adminId: string, householdId: string, targetUserId: string) => {
    return await prisma.$transaction(async (tx) => {
        const admin = await tx.householdMember.findUnique({
            where: { userId_householdId: { userId: adminId, householdId } }
        });

        if (!admin || (admin.role !== 'OWNER' && admin.role !== 'ADMIN')) {
            throw new Error("Unauthorized.");
        }

        const targetUser = await tx.user.findUnique({ where: { id: targetUserId } });
        if (!targetUser) throw new Error("Target user not found");

        await safelyRemoveUserFromHousehold(tx, targetUserId, householdId);
        await logActivity(tx, householdId, adminId, 'MEMBER_REMOVED', {
            targetUserId,
            targetName: targetUser.alias || targetUser.firstName || targetUser.email
        });
        const fallback = await assignFallbackHousehold(tx, targetUser);

        await migrateUserContent(tx, targetUserId, fallback.id);

        return true;
    });
};

export const getUserInboundInvites = async (email: string) => {
    return await prisma.householdInvite.findMany({
        // Case-insensitive so legacy mixed-case pending invites still show up
        where: { email: { equals: email, mode: 'insensitive' }, status: 'PENDING', expiresAt: { gt: new Date() } },
        include: { household: { select: { name: true } } }
    });
};

export const rejectInvite = async (inviteId: string, email: string) => {
    const invite = await prisma.householdInvite.findUnique({ where: { id: inviteId } });
    if (!invite || invite.email.toLowerCase() !== email.toLowerCase()) throw new Error("Unauthorized");

    return await prisma.householdInvite.update({
        where: { id: inviteId },
        data: { status: 'REJECTED' }
    });
};

export const getHouseholdStaples = async (householdId: string) => {
    // Return a flat array of string IDs
    const staples = await prisma.householdStaple.findMany({
        where: { householdId },
        select: { ingredientId: true }
    });
    return staples.map(s => s.ingredientId);
};

export const toggleHouseholdStaple = async (householdId: string, ingredientId: string, actorId: string) => {
    // Fetch ingredient name once for activity metadata
    const ingredient = await prisma.ingredient.findUnique({ where: { id: ingredientId }, select: { name: true } });
    const meta = { ingredientId, ingredientName: ingredient?.name || 'Ingredient' };

    // Check if the staple already exists
    const existing = await prisma.householdStaple.findUnique({
        where: {
            householdId_ingredientId: { householdId, ingredientId }
        }
    });

    if (existing) {
        await prisma.householdStaple.delete({
            where: { id: existing.id }
        });
        await logActivity(prisma, householdId, actorId, 'STAPLE_REMOVED', meta);
        return { added: false };
    } else {
        await prisma.householdStaple.create({
            data: { householdId, ingredientId }
        });
        await logActivity(prisma, householdId, actorId, 'STAPLE_ADDED', meta);
        return { added: true };
    }
};
