import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as householdService from '../householdService.js';
import { prisma } from '../../config/db.js';

// --- MOCK DEFINITIONS --- //
vi.mock('../../config/db.js', () => ({
  prisma: {
    $transaction: vi.fn(async (cb) => cb(prisma)),
    user: { findUnique: vi.fn(), update: vi.fn() },
    household: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    householdMember: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), count: vi.fn() },
    householdInvite: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    recipe: { updateMany: vi.fn() },
    householdActivity: { create: vi.fn(), findMany: vi.fn() },
    ingredient: { findUnique: vi.fn() },
    householdStaple: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() }
  }
}));

// --- HELPERS --- //
const futureDate = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const pastDate = () => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

const mockInvite = (overrides: any = {}) => ({
  id: 'invite-1',
  token: 'tok-123',
  householdId: 'house-new',
  email: 'bob@example.com',
  status: 'PENDING',
  expiresAt: futureDate(),
  ...overrides
});

const mockUser = (overrides: any = {}) => ({
  id: 'user-1',
  email: 'bob@example.com',
  firstName: 'Bob',
  activeHouseholdId: 'house-old',
  ...overrides
});

describe('Household Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('acceptInvite', () => {
    it('joins the invited household additively without leaving the current one (B2)', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null); // not already a member
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      const result = await householdService.acceptInvite('user-1', 'tok-123');

      expect(result).toEqual({ householdId: 'house-new' });
      expect(prisma.householdMember.create).toHaveBeenCalledWith({
        data: { userId: 'user-1', householdId: 'house-new', role: 'MEMBER' }
      });
      expect(prisma.householdInvite.update).toHaveBeenCalledWith({
        where: { id: 'invite-1' },
        data: { status: 'ACCEPTED' }
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { activeHouseholdId: 'house-new' }
      });
    });

    it('does not remove the user from their previous household or delete it (B2)', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser({ activeHouseholdId: 'house-old' }) as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      await householdService.acceptInvite('user-1', 'tok-123');

      // No membership removal and no household deletion for the old household
      expect(prisma.householdMember.delete).not.toHaveBeenCalled();
      expect(prisma.household.delete).not.toHaveBeenCalled();
      // The only membership lookup targets the INVITED household, not the old one
      expect(prisma.householdMember.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.householdMember.findUnique).toHaveBeenCalledWith({
        where: { userId_householdId: { userId: 'user-1', householdId: 'house-new' } }
      });
    });

    it('does not migrate recipes or favorites on join (B2)', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      await householdService.acceptInvite('user-1', 'tok-123');

      expect(prisma.recipe.updateMany).not.toHaveBeenCalled();
    });

    it('matches the invited email case-insensitively', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite({ email: 'Bob@Example.COM' }) as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser({ email: 'bob@example.com' }) as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      const result = await householdService.acceptInvite('user-1', 'tok-123');

      expect(result).toEqual({ householdId: 'house-new' });
    });

    it('throws if the logged-in email does not match the invite', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite({ email: 'alice@example.com' }) as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser({ email: 'bob@example.com' }) as any);

      await expect(householdService.acceptInvite('user-1', 'tok-123'))
        .rejects.toThrow('Please log in with that account');
    });

    it('throws on an invalid token', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(null);

      await expect(householdService.acceptInvite('user-1', 'nope'))
        .rejects.toThrow('Invalid invitation token.');
    });

    it('throws if the invite was already used or revoked', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite({ status: 'ACCEPTED' }) as any);

      await expect(householdService.acceptInvite('user-1', 'tok-123'))
        .rejects.toThrow('already been used or revoked');
    });

    it('throws if the invite has expired', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite({ expiresAt: pastDate() }) as any);

      await expect(householdService.acceptInvite('user-1', 'tok-123'))
        .rejects.toThrow('expired');
    });

    it('throws if the user no longer exists', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

      await expect(householdService.acceptInvite('user-1', 'tok-123'))
        .rejects.toThrow('User not found.');
    });

    it('re-consuming an invite for an existing membership switches household without a duplicate member', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({
        id: 'mem-1', userId: 'user-1', householdId: 'house-new', role: 'MEMBER'
      } as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      const result = await householdService.acceptInvite('user-1', 'tok-123');

      expect(result).toEqual({ householdId: 'house-new' });
      expect(prisma.householdMember.create).not.toHaveBeenCalled();
      expect(prisma.householdInvite.update).toHaveBeenCalledWith({
        where: { id: 'invite-1' },
        data: { status: 'ACCEPTED' }
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { activeHouseholdId: 'house-new' }
      });
    });

    it('throws and does not create a membership when the invited household is full (capacity guard)', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(6);

      await expect(householdService.acceptInvite('user-1', 'tok-123'))
        .rejects.toThrow('household is full');
      expect(prisma.householdMember.create).not.toHaveBeenCalled();
    });

    it('allows joining when the invited household has room (capacity guard)', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(5);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      const result = await householdService.acceptInvite('user-1', 'tok-123');

      expect(result).toEqual({ householdId: 'house-new' });
      expect(prisma.householdMember.create).toHaveBeenCalledTimes(1);
    });

    it('skips the capacity check when re-consuming an invite for an existing member', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({ id: 'mem-1' } as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      const result = await householdService.acceptInvite('user-1', 'tok-123');

      expect(result).toEqual({ householdId: 'house-new' });
      expect(prisma.householdMember.count).not.toHaveBeenCalled();
    });

    it('logs MEMBER_JOINED for a new membership', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(5);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      await householdService.acceptInvite('user-1', 'tok-123');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-new',
          actorId: 'user-1',
          type: 'MEMBER_JOINED'
        })
      });
    });

    it('does not log MEMBER_JOINED when re-consuming an invite for an existing member', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(mockInvite() as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({ id: 'mem-1' } as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);

      await householdService.acceptInvite('user-1', 'tok-123');

      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });
  });

  describe('createInvite', () => {
    it('normalizes the email to lowercase on write (B4)', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdInvite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.householdInvite.create).mockResolvedValue({ id: 'inv-1' } as any);

      await householdService.createInvite('house-1', '  Bob@Example.COM ', 'user-1');

      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: 'bob@example.com' } });
      expect(prisma.householdInvite.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ householdId: 'house-1', email: 'bob@example.com', status: 'PENDING' })
      });
    });

    it('throws if the user is already a member of the household', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'user-1', email: 'bob@example.com' } as any);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({ id: 'mem-1' } as any);

      await expect(householdService.createInvite('house-1', 'bob@example.com', 'user-1'))
        .rejects.toThrow('already in this household');
    });

    it('returns the existing pending invite instead of creating a duplicate (case-insensitive dedup)', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      const existing = mockInvite({ id: 'inv-old', email: 'bob@example.com', expiresAt: futureDate() });
      vi.mocked(prisma.householdInvite.findFirst).mockResolvedValue(existing as any);

      const result = await householdService.createInvite('house-1', 'Bob@Example.com', 'user-1');

      expect(result).toEqual(existing);
      expect(prisma.householdInvite.findFirst).toHaveBeenCalledWith({
        where: expect.objectContaining({
          householdId: 'house-1',
          email: { equals: 'bob@example.com', mode: 'insensitive' },
          status: 'PENDING'
        })
      });
      expect(prisma.householdInvite.create).not.toHaveBeenCalled();
    });

    it('throws when the email is missing or blank', async () => {
      await expect(householdService.createInvite('house-1', '', 'user-1'))
        .rejects.toThrow('email address is required');
      await expect(householdService.createInvite('house-1', '   ', 'user-1'))
        .rejects.toThrow('email address is required');
    });

    it('throws when the household is already at max capacity (capacity guard)', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(6);

      await expect(householdService.createInvite('house-1', 'bob@example.com', 'user-1'))
        .rejects.toThrow('household is full');
      expect(prisma.householdInvite.create).not.toHaveBeenCalled();
    });

    it('allows inviting when the household has room (capacity guard)', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(5);
      vi.mocked(prisma.householdInvite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.householdInvite.create).mockResolvedValue({ id: 'inv-1' } as any);

      await householdService.createInvite('house-1', 'bob@example.com', 'user-1');

      expect(prisma.householdInvite.create).toHaveBeenCalledTimes(1);
    });

    it('creates a new invite with a 32-byte hex token and a 7-day expiry', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdInvite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.householdInvite.create).mockResolvedValue({ id: 'inv-1' } as any);

      await householdService.createInvite('house-1', 'bob@example.com', 'user-1');

      const createCall = vi.mocked(prisma.householdInvite.create).mock.calls[0][0] as any;
      expect(createCall.data.token).toMatch(/^[a-f0-9]{64}$/);
      expect(createCall.data.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60 * 1000);
    });

    it('logs INVITE_SENT with the normalized email when a new invite is created', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdInvite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.householdInvite.create).mockResolvedValue({ id: 'inv-1' } as any);

      await householdService.createInvite('house-1', '  Bob@Example.COM ', 'user-1');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'INVITE_SENT',
          metadata: { email: 'bob@example.com' }
        })
      });
    });

    it('does not log INVITE_SENT when an existing pending invite is returned', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
      const existing = mockInvite({ id: 'inv-old', email: 'bob@example.com', expiresAt: futureDate() });
      vi.mocked(prisma.householdInvite.findFirst).mockResolvedValue(existing as any);

      const result = await householdService.createInvite('house-1', 'bob@example.com', 'user-1');

      expect(result).toEqual(existing);
      expect(prisma.householdInvite.create).not.toHaveBeenCalled();
      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });
  });

  describe('getUserInboundInvites', () => {
    it('queries pending unexpired invites case-insensitively (B4)', async () => {
      vi.mocked(prisma.householdInvite.findMany).mockResolvedValue([] as any);

      await householdService.getUserInboundInvites('Bob@Example.com');

      expect(prisma.householdInvite.findMany).toHaveBeenCalledWith({
        where: {
          email: { equals: 'Bob@Example.com', mode: 'insensitive' },
          status: 'PENDING',
          expiresAt: { gt: expect.any(Date) }
        },
        include: { household: { select: { name: true } } }
      });
    });
  });

  describe('rejectInvite', () => {
    it('rejects an invite whose stored email differs only by case (B4)', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue({ id: 'inv-1', email: 'Bob@Example.com' } as any);
      vi.mocked(prisma.householdInvite.update).mockResolvedValue({ id: 'inv-1', status: 'REJECTED' } as any);

      await householdService.rejectInvite('inv-1', 'bob@example.com');

      expect(prisma.householdInvite.update).toHaveBeenCalledWith({
        where: { id: 'inv-1' },
        data: { status: 'REJECTED' }
      });
    });

    it('throws Unauthorized on email mismatch', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue({ id: 'inv-1', email: 'alice@example.com' } as any);

      await expect(householdService.rejectInvite('inv-1', 'bob@example.com'))
        .rejects.toThrow('Unauthorized');
    });

    it('throws Unauthorized when the invite does not exist', async () => {
      vi.mocked(prisma.householdInvite.findUnique).mockResolvedValue(null);

      await expect(householdService.rejectInvite('inv-1', 'bob@example.com'))
        .rejects.toThrow('Unauthorized');
    });
  });

  describe('getMyHouseholds', () => {
    it('returns memberships with household name and role, ordered by joinedAt', async () => {
      const memberships = [
        { userId: 'user-1', householdId: 'house-1', role: 'OWNER', joinedAt: new Date(), household: { id: 'house-1', name: 'Personal Household' } },
        { userId: 'user-1', householdId: 'house-2', role: 'MEMBER', joinedAt: new Date(), household: { id: 'house-2', name: 'Family' } }
      ];
      vi.mocked(prisma.householdMember.findMany).mockResolvedValue(memberships as any);

      const result = await householdService.getMyHouseholds('user-1');

      expect(prisma.householdMember.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        include: { household: { select: { id: true, name: true } } },
        orderBy: { joinedAt: 'asc' }
      });
      expect(result).toEqual(memberships);
    });

    it('returns an empty list for a user without memberships', async () => {
      vi.mocked(prisma.householdMember.findMany).mockResolvedValue([] as any);

      const result = await householdService.getMyHouseholds('user-1');

      expect(result).toEqual([]);
    });
  });

  describe('createHousehold', () => {
    it('creates a household and an OWNER membership in a transaction and returns the household', async () => {
      const created = { id: 'house-new', name: 'Beach House' };
      vi.mocked(prisma.household.create).mockResolvedValue(created as any);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);

      const result = await householdService.createHousehold('user-1', '  Beach House  ');

      expect(prisma.household.create).toHaveBeenCalledWith({ data: { name: 'Beach House' } });
      expect(prisma.householdMember.create).toHaveBeenCalledWith({
        data: { userId: 'user-1', householdId: 'house-new', role: 'OWNER' }
      });
      expect(result).toEqual(created);
    });

    it('rejects blank or whitespace-only names', async () => {
      await expect(householdService.createHousehold('user-1', '')).rejects.toThrow('Household name is required.');
      await expect(householdService.createHousehold('user-1', '   ')).rejects.toThrow('Household name is required.');
      expect(prisma.household.create).not.toHaveBeenCalled();
    });

    it('rejects names longer than 60 characters', async () => {
      await expect(householdService.createHousehold('user-1', 'a'.repeat(61))).rejects.toThrow('Household name must be 60 characters or fewer.');
      expect(prisma.household.create).not.toHaveBeenCalled();
    });

    it('does not call user.update (no active-household side effect)', async () => {
      vi.mocked(prisma.household.create).mockResolvedValue({ id: 'house-new', name: 'X' } as any);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);

      await householdService.createHousehold('user-1', 'X');

      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('logs HOUSEHOLD_CREATED with the trimmed name and creator as actor', async () => {
      vi.mocked(prisma.household.create).mockResolvedValue({ id: 'house-new', name: 'Beach House' } as any);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);

      await householdService.createHousehold('user-1', '  Beach House  ');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-new',
          actorId: 'user-1',
          type: 'HOUSEHOLD_CREATED',
          metadata: { name: 'Beach House' }
        })
      });
    });
  });

  describe('leaveHousehold (regression: content migration must survive the B2 change)', () => {
    it('still migrates recipes to the fallback household', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser({ activeHouseholdId: 'house-1' }) as any);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(2);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({
        id: 'mem-1', userId: 'user-1', householdId: 'house-1', role: 'MEMBER'
      } as any);
      vi.mocked(prisma.householdMember.delete).mockResolvedValue({} as any);
      vi.mocked(prisma.household.create).mockResolvedValue({ id: 'house-fallback' } as any);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);
      vi.mocked(prisma.recipe.updateMany).mockResolvedValue({} as any);

      const result = await householdService.leaveHousehold('user-1', 'house-1');

      expect(result).toEqual({ newHouseholdId: 'house-fallback' });
      expect(prisma.recipe.updateMany).toHaveBeenCalledWith({
        where: { authorId: 'user-1' },
        data: { householdId: 'house-fallback' }
      });
    });

    it('prevents the last remaining member from leaving', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser() as any);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(1);

      await expect(householdService.leaveHousehold('user-1', 'house-1'))
        .rejects.toThrow('only member');
    });

    it('logs MEMBER_LEFT with the leaving user as actor', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser({ activeHouseholdId: 'house-1' }) as any);
      vi.mocked(prisma.householdMember.count).mockResolvedValue(2);
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({
        id: 'mem-1', userId: 'user-1', householdId: 'house-1', role: 'MEMBER'
      } as any);
      vi.mocked(prisma.householdMember.delete).mockResolvedValue({} as any);
      vi.mocked(prisma.household.create).mockResolvedValue({ id: 'house-fallback' } as any);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);
      vi.mocked(prisma.recipe.updateMany).mockResolvedValue({} as any);

      await householdService.leaveHousehold('user-1', 'house-1');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'MEMBER_LEFT'
        })
      });
    });
  });

  describe('toggleMemberRole', () => {
    it('toggles MEMBER to ADMIN and logs ROLE_CHANGED with target metadata', async () => {
      vi.mocked(prisma.householdMember.findUnique)
        .mockResolvedValueOnce({ id: 'mem-owner', role: 'OWNER' } as any)
        .mockResolvedValueOnce({
          id: 'mem-target', userId: 'user-2', householdId: 'house-1', role: 'MEMBER',
          user: { id: 'user-2', alias: 'bobby', firstName: 'Bob', email: 'bob@example.com' }
        } as any);
      vi.mocked(prisma.householdMember.update).mockResolvedValue({} as any);

      const result = await householdService.toggleMemberRole('user-1', 'house-1', 'user-2');

      expect(result).toBe(true);
      expect(prisma.householdMember.update).toHaveBeenCalledWith({
        where: { userId_householdId: { userId: 'user-2', householdId: 'house-1' } },
        data: { role: 'ADMIN' }
      });
      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'ROLE_CHANGED',
          metadata: { targetUserId: 'user-2', targetName: 'bobby', role: 'ADMIN' }
        })
      });
    });

    it('throws when the target is the owner and logs nothing', async () => {
      vi.mocked(prisma.householdMember.findUnique)
        .mockResolvedValueOnce({ id: 'mem-owner', role: 'OWNER' } as any)
        .mockResolvedValueOnce({ id: 'mem-target', role: 'OWNER' } as any);

      await expect(householdService.toggleMemberRole('user-1', 'house-1', 'user-2'))
        .rejects.toThrow('Cannot change the role of the household owner.');
      expect(prisma.householdMember.update).not.toHaveBeenCalled();
      expect(prisma.householdActivity.create).not.toHaveBeenCalled();
    });
  });

  describe('removeMember', () => {
    it('removes the member, migrates content, and logs MEMBER_REMOVED', async () => {
      vi.mocked(prisma.householdMember.findUnique)
        .mockResolvedValueOnce({ id: 'mem-admin', role: 'OWNER' } as any)
        .mockResolvedValueOnce({ id: 'mem-target', role: 'MEMBER' } as any);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-2', alias: 'bobby', firstName: 'Bob', email: 'bob@example.com'
      } as any);
      vi.mocked(prisma.householdMember.delete).mockResolvedValue({} as any);
      vi.mocked(prisma.household.create).mockResolvedValue({ id: 'house-fallback' } as any);
      vi.mocked(prisma.householdMember.create).mockResolvedValue({} as any);
      vi.mocked(prisma.user.update).mockResolvedValue({} as any);
      vi.mocked(prisma.recipe.updateMany).mockResolvedValue({} as any);

      const result = await householdService.removeMember('user-1', 'house-1', 'user-2');

      expect(result).toBe(true);
      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'MEMBER_REMOVED',
          metadata: { targetUserId: 'user-2', targetName: 'bobby' }
        })
      });
      expect(prisma.recipe.updateMany).toHaveBeenCalledWith({
        where: { authorId: 'user-2' },
        data: { householdId: 'house-fallback' }
      });
    });
  });

  describe('updateHouseholdName', () => {
    it('renames the household and logs HOUSEHOLD_RENAMED', async () => {
      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({ id: 'mem-1', role: 'OWNER' } as any);
      vi.mocked(prisma.household.update).mockResolvedValue({ id: 'house-1', name: 'New Name' } as any);

      await householdService.updateHouseholdName('house-1', 'user-1', 'New Name');

      expect(prisma.household.update).toHaveBeenCalledWith({
        where: { id: 'house-1' },
        data: { name: 'New Name' }
      });
      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'HOUSEHOLD_RENAMED',
          metadata: { name: 'New Name' }
        })
      });
    });
  });

  describe('toggleHouseholdStaple', () => {
    it('adds a staple and logs STAPLE_ADDED with the ingredient name', async () => {
      vi.mocked(prisma.ingredient.findUnique).mockResolvedValue({ name: 'Milk' } as any);
      vi.mocked(prisma.householdStaple.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdStaple.create).mockResolvedValue({} as any);

      const result = await householdService.toggleHouseholdStaple('house-1', 'ing-1', 'user-1');

      expect(result).toEqual({ added: true });
      expect(prisma.householdStaple.create).toHaveBeenCalledWith({
        data: { householdId: 'house-1', ingredientId: 'ing-1' }
      });
      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'STAPLE_ADDED',
          metadata: { ingredientId: 'ing-1', ingredientName: 'Milk' }
        })
      });
    });

    it('removes an existing staple and logs STAPLE_REMOVED', async () => {
      vi.mocked(prisma.ingredient.findUnique).mockResolvedValue({ name: 'Milk' } as any);
      vi.mocked(prisma.householdStaple.findUnique).mockResolvedValue({ id: 'staple-1' } as any);
      vi.mocked(prisma.householdStaple.delete).mockResolvedValue({} as any);

      const result = await householdService.toggleHouseholdStaple('house-1', 'ing-1', 'user-1');

      expect(result).toEqual({ added: false });
      expect(prisma.householdStaple.delete).toHaveBeenCalledWith({ where: { id: 'staple-1' } });
      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          householdId: 'house-1',
          actorId: 'user-1',
          type: 'STAPLE_REMOVED',
          metadata: { ingredientId: 'ing-1', ingredientName: 'Milk' }
        })
      });
    });

    it('falls back to a generic ingredient name when the lookup returns nothing', async () => {
      vi.mocked(prisma.ingredient.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdStaple.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.householdStaple.create).mockResolvedValue({} as any);

      await householdService.toggleHouseholdStaple('house-1', 'ing-1', 'user-1');

      expect(prisma.householdActivity.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'STAPLE_ADDED',
          metadata: { ingredientId: 'ing-1', ingredientName: 'Ingredient' }
        })
      });
    });
  });
});