import express from 'express';
import { prisma } from '../config/prisma.js';
import { requireAuth, requireVerified, requireRole } from '../middleware/auth.js';
import {
  categorySchema,
  productSchema,
  bulkProductsSchema,
  stockMoveSchema,
  paymentRecordSchema,
} from '../utils/validators.js';
import { logAudit } from '../utils/audit.js';

const router = express.Router();

router.use(requireAuth, requireVerified);

function formatProduct(p) {
  return {
    id: p.id,
    name: p.name,
    sku: p.sku,
    category: p.category?.name || p.categoryName || 'Uncategorised',
    categoryId: p.categoryId,
    unit: p.unit,
    purchasePrice: p.purchasePrice,
    sellingPrice: p.sellingPrice,
    quantity: p.quantity,
    lowStockLimit: p.lowStockLimit,
    supplier: p.supplier,
    notes: p.notes,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function formatTransaction(t) {
  return {
    id: t.id,
    type: t.type,
    productId: t.productId,
    productName: t.productName,
    quantity: t.quantity,
    unit: t.unit,
    rate: t.rate,
    costRate: t.costRate,
    totalAmount: t.totalAmount,
    paidAmount: t.paidAmount,
    dueAmount: t.dueAmount,
    paymentStatus: t.paymentStatus,
    counterparty: t.counterparty,
    reference: t.reference,
    note: t.note,
    date: t.date,
    createdBy: t.createdBy ? { id: t.createdBy.id, name: t.createdBy.name } : null,
    payments: t.payments || [],
  };
}

async function resolveOrCreateCategory(tx, businessId, categoryName) {
  const trimmed = String(categoryName || '').trim() || 'General';
  const existing = await tx.category.findFirst({
    where: { businessId, name: { equals: trimmed, mode: 'insensitive' } },
  });
  if (existing) return existing;
  return tx.category.create({ data: { businessId, name: trimmed } });
}

// ==================== CATEGORIES ====================

router.get('/categories', async (req, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      where: { businessId: req.user.businessId },
      orderBy: { name: 'asc' },
    });
    res.json({ categories: categories.map((c) => c.name), items: categories });
  } catch (err) {
    next(err);
  }
});

router.post('/categories', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const { name } = categorySchema.parse(req.body);
    const existing = await prisma.category.findFirst({
      where: { businessId: req.user.businessId, name: { equals: name, mode: 'insensitive' } },
    });
    if (existing) {
      return res.status(409).json({ error: 'This category already exists.' });
    }
    const cat = await prisma.category.create({
      data: { businessId: req.user.businessId, name },
    });
    res.status(201).json({ category: cat.name, item: cat });
  } catch (err) {
    next(err);
  }
});

router.patch('/categories/rename', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const oldName = String(req.body.oldName || '').trim();
    const { name: newName } = categorySchema.parse({ name: req.body.newName });
    const existing = await prisma.category.findFirst({
      where: { businessId: req.user.businessId, name: oldName },
    });
    if (!existing) return res.status(404).json({ error: 'Category not found.' });

    if (oldName.toLowerCase() !== newName.toLowerCase()) {
      const conflict = await prisma.category.findFirst({
        where: { businessId: req.user.businessId, name: { equals: newName, mode: 'insensitive' } },
      });
      if (conflict) return res.status(409).json({ error: 'This category already exists.' });
    }

    const updated = await prisma.category.update({
      where: { id: existing.id },
      data: { name: newName },
    });
    res.json({ category: updated.name, item: updated });
  } catch (err) {
    next(err);
  }
});

router.delete('/categories/:name', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const name = decodeURIComponent(req.params.name);
    const cat = await prisma.category.findFirst({
      where: { businessId: req.user.businessId, name },
      include: { _count: { select: { products: true } } },
    });
    if (!cat) return res.status(404).json({ error: 'Category not found.' });
    if (cat._count.products > 0) {
      return res.status(400).json({ error: 'Move or delete its products first.' });
    }
    await prisma.category.delete({ where: { id: cat.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ==================== PRODUCTS ====================

router.get('/products', async (req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      where: { businessId: req.user.businessId },
      include: { category: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
    res.json({ products: products.map(formatProduct) });
  } catch (err) {
    next(err);
  }
});

router.post('/products', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const input = productSchema.parse(req.body);
    const duplicate = await prisma.product.findFirst({
      where: { businessId: req.user.businessId, name: { equals: input.name, mode: 'insensitive' } },
    });
    if (duplicate) {
      return res.status(409).json({ error: 'A product with this name already exists.' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const cat = await resolveOrCreateCategory(tx, req.user.businessId, input.category);
      const product = await tx.product.create({
        data: {
          businessId: req.user.businessId,
          categoryId: cat.id,
          name: input.name,
          sku: input.sku,
          unit: input.unit,
          purchasePrice: input.purchasePrice,
          sellingPrice: input.sellingPrice,
          quantity: input.quantity,
          lowStockLimit: input.lowStockLimit,
          supplier: input.supplier,
          notes: input.notes,
        },
        include: { category: { select: { name: true } } },
      });

      if (product.quantity > 0) {
        const total = product.quantity * product.purchasePrice;
        await tx.transaction.create({
          data: {
            businessId: req.user.businessId,
            productId: product.id,
            createdById: req.user.id,
            type: 'in',
            productName: product.name,
            quantity: product.quantity,
            unit: product.unit,
            rate: product.purchasePrice,
            costRate: product.purchasePrice,
            totalAmount: total,
            paidAmount: total,
            dueAmount: 0,
            paymentStatus: 'PAID',
            counterparty: product.supplier || '',
            reference: 'OPEN',
            note: 'Opening stock',
          },
        });
      }

      return product;
    });

    res.status(201).json({ product: formatProduct(result) });
  } catch (err) {
    next(err);
  }
});

router.post('/products/bulk', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const { products } = bulkProductsSchema.parse(req.body);
    const created = await prisma.$transaction(async (tx) => {
      const saved = [];
      for (const item of products) {
        const dup = await tx.product.findFirst({
          where: { businessId: req.user.businessId, name: { equals: item.name, mode: 'insensitive' } },
        });
        if (dup) {
          const err = new Error(`Product "${item.name}" already exists.`);
          err.status = 409;
          throw err;
        }
        const cat = await resolveOrCreateCategory(tx, req.user.businessId, item.category);
        const product = await tx.product.create({
          data: {
            businessId: req.user.businessId,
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
          include: { category: { select: { name: true } } },
        });
        if (product.quantity > 0) {
          const total = product.quantity * product.purchasePrice;
          await tx.transaction.create({
            data: {
              businessId: req.user.businessId,
              productId: product.id,
              createdById: req.user.id,
              type: 'in',
              productName: product.name,
              quantity: product.quantity,
              unit: product.unit,
              rate: product.purchasePrice,
              costRate: product.purchasePrice,
              totalAmount: total,
              paidAmount: total,
              dueAmount: 0,
              paymentStatus: 'PAID',
              counterparty: product.supplier || '',
              reference: 'OPEN',
              note: 'Opening stock (sheet entry)',
            },
          });
        }
        saved.push(formatProduct(product));
      }
      return saved;
    });

    res.status(201).json({ products: created, count: created.length });
  } catch (err) {
    next(err);
  }
});

router.put('/products/:id', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const input = productSchema.parse(req.body);
    const existing = await prisma.product.findFirst({
      where: { id: req.params.id, businessId: req.user.businessId },
    });
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    const duplicate = await prisma.product.findFirst({
      where: {
        businessId: req.user.businessId,
        id: { not: existing.id },
        name: { equals: input.name, mode: 'insensitive' },
      },
    });
    if (duplicate) {
      return res.status(409).json({ error: 'A product with this name already exists.' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const cat = await resolveOrCreateCategory(tx, req.user.businessId, input.category);
      const product = await tx.product.update({
        where: { id: existing.id },
        data: {
          categoryId: cat.id,
          name: input.name,
          sku: input.sku,
          unit: input.unit,
          purchasePrice: input.purchasePrice,
          sellingPrice: input.sellingPrice,
          quantity: input.quantity,
          lowStockLimit: input.lowStockLimit,
          supplier: input.supplier,
          notes: input.notes,
        },
        include: { category: { select: { name: true } } },
      });

      const diff = input.quantity - existing.quantity;
      if (diff !== 0) {
        const rate = diff > 0 ? input.purchasePrice : input.sellingPrice;
        const total = Math.abs(diff) * rate;
        await tx.transaction.create({
          data: {
            businessId: req.user.businessId,
            productId: product.id,
            createdById: req.user.id,
            type: diff > 0 ? 'in' : 'out',
            productName: product.name,
            quantity: Math.abs(diff),
            unit: product.unit,
            rate,
            costRate: input.purchasePrice,
            totalAmount: total,
            paidAmount: total,
            dueAmount: 0,
            paymentStatus: 'PAID',
            reference: 'ADJ',
            note: 'Quantity adjusted via product edit',
          },
        });
      }

      return product;
    });

    res.json({ product: formatProduct(updated) });
  } catch (err) {
    next(err);
  }
});

router.delete('/products/:id', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    const existing = await prisma.product.findFirst({
      where: { id: req.params.id, businessId: req.user.businessId },
    });
    if (!existing) return res.status(404).json({ error: 'Product not found.' });

    await prisma.product.delete({ where: { id: existing.id } });
    await logAudit({
      businessId: req.user.businessId,
      userId: req.user.id,
      action: 'DELETE_PRODUCT',
      entity: 'Product',
      entityId: existing.id,
      details: `Deleted product "${existing.name}"`,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ==================== TRANSACTIONS & STOCK MOVE ====================

router.get('/transactions', async (req, res, next) => {
  try {
    const transactions = await prisma.transaction.findMany({
      where: { businessId: req.user.businessId },
      orderBy: { date: 'desc' },
      include: {
        createdBy: { select: { id: true, name: true } },
        payments: { orderBy: { paidAt: 'desc' } },
      },
    });
    res.json({ transactions: transactions.map(formatTransaction) });
  } catch (err) {
    next(err);
  }
});

router.post('/transactions/move', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const input = stockMoveSchema.parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: input.productId, businessId: req.user.businessId },
        include: { category: { select: { name: true } } },
      });
      if (!product) {
        const err = new Error('Product not found.');
        err.status = 404;
        throw err;
      }

      if (input.type === 'out' && input.quantity > product.quantity) {
        const err = new Error(`Only ${product.quantity} ${product.unit}(s) in stock.`);
        err.status = 400;
        throw err;
      }

      const nextQty = input.type === 'in'
        ? product.quantity + input.quantity
        : product.quantity - input.quantity;

      const rate = input.rate !== undefined
        ? input.rate
        : (input.type === 'in' ? product.purchasePrice : product.sellingPrice);

      const totalAmount = Math.round((input.quantity * rate + Number.EPSILON) * 100) / 100;
      const rawPaid = input.paidAmount !== undefined ? input.paidAmount : totalAmount;
      const paidAmount = Math.min(totalAmount, Math.max(0, Math.round((rawPaid + Number.EPSILON) * 100) / 100));
      const dueAmount = Math.max(0, Math.round((totalAmount - paidAmount + Number.EPSILON) * 100) / 100);
      const paymentStatus = dueAmount <= 0 ? 'PAID' : (paidAmount > 0 ? 'PARTIAL' : 'UNPAID');

      const updatedProduct = await tx.product.update({
        where: { id: product.id },
        data: {
          quantity: nextQty,
          ...(input.type === 'in' && input.rate !== undefined ? { purchasePrice: rate } : {}),
        },
        include: { category: { select: { name: true } } },
      });

      const txnDate = input.date ? new Date(input.date) : new Date();
      const txn = await tx.transaction.create({
        data: {
          businessId: req.user.businessId,
          productId: product.id,
          createdById: req.user.id,
          type: input.type,
          productName: product.name,
          quantity: input.quantity,
          unit: product.unit,
          rate,
          costRate: input.type === 'in' ? rate : product.purchasePrice,
          totalAmount,
          paidAmount,
          dueAmount,
          paymentStatus,
          counterparty: input.counterparty || (input.type === 'in' ? product.supplier || '' : ''),
          reference: input.reference || (input.type === 'in' ? 'STOCK-IN' : 'STOCK-OUT'),
          note: input.note || '',
          date: Number.isNaN(txnDate.getTime()) ? new Date() : txnDate,
        },
        include: {
          createdBy: { select: { id: true, name: true } },
          payments: true,
        },
      });

      if (paidAmount > 0) {
        await tx.payment.create({
          data: {
            businessId: req.user.businessId,
            transactionId: txn.id,
            createdById: req.user.id,
            direction: input.type === 'out' ? 'INFLOW' : 'OUTFLOW',
            amount: paidAmount,
            method: 'Cash',
            note: 'Initial payment at transaction',
            paidAt: txn.date,
          },
        });
      }

      return { product: updatedProduct, txn };
    });

    res.status(201).json({
      product: formatProduct(result.product),
      transaction: formatTransaction(result.txn),
    });
  } catch (err) {
    next(err);
  }
});

// Record additional payment on a transaction (reduces dueAmount & updates outstanding payments)
router.post('/transactions/:id/payments', requireRole('OWNER', 'MANAGER', 'STAFF'), async (req, res, next) => {
  try {
    const input = paymentRecordSchema.parse(req.body);
    const result = await prisma.$transaction(async (tx) => {
      const txn = await tx.transaction.findFirst({
        where: { id: req.params.id, businessId: req.user.businessId },
      });
      if (!txn) {
        const err = new Error('Transaction not found.');
        err.status = 404;
        throw err;
      }
      if (txn.dueAmount <= 0) {
        const err = new Error('This transaction is already fully paid.');
        err.status = 400;
        throw err;
      }

      const applied = Math.min(txn.dueAmount, Math.round((input.amount + Number.EPSILON) * 100) / 100);
      const nextPaid = Math.round((txn.paidAmount + applied + Number.EPSILON) * 100) / 100;
      const nextDue = Math.max(0, Math.round((txn.totalAmount - nextPaid + Number.EPSILON) * 100) / 100);
      const paymentStatus = nextDue <= 0 ? 'PAID' : 'PARTIAL';

      const payment = await tx.payment.create({
        data: {
          businessId: req.user.businessId,
          transactionId: txn.id,
          createdById: req.user.id,
          direction: txn.type === 'out' ? 'INFLOW' : 'OUTFLOW',
          amount: applied,
          method: input.method,
          note: input.note,
          paidAt: input.paidAt ? new Date(input.paidAt) : new Date(),
        },
      });

      const updatedTxn = await tx.transaction.update({
        where: { id: txn.id },
        data: { paidAmount: nextPaid, dueAmount: nextDue, paymentStatus },
        include: {
          createdBy: { select: { id: true, name: true } },
          payments: { orderBy: { paidAt: 'desc' } },
        },
      });

      return { payment, transaction: updatedTxn };
    });

    res.status(201).json({
      payment: result.payment,
      transaction: formatTransaction(result.transaction),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/transactions/:id', requireRole('OWNER', 'MANAGER'), async (req, res, next) => {
  try {
    await prisma.$transaction(async (tx) => {
      const txn = await tx.transaction.findFirst({
        where: { id: req.params.id, businessId: req.user.businessId },
      });
      if (!txn) {
        const err = new Error('Transaction not found.');
        err.status = 404;
        throw err;
      }

      if (txn.productId) {
        const product = await tx.product.findFirst({
          where: { id: txn.productId, businessId: req.user.businessId },
        });
        if (product) {
          const reverted = txn.type === 'in'
            ? product.quantity - txn.quantity
            : product.quantity + txn.quantity;
          await tx.product.update({
            where: { id: product.id },
            data: { quantity: Math.max(0, reverted) },
          });
        }
      }

      await tx.transaction.delete({ where: { id: txn.id } });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
