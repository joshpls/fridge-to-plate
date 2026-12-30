import { prisma } from '../config/db.js';

export interface AdminAuditActor {
  id: string;
  email: string;
}

type AuditClient = {
  adminAuditLog?: {
    create?: (args: any) => Promise<any>;
    findMany?: (args: any) => Promise<any[]>;
    count?: (args?: any) => Promise<number>;
  };
};

/**
 * Best-effort admin audit write. Accepts a transaction client when it exposes
 * adminAuditLog, otherwise falls back to the global Prisma client. Never throws:
 * auditing must not break the primary admin mutation.
 */
export const recordAdminAction = async (
  client: any,
  actor: AdminAuditActor,
  actionType: string,
  targetType: string,
  targetId: string | null = null,
  targetLabel: string | null = null,
  details?: Record<string, unknown>
) => {
  try {
    const delegate = client?.adminAuditLog ? client : prisma;
    if (!delegate?.adminAuditLog?.create) return;
    await delegate.adminAuditLog.create({
      data: {
        actorId: actor.id,
        actorEmail: actor.email,
        actionType,
        targetType,
        targetId: targetId ?? null,
        targetLabel: targetLabel ?? null,
        ...(details ? { details: details as any } : {})
      }
    });
  } catch (err) {
    console.error('Failed to record admin audit action', err);
  }
};

export interface AdminAuditListOptions {
  page?: unknown;
  pageSize?: unknown;
}

export const listAdminAuditLogs = async (options: AdminAuditListOptions = {}) => {
  const rawPageSize = Number(options.pageSize);
  const pageSize = Number.isFinite(rawPageSize)
    ? Math.min(Math.max(Math.trunc(rawPageSize), 1), 100)
    : 25;

  const total = await prisma.adminAuditLog.count();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const rawPage = Number(options.page);
  const requestedPage = Number.isFinite(rawPage) ? Math.trunc(rawPage) : 1;
  const page = Math.min(Math.max(requestedPage, 1), totalPages);
  const skip = (page - 1) * pageSize;

  const logs = await prisma.adminAuditLog.findMany({
    orderBy: { createdAt: 'desc' },
    skip,
    take: pageSize
  });

  return {
    logs: logs.map((log: any) => ({
      id: log.id,
      actorId: log.actorId,
      actorEmail: log.actorEmail,
      actorUsername: String(log.actorEmail || '').split('@')[0],
      actionType: log.actionType,
      targetType: log.targetType,
      targetId: log.targetId ?? null,
      targetLabel: log.targetLabel ?? null,
      details: log.details ?? null,
      createdAt: log.createdAt
    })),
    pagination: { page, pageSize, total, totalPages }
  };
};