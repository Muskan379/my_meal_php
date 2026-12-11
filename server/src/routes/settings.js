import express from 'express';
import { prisma } from '../config/prisma.js';
import { requireAuth, requireVerified, requireRole } from '../middleware/auth.js';
import { settingsSchema, teamMemberSchema } from '../utils/validators.js';
import { hashPassword } from '../utils/crypto.js';
import { logAudit } from '../utils/audit.js';

const router = express.Router();

router.use(requireAuth, requireVerified);

// GET /api/settings
router.get('/', async (req, res, next) => {
  try {
    const business = await prisma.business.findUnique({ where: { id: req.user.businessId } });
    res.json({
      settings: {
        businessName: business.name,
        ownerName: business.ownerName,
        currency: business.currency,
        lowStockGlobal: business.lowStockGlobal,
      },
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/settings
router.put('/', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const input = settingsSchema.parse(req.body);
    const updated = await prisma.business.update({
      where: { id: req.user.businessId },
      data: {
        name: input.businessName,
        ownerName: input.ownerName,
        currency: input.currency,
        lowStockGlobal: input.lowStockGlobal,
      },
    });

    await logAudit({
      businessId: req.user.businessId,
      userId: req.user.id,
      action: 'UPDATE_SETTINGS',
      entity: 'Business',
      entityId: updated.id,
      details: `Updated business settings (${updated.name}, ${updated.currency})`,
    });

    res.json({
      settings: {
        businessName: updated.name,
        ownerName: updated.ownerName,
        currency: updated.currency,
        lowStockGlobal: updated.lowStockGlobal,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/settings/team
router.get('/team', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const members = await prisma.user.findMany({
      where: { businessId: req.user.businessId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ members });
  } catch (err) {
    next(err);
  }
});

// POST /api/settings/team (OWNER creates verified Manager/Staff scoped strictly to their businessId)
router.post('/team', requireRole('OWNER'), async (req, res, next) => {
  try {
    const input = teamMemberSchema.parse(req.body);
    const exists = await prisma.user.findUnique({ where: { email: input.email } });
    if (exists) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await hashPassword(input.password);
    const member = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash,
        role: input.role,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        businessId: req.user.businessId,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    await logAudit({
      businessId: req.user.businessId,
      userId: req.user.id,
      action: 'ADD_TEAM_MEMBER',
      entity: 'User',
      entityId: member.id,
      details: `Added ${member.role} ${member.email}`,
    });

    res.status(201).json({ member });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/settings/team/:id
router.delete('/team/:id', requireRole('OWNER'), async (req, res, next) => {
  try {
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot remove your own owner account.' });
    }
    const target = await prisma.user.findFirst({
      where: { id: req.params.id, businessId: req.user.businessId },
    });
    if (!target) return res.status(404).json({ error: 'Team member not found.' });
    if (target.role === 'OWNER') return res.status(403).json({ error: 'Cannot delete another owner.' });

    await prisma.user.delete({ where: { id: target.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// GET /api/settings/audit
router.get('/audit', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      where: { businessId: req.user.businessId },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { user: { select: { name: true, email: true, role: true } } },
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

export default router;
