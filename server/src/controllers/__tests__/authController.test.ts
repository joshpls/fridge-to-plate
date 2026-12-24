// src/controllers/__tests__/authController.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

// Import the controller to test
import * as authController from '../authController.js';

// Import modules to mock
import * as authService from '../../services/authService.js';

vi.mock('../../services/authService.js');
vi.mock('jsonwebtoken');

// Mock Prisma deeply
vi.mock('../../config/db.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn(), count: vi.fn() },
    householdMember: { findUnique: vi.fn() }
  }
}));

import { prisma } from '../../config/db.js';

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

describe('Auth Controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('updateProfile', () => {
    it('rejects switching to a household the user is not a member of', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        body: { activeHouseholdId: 'house-x' }
      });
      const res = mockResponse();

      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue(null);

      await authController.updateProfile(req, res);

      expect(prisma.householdMember.findUnique).toHaveBeenCalledWith({
        where: { userId_householdId: { userId: 'user-1', householdId: 'house-x' } }
      });
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        status: 'error',
        message: 'You are not a member of that household.'
      });
    });

    it('allows switching to a household the user is a member of', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        body: { activeHouseholdId: 'house-2' }
      });
      const res = mockResponse();

      vi.mocked(prisma.householdMember.findUnique).mockResolvedValue({
        id: 'mem-1', userId: 'user-1', householdId: 'house-2', role: 'MEMBER'
      } as any);
      vi.mocked(prisma.user.update).mockResolvedValue({
        id: 'user-1', email: 'bob@example.com', activeHouseholdId: 'house-2'
      } as any);

      await authController.updateProfile(req, res);

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: expect.objectContaining({ activeHouseholdId: 'house-2' }),
        select: expect.any(Object)
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('updates profile fields without a membership check when no household switch is requested', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        body: { firstName: 'Bobby' }
      });
      const res = mockResponse();

      vi.mocked(prisma.user.update).mockResolvedValue({ id: 'user-1', firstName: 'Bobby' } as any);

      await authController.updateProfile(req, res);

      expect(prisma.householdMember.findUnique).not.toHaveBeenCalled();
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: expect.not.objectContaining({ activeHouseholdId: expect.anything() }),
        select: expect.any(Object)
      });
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('returns 500 when the profile update fails', async () => {
      const req = mockRequest({
        user: { id: 'user-1' },
        body: { firstName: 'Bobby' }
      });
      const res = mockResponse();

      vi.mocked(prisma.user.update).mockRejectedValue(new Error('DB failure'));

      await authController.updateProfile(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ status: 'error', message: 'Failed to update profile' });
    });
  });
});