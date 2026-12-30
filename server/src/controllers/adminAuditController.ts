import type { Response } from 'express';
import type { AuthRequest } from '../middleware/authMiddleware.js';
import { sendSuccess, sendError } from '../utils/responseHandler.js';
import { listAdminAuditLogs } from '../services/adminAuditService.js';

export const getAdminAuditLog = async (req: AuthRequest, res: Response) => {
  try {
    const result = await listAdminAuditLogs({
      page: req.query.page,
      pageSize: req.query.pageSize
    });
    return sendSuccess(res, result, 'Admin audit log fetched successfully');
  } catch (error: any) {
    return sendError(res, error?.message || 'Failed to fetch admin audit log', 500, error);
  }
};