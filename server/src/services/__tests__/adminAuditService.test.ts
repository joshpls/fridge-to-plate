import { describe, it, expect, vi, beforeEach } from 'vitest';
import { recordAdminAction, listAdminAuditLogs } from '../adminAuditService.js';
import { prisma } from '../../config/db.js';

// --- MOCK DEFINITIONS --- //

vi.mock('../../config/db.js', () => ({
  prisma: {
    adminAuditLog: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn()
    }
  }
}));

describe('Admin Audit Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('recordAdminAction', () => {
    it('writes all snapshot fields and details through the global prisma when the client has no adminAuditLog', async () => {
      await recordAdminAction(
        {},
        { id: 'user-1', email: 'admin@x.com' },
        'UPDATE_USER',
        'user',
        'u-1',
        'Jane Doe',
        { role: 'ADMIN' }
      );

      expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
        data: {
          actorId: 'user-1',
          actorEmail: 'admin@x.com',
          actionType: 'UPDATE_USER',
          targetType: 'user',
          targetId: 'u-1',
          targetLabel: 'Jane Doe',
          details: { role: 'ADMIN' }
        }
      });
    });

    it('defaults targetId/targetLabel to null and omits details when not provided', async () => {
      await recordAdminAction({}, { id: 'user-1', email: 'admin@x.com' }, 'DELETE_RECIPE', 'recipe');

      expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
        data: {
          actorId: 'user-1',
          actorEmail: 'admin@x.com',
          actionType: 'DELETE_RECIPE',
          targetType: 'recipe',
          targetId: null,
          targetLabel: null
        }
      });

      const createCall = vi.mocked(prisma.adminAuditLog.create).mock.calls[0]?.[0] as any;
      expect(Object.keys(createCall.data)).not.toContain('details');
    });

    it('writes through the provided transaction client when it exposes adminAuditLog', async () => {
      const tx = { adminAuditLog: { create: vi.fn().mockResolvedValue({}) } };

      await recordAdminAction(tx, { id: 'user-1', email: 'admin@x.com' }, 'UPDATE_HOUSEHOLD', 'household', 'h-1', 'Home');

      expect(tx.adminAuditLog.create).toHaveBeenCalledWith({
        data: {
          actorId: 'user-1',
          actorEmail: 'admin@x.com',
          actionType: 'UPDATE_HOUSEHOLD',
          targetType: 'household',
          targetId: 'h-1',
          targetLabel: 'Home'
        }
      });
      expect(prisma.adminAuditLog.create).not.toHaveBeenCalled();
    });

    it('returns silently when the resolved delegate has no create method', async () => {
      await expect(recordAdminAction({ adminAuditLog: {} }, { id: 'user-1', email: 'admin@x.com' }, 'X', 'y')).resolves.toBeUndefined();
      expect(prisma.adminAuditLog.create).not.toHaveBeenCalled();
    });

    it('swallows write errors without throwing', async () => {
      vi.mocked(prisma.adminAuditLog.create).mockRejectedValueOnce(new Error('db down'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      await expect(recordAdminAction({}, { id: 'user-1', email: 'admin@x.com' }, 'X', 'y')).resolves.toBeUndefined();

      expect(consoleSpy).toHaveBeenCalledWith('Failed to record admin audit action', expect.any(Error));
      consoleSpy.mockRestore();
    });
  });

  describe('listAdminAuditLogs', () => {
    it('defaults to page 1 / 25, orders newest-first, and maps rows with a derived actorUsername', async () => {
      const createdAt = new Date('2026-01-01T00:00:00.000Z');
      vi.mocked(prisma.adminAuditLog.count).mockResolvedValue(2);
      vi.mocked(prisma.adminAuditLog.findMany).mockResolvedValue([
        {
          id: 'log-1',
          actorId: 'user-1',
          actorEmail: 'admin@whisperboard.com',
          actionType: 'UPDATE_USER',
          targetType: 'user',
          targetId: 'u-1',
          targetLabel: 'Jane',
          details: { role: 'ADMIN' },
          createdAt
        },
        {
          id: 'log-2',
          actorId: 'user-2',
          actorEmail: 'chef@whisperboard.com',
          actionType: 'DELETE_RECIPE',
          targetType: 'recipe',
          targetId: null,
          targetLabel: null,
          details: undefined,
          createdAt
        }
      ] as any);

      const result = await listAdminAuditLogs();

      expect(prisma.adminAuditLog.count).toHaveBeenCalledWith();
      expect(prisma.adminAuditLog.findMany).toHaveBeenCalledWith({
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 25
      });
      expect(result.logs).toEqual([
        {
          id: 'log-1',
          actorId: 'user-1',
          actorEmail: 'admin@whisperboard.com',
          actorUsername: 'admin',
          actionType: 'UPDATE_USER',
          targetType: 'user',
          targetId: 'u-1',
          targetLabel: 'Jane',
          details: { role: 'ADMIN' },
          createdAt
        },
        {
          id: 'log-2',
          actorId: 'user-2',
          actorEmail: 'chef@whisperboard.com',
          actorUsername: 'chef',
          actionType: 'DELETE_RECIPE',
          targetType: 'recipe',
          targetId: null,
          targetLabel: null,
          details: null,
          createdAt
        }
      ]);
      expect(result.pagination).toEqual({ page: 1, pageSize: 25, total: 2, totalPages: 1 });
    });

    it('clamps pageSize into [1, 100] and defaults non-numeric values to 25', async () => {
      vi.mocked(prisma.adminAuditLog.count).mockResolvedValue(0);
      vi.mocked(prisma.adminAuditLog.findMany).mockResolvedValue([] as any);

      await listAdminAuditLogs({ pageSize: 0 });
      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 1 }));

      await listAdminAuditLogs({ pageSize: 500 });
      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));

      await listAdminAuditLogs({ pageSize: 'abc' });
      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 25 }));
    });

    it('clamps page into [1, totalPages] and defaults non-numeric pages to 1', async () => {
      vi.mocked(prisma.adminAuditLog.count).mockResolvedValue(10);
      vi.mocked(prisma.adminAuditLog.findMany).mockResolvedValue([] as any);

      await listAdminAuditLogs({ page: 0 });
      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 0 }));

      await listAdminAuditLogs({ page: -3 });
      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 0 }));

      await listAdminAuditLogs({ page: 'x' });
      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 0 }));
    });

    it('clamps a requested page beyond totalPages to the last page with matching skip', async () => {
      vi.mocked(prisma.adminAuditLog.count).mockResolvedValue(30);
      vi.mocked(prisma.adminAuditLog.findMany).mockResolvedValue([] as any);

      const result = await listAdminAuditLogs({ page: 9, pageSize: 25 });

      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith({
        orderBy: { createdAt: 'desc' },
        skip: 25,
        take: 25
      });
      expect(result.pagination).toEqual({ page: 2, pageSize: 25, total: 30, totalPages: 2 });
    });

    it('treats an empty table as a single page', async () => {
      vi.mocked(prisma.adminAuditLog.count).mockResolvedValue(0);
      vi.mocked(prisma.adminAuditLog.findMany).mockResolvedValue([] as any);

      const result = await listAdminAuditLogs({ page: 5, pageSize: 10 });

      expect(prisma.adminAuditLog.findMany).toHaveBeenLastCalledWith({
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 10
      });
      expect(result.pagination).toEqual({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
    });

    it('propagates DB errors to the caller (only recording is best-effort)', async () => {
      vi.mocked(prisma.adminAuditLog.count).mockRejectedValueOnce(new Error('db down'));

      await expect(listAdminAuditLogs()).rejects.toThrow('db down');
    });
  });
});