import { prisma } from '../config/prisma.js';

export async function logAudit({ businessId, userId = null, action, entity, entityId = null, details = '' }) {
  try {
    await prisma.auditLog.create({
      data: {
        businessId,
        userId,
        action,
        entity,
        entityId,
        details: String(details || '').slice(0, 500),
      },
    });
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}
