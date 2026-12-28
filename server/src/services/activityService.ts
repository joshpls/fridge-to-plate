import { prisma } from '../config/db.js';

type ActivityClient = {
  householdActivity?: {
    create?: (args: any) => Promise<any>;
    findMany?: (args: any) => Promise<any[]>;
  };
};

const ACTIVITY_ACTOR_SELECT = {
  select: { id: true, firstName: true, lastName: true, alias: true, email: true }
};

/**
 * Best-effort activity log write. Accepts a transaction client when the caller
 * is inside prisma.$transaction, otherwise falls back to the global client.
 * Never throws: activity logging must not break the primary mutation.
 */
export const logActivity = async (
  client: any,
  householdId: string,
  actorId: string | null,
  type: string,
  metadata?: Record<string, unknown>
) => {
  try {
    const delegate = client?.householdActivity ? client : prisma;
    if (!delegate?.householdActivity?.create) return;
    await delegate.householdActivity.create({
      data: {
        householdId,
        actorId: actorId || null,
        type,
        ...(metadata ? { metadata: metadata as any } : {})
      }
    });
  } catch (err) {
    console.error('Failed to log household activity', err);
  }
};

export const getHouseholdActivity = async (householdId: string, limit = 30) => {
  const take = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const activities = await prisma.householdActivity.findMany({
    where: { householdId },
    include: { actor: ACTIVITY_ACTOR_SELECT },
    orderBy: { createdAt: 'desc' },
    take
  });

  return activities.map((a: any) => ({
    id: a.id,
    type: a.type,
    metadata: a.metadata || null,
    actor: a.actor || null,
    createdAt: a.createdAt
  }));
};