import express from 'express';
import { prisma } from '../config/prisma.js';
import { requireAuth, requireVerified, requireRole } from '../middleware/auth.js';
import { backupRestoreSchema, bulkProductsSchema } from '../utils/validators.js';
import { logAudit } from '../utils/audit.js';

const router = express.Router();

router.use(requireAuth, requireVerified);

// GET /api/backup/export
router.get('/export', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const businessId = req.user.businessId;
    const [business, categories, products, transactions, payments, expenses] = await Promise.all([
      prisma.business.findUnique({ where: { id: businessId } }),
      prisma.category.findMany({ where: { businessId }, orderBy: { name: 'asc' } }),
      prisma.product.findMany({ where: { businessId }, include: { category: { select: { name: true } } }, orderBy: { name: 'asc' } }),
      prisma.transaction.findMany({ where: { businessId }, orderBy: { date: 'desc' } }),
      prisma.payment.findMany({ where: { businessId }, orderBy: { paidAt: 'desc' } }),
      prisma.expense.findMany({ where: { businessId }, orderBy: { date: 'desc' } }),
    ]);

    await logAudit({
      businessId,
      userId: req.user.id,
      action: 'BACKUP_EXPORT',
      entity: 'Business',
      entityId: businessId,
      details: `Exported ${products.length} products, ${transactions.length} transactions, ${expenses.length} expenses`,
    });

    res.json({
      app: 'Stock. Go',
      version: 2,
      exportedAt: new Date().toISOString(),
      data: {
        settings: {
          businessName: business.name,
          ownerName: business.ownerName,
          currency: business.currency,
          lowStockGlobal: business.lowStockGlobal,
        },
        categories: categories.map((c) => c.name),
        products: products.map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          category: p.category?.name || 'General',
          unit: p.unit,
          purchasePrice: p.purchasePrice,
          sellingPrice: p.sellingPrice,
          quantity: p.quantity,
          lowStockLimit: p.lowStockLimit,
          supplier: p.supplier,
          notes: p.notes,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        })),
        transactions,
        payments,
        expenses,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/backup/restore
router.post('/restore', requireRole('OWNER'), async (req, res, next) => {
  try {
    const parsed = backupRestoreSchema.parse(req.body);
    const { categories, products, transactions, expenses, settings } = parsed.data;
    const businessId = req.user.businessId;

    const result = await prisma.$transaction(async (tx) => {
      // Clear current business records inside isolated businessId scope
      await tx.payment.deleteMany({ where: { businessId } });
      await tx.transaction.deleteMany({ where: { businessId } });
      await tx.expense.deleteMany({ where: { businessId } });
      await tx.product.deleteMany({ where: { businessId } });
      await tx.category.deleteMany({ where: { businessId } });

      if (settings && typeof settings === 'object') {
        await tx.business.update({
          where: { id: businessId },
          data: {
            name: String(settings.businessName || req.business.name).slice(0, 120),
            ownerName: String(settings.ownerName || req.business.ownerName).slice(0, 120),
            currency: ['$', '€', '£', '₹', '¥', 'R'].includes(settings.currency) ? settings.currency : req.business.currency,
            lowStockGlobal: Number.isFinite(Number(settings.lowStockGlobal)) ? Math.max(0, Math.floor(Number(settings.lowStockGlobal))) : 10,
          },
        });
      }

      const catNames = new Set();
      for (const c of categories) {
        const name = typeof c === 'string' ? c.trim() : String(c?.name || '').trim();
        if (name) catNames.add(name);
      }
      for (const p of products) {
        const cat = String(p.category || '').trim() || 'General';
        catNames.add(cat);
      }
      if (catNames.size === 0) catNames.add('General');

      const categoryMap = new Map();
      for (const name of catNames) {
        const createdCat = await tx.category.create({ data: { businessId, name } });
        categoryMap.set(name.toLowerCase(), createdCat);
      }

      const productOldIdToNew = new Map();
      let restoredProducts = 0;
      for (const p of products) {
        const name = String(p.name || '').trim();
        if (!name) continue;
        const catName = String(p.category || '').trim() || 'General';
        const cat = categoryMap.get(catName.toLowerCase()) || [...categoryMap.values()][0];
        const createdProd = await tx.product.create({
          data: {
            businessId,
            categoryId: cat.id,
            name,
            sku: String(p.sku || ''),
            unit: String(p.unit || 'Piece'),
            purchasePrice: Math.max(0, Number(p.purchasePrice) || 0),
            sellingPrice: Math.max(0, Number(p.sellingPrice) || 0),
            quantity: Math.max(0, Math.floor(Number(p.quantity) || 0)),
            lowStockLimit: Math.max(0, Math.floor(Number(p.lowStockLimit) || 5)),
            supplier: String(p.supplier || ''),
            notes: String(p.notes || ''),
          },
        });
        if (p.id) productOldIdToNew.set(String(p.id), createdProd.id);
        productOldIdToNew.set(name.toLowerCase(), createdProd.id);
        restoredProducts += 1;
      }

      let restoredTxns = 0;
      for (const t of transactions) {
        const qty = Math.max(1, Math.floor(Number(t.quantity) || 1));
        const rate = Math.max(0, Number(t.rate) || 0);
        const total = Math.max(0, Number(t.totalAmount ?? qty * rate) || 0);
        const paid = t.paidAmount !== undefined ? Math.min(total, Math.max(0, Number(t.paidAmount) || 0)) : total;
        const due = Math.max(0, total - paid);
        const status = due <= 0 ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'UNPAID');
        const mappedProdId = (t.productId && productOldIdToNew.get(String(t.productId)))
          || (t.productName && productOldIdToNew.get(String(t.productName).toLowerCase()))
          || null;
        const txnType = ['in', 'out', 'adjustment'].includes(t.type) ? t.type : 'in';

        await tx.transaction.create({
          data: {
            businessId,
            productId: mappedProdId,
            createdById: req.user.id,
            type: txnType,
            productName: String(t.productName || 'Item'),
            quantity: qty,
            unit: String(t.unit || 'Piece'),
            rate,
            costRate: Number(t.costRate) || rate,
            totalAmount: total,
            paidAmount: paid,
            dueAmount: due,
            paymentStatus: status,
            counterparty: String(t.counterparty || ''),
            reference: String(t.reference || ''),
            note: String(t.note || ''),
            date: t.date && !Number.isNaN(new Date(t.date).getTime()) ? new Date(t.date) : new Date(),
          },
        });
        restoredTxns += 1;
      }

      let restoredExpenses = 0;
      for (const e of expenses) {
        const amount = Math.max(0, Number(e.amount) || 0);
        if (amount <= 0) continue;
        const paid = e.paidAmount !== undefined ? Math.min(amount, Math.max(0, Number(e.paidAmount) || 0)) : amount;
        const due = Math.max(0, amount - paid);
        await tx.expense.create({
          data: {
            businessId,
            createdById: req.user.id,
            title: String(e.title || 'Expense'),
            category: String(e.category || 'General'),
            amount,
            paidAmount: paid,
            dueAmount: due,
            paymentStatus: due <= 0 ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'UNPAID'),
            vendor: String(e.vendor || ''),
            note: String(e.note || ''),
            date: e.date && !Number.isNaN(new Date(e.date).getTime()) ? new Date(e.date) : new Date(),
          },
        });
        restoredExpenses += 1;
      }

      return { products: restoredProducts, transactions: restoredTxns, expenses: restoredExpenses };
    });

    await logAudit({
      businessId,
      userId: req.user.id,
      action: 'BACKUP_RESTORE',
      entity: 'Business',
      entityId: businessId,
      details: `Restored ${result.products} products, ${result.transactions} transactions, ${result.expenses} expenses`,
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

// POST /api/backup/import-products
router.post('/import-products', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const { products } = bulkProductsSchema.parse(req.body);
    const businessId = req.user.businessId;

    const result = await prisma.$transaction(async (tx) => {
      let added = 0;
      let updated = 0;

      for (const item of products) {
        const catName = item.category.trim() || 'General';
        let cat = await tx.category.findFirst({
          where: { businessId, name: { equals: catName, mode: 'insensitive' } },
        });
        if (!cat) {
          cat = await tx.category.create({ data: { businessId, name: catName } });
        }

        const existing = await tx.product.findFirst({
          where: { businessId, name: { equals: item.name, mode: 'insensitive' } },
        });

        if (existing) {
          await tx.product.update({
            where: { id: existing.id },
            data: {
              categoryId: cat.id,
              sku: item.sku,
              unit: item.unit,
              purchasePrice: item.purchasePrice,
              sellingPrice: item.sellingPrice,
              quantity: item.quantity,
              lowStockLimit: item.lowStockLimit,
              supplier: item.supplier,
              notes: item.notes,
            },
          });
          const diff = item.quantity - existing.quantity;
          if (diff !== 0) {
            const rate = diff > 0 ? item.purchasePrice : item.sellingPrice;
            await tx.transaction.create({
              data: {
                businessId,
                productId: existing.id,
                createdById: req.user.id,
                type: diff > 0 ? 'in' : 'out',
                productName: item.name,
                quantity: Math.abs(diff),
                unit: item.unit,
                rate,
                costRate: item.purchasePrice,
                totalAmount: Math.abs(diff) * rate,
                paidAmount: Math.abs(diff) * rate,
                dueAmount: 0,
                paymentStatus: 'PAID',
                reference: 'ADJ',
                note: 'CSV import adjustment',
              },
            });
          }
          updated += 1;
        } else {
          const created = await tx.product.create({
            data: {
              businessId,
              categoryId: cat.id,
              name: item.name,
              sku: item.sku,
              unit: item.unit,
              purchasePrice: item.purchasePrice,
              sellingPrice: item.sellingPrice,
              quantity: item.quantity,
              lowStockLimit: item.lowStockLimit,
              supplier: item.supplier,
              notes: item.notes,
            },
          });
          if (created.quantity > 0) {
            const total = created.quantity * created.purchasePrice;
            await tx.transaction.create({
              data: {
                businessId,
                productId: created.id,
                createdById: req.user.id,
                type: 'in',
                productName: created.name,
                quantity: created.quantity,
                unit: created.unit,
                rate: created.purchasePrice,
                costRate: created.purchasePrice,
                totalAmount: total,
                paidAmount: total,
                dueAmount: 0,
                paymentStatus: 'PAID',
                reference: 'OPEN',
                note: 'Opening stock (CSV import)',
              },
            });
          }
          added += 1;
        }
      }

      return { added, updated };
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    next(err);
  }
});

// POST /api/backup/reset
router.post('/reset', requireRole('OWNER'), async (req, res, next) => {
  try {
    const businessId = req.user.businessId;
    await prisma.$transaction(async (tx) => {
      await tx.payment.deleteMany({ where: { businessId } });
      await tx.transaction.deleteMany({ where: { businessId } });
      await tx.expense.deleteMany({ where: { businessId } });
      await tx.product.deleteMany({ where: { businessId } });
      await tx.category.deleteMany({ where: { businessId } });
      await tx.category.create({ data: { businessId, name: 'General' } });
    });

    await logAudit({
      businessId,
      userId: req.user.id,
      action: 'RESET_DATA',
      entity: 'Business',
      entityId: businessId,
      details: 'All business inventory, transactions, and expenses cleared by owner',
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
