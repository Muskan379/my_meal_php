import express from 'express';
import { prisma } from '../config/prisma.js';
import { requireAuth, requireVerified, requireRole } from '../middleware/auth.js';
import { expenseSchema, paymentRecordSchema } from '../utils/validators.js';

const router = express.Router();

router.use(requireAuth, requireVerified);

router.get('/', async (req, res, next) => {
  try {
    const expenses = await prisma.expense.findMany({
      where: { businessId: req.user.businessId },
      orderBy: { date: 'desc' },
      include: { createdBy: { select: { id: true, name: true } } },
    });
    res.json({ expenses });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const input = expenseSchema.parse(req.body);
    const amount = Math.round((input.amount + Number.EPSILON) * 100) / 100;
    const rawPaid = input.paidAmount !== undefined ? input.paidAmount : amount;
    const paidAmount = Math.min(amount, Math.max(0, Math.round((rawPaid + Number.EPSILON) * 100) / 100));
    const dueAmount = Math.max(0, Math.round((amount - paidAmount + Number.EPSILON) * 100) / 100);
    const paymentStatus = dueAmount <= 0 ? 'PAID' : (paidAmount > 0 ? 'PARTIAL' : 'UNPAID');
    const expDate = input.date ? new Date(input.date) : new Date();

    const expense = await prisma.expense.create({
      data: {
        businessId: req.user.businessId,
        createdById: req.user.id,
        title: input.title,
        category: input.category,
        amount,
        paidAmount,
        dueAmount,
        paymentStatus,
        vendor: input.vendor,
        note: input.note,
        date: Number.isNaN(expDate.getTime()) ? new Date() : expDate,
      },
      include: { createdBy: { select: { id: true, name: true } } },
    });

    res.status(201).json({ expense });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/pay', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const input = paymentRecordSchema.parse(req.body);
    const existing = await prisma.expense.findFirst({
      where: { id: req.params.id, businessId: req.user.businessId },
    });
    if (!existing) return res.status(404).json({ error: 'Expense not found.' });
    if (existing.dueAmount <= 0) return res.status(400).json({ error: 'Expense is already fully paid.' });

    const applied = Math.min(existing.dueAmount, Math.round((input.amount + Number.EPSILON) * 100) / 100);
    const paidAmount = Math.round((existing.paidAmount + applied + Number.EPSILON) * 100) / 100;
    const dueAmount = Math.max(0, Math.round((existing.amount - paidAmount + Number.EPSILON) * 100) / 100);
    const paymentStatus = dueAmount <= 0 ? 'PAID' : 'PARTIAL';

    const expense = await prisma.expense.update({
      where: { id: existing.id },
      data: { paidAmount, dueAmount, paymentStatus },
    });

    res.json({ expense });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const existing = await prisma.expense.findFirst({
      where: { id: req.params.id, businessId: req.user.businessId },
    });
    if (!existing) return res.status(404).json({ error: 'Expense not found.' });
    await prisma.expense.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
