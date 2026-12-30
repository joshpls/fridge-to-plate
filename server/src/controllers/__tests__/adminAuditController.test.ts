// src/controllers/__tests__/adminAuditController.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

// Import the controller to test
import * as adminAuditController from '../adminAuditController.js';

// Import modules to mock
import { listAdminAuditLogs } from '../../services/adminAuditService.js';
import { sendSuccess, sendError } from '../../utils/responseHandler.js';

// --- MOCK DEFINITIONS ---

vi.mock('../../services/adminAuditService.js', () => ({
  listAdminAuditLogs: vi.fn()
}));

vi.mock('../../utils/responseHandler.js');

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

describe('Admin Audit Log Controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getAdminAuditLog', () => {
    it('forwards page/pageSize from the query and returns the result via sendSuccess', async () => {
      const req = mockRequest({ query: { page: '2', pageSize: '50' } });
      const res = mockResponse();
      const result = {
        logs: [{ id: 'log-1', actionType: 'USER_DELETED', targetType: 'user' }],
        pagination: { page: 2, pageSize: 50, total: 1, totalPages: 1 }
      };

      vi.mocked(listAdminAuditLogs).mockResolvedValue(result as any);

      await adminAuditController.getAdminAuditLog(req, res);

      expect(listAdminAuditLogs).toHaveBeenCalledWith({ page: '2', pageSize: '50' });
      expect(sendSuccess).toHaveBeenCalledWith(res, result, 'Admin audit log fetched successfully');
      expect(sendError).not.toHaveBeenCalled();
    });

    it('returns 500 via sendError when the service rejects', async () => {
      const req = mockRequest({ query: {} });
      const res = mockResponse();
      const error = new Error('database exploded');

      vi.mocked(listAdminAuditLogs).mockRejectedValue(error);

      await adminAuditController.getAdminAuditLog(req, res);

      expect(sendError).toHaveBeenCalledWith(res, 'database exploded', 500, error);
      expect(sendSuccess).not.toHaveBeenCalled();
    });

    it('falls back to a generic message when the rejected error has no message', async () => {
      const req = mockRequest({ query: {} });
      const res = mockResponse();

      vi.mocked(listAdminAuditLogs).mockRejectedValue(new Error());

      await adminAuditController.getAdminAuditLog(req, res);

      expect(sendError).toHaveBeenCalledWith(res, 'Failed to fetch admin audit log', 500, expect.any(Error));
      expect(sendSuccess).not.toHaveBeenCalled();
    });
  });
});