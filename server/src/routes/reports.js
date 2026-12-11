import express from 'express';
import { prisma } from '../config/prisma.js';
import { requireAuth, requireVerified } from '../middleware/auth.js';
import { computeFinancialAnalytics, resolveDateRange } from '../services/analyticsService.js';

const router = express.Router();

router.use(requireAuth, requireVerified);

function csvCell(val) {
  const s = String(val ?? '');
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

function toCSV(headers, rows) {
  return [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(',')),
  ].join('\n');
}

// GET /api/reports/summary?type=financial|sales|purchase|stock|profit&period=...&from=...&to=...&format=json|csv
router.get('/generate', async (req, res, next) => {
  try {
    const type = String(req.query.type || 'financial').toLowerCase();
    const format = String(req.query.format || 'json').toLowerCase();
    const range = resolveDateRange(req.query);

    if (type === 'financial' || type === 'profit') {
      const analytics = await computeFinancialAnalytics(req.user.businessId, req.query);
      if (format === 'csv') {
        const headers = [
          'Period', 'Sales Revenue', 'Cost of Goods Sold (COGS)', 'Gross Profit',
          'Purchase Expenses', 'Operating Expenses', 'Net Profit', 'Units Sold', 'Units Purchased',
        ];
        const rows = analytics.dateWiseSeries.map((r) => [
          r.key,
          r.salesRevenue.toFixed(2),
          r.cogs.toFixed(2),
          r.grossProfit.toFixed(2),
          r.purchaseExpenses.toFixed(2),
          r.operatingExpenses.toFixed(2),
          r.netProfit.toFixed(2),
          r.unitsSold,
          r.unitsPurchased,
        ]);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="stockgo-${type}-report.csv"`);
        return res.send(toCSV(headers, rows));
      }
      return res.json({ type, ...analytics });
    }

    if (type === 'sales' || type === 'purchase') {
      const txnType = type === 'sales' ? 'out' : 'in';
      const txns = await prisma.transaction.findMany({
        where: {
          businessId: req.user.businessId,
          type: txnType,
          reference: { notIn: ['ADJ', 'OPEN'] },
          date: { gte: range.start, lte: range.end },
        },
        orderBy: { date: 'desc' },
      });

      const rowsData = txns.map((t) => {
        const revenue = Number(t.totalAmount || t.quantity * t.rate);
        const cogs = txnType === 'out' ? t.quantity * (t.costRate || 0) : 0;
        const profit = txnType === 'out' ? revenue - cogs : 0;
        return {
          id: t.id,
          date: t.date,
          productName: t.productName,
          quantity: t.quantity,
          unit: t.unit,
          rate: t.rate,
          costRate: t.costRate,
          totalAmount: revenue,
          cogs,
          profit,
          paidAmount: t.paidAmount,
          dueAmount: t.dueAmount,
          paymentStatus: t.paymentStatus,
          counterparty: t.counterparty,
          reference: t.reference,
          note: t.note,
        };
      });

      if (format === 'csv') {
        const headers = txnType === 'out'
          ? ['Date', 'Product', 'Qty', 'Unit', 'Sale Rate', 'Revenue', 'COGS', 'Gross Profit', 'Paid', 'Due', 'Status', 'Customer', 'Reference']
          : ['Date', 'Product', 'Qty', 'Unit', 'Purchase Rate', 'Purchase Total', 'Paid', 'Due', 'Status', 'Supplier', 'Reference'];
        const rows = rowsData.map((r) => (
          txnType === 'out'
            ? [new Date(r.date).toISOString().slice(0, 10), r.productName, r.quantity, r.unit, r.rate.toFixed(2), r.totalAmount.toFixed(2), r.cogs.toFixed(2), r.profit.toFixed(2), r.paidAmount.toFixed(2), r.dueAmount.toFixed(2), r.paymentStatus, r.counterparty, r.reference]
            : [new Date(r.date).toISOString().slice(0, 10), r.productName, r.quantity, r.unit, r.rate.toFixed(2), r.totalAmount.toFixed(2), r.paidAmount.toFixed(2), r.dueAmount.toFixed(2), r.paymentStatus, r.counterparty, r.reference]
        ));
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="stockgo-${type}-report.csv"`);
        return res.send(toCSV(headers, rows));
      }

      return res.json({ type, range, records: rowsData });
    }

    if (type === 'stock') {
      const products = await prisma.product.findMany({
        where: { businessId: req.user.businessId },
        include: { category: { select: { name: true } } },
        orderBy: { name: 'asc' },
      });

      const records = products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        category: p.category?.name || 'Uncategorised',
        unit: p.unit,
        quantity: p.quantity,
        lowStockLimit: p.lowStockLimit,
        purchasePrice: p.purchasePrice,
        sellingPrice: p.sellingPrice,
        stockPurchaseValue: p.quantity * p.purchasePrice,
        stockRetailValue: p.quantity * p.sellingPrice,
        potentialProfit: p.quantity * (p.sellingPrice - p.purchasePrice),
        status: p.quantity === 0 ? 'Out of stock' : p.quantity <= p.lowStockLimit ? 'Low' : 'OK',
        supplier: p.supplier,
      }));

      if (format === 'csv') {
        const headers = ['Product', 'SKU', 'Category', 'Unit', 'Qty', 'Low Limit', 'Cost', 'Price', 'Stock Purchase Value', 'Retail Value', 'Potential Profit', 'Status', 'Supplier'];
        const rows = records.map((r) => [
          r.name, r.sku, r.category, r.unit, r.quantity, r.lowStockLimit,
          r.purchasePrice.toFixed(2), r.sellingPrice.toFixed(2),
          r.stockPurchaseValue.toFixed(2), r.stockRetailValue.toFixed(2), r.potentialProfit.toFixed(2),
          r.status, r.supplier,
        ]);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="stockgo-stock-report.csv"');
        return res.send(toCSV(headers, rows));
      }

      return res.json({ type, records });
    }

    return res.status(400).json({ error: 'Invalid report type. Use financial, profit, sales, purchase, or stock.' });
  } catch (err) {
    next(err);
  }
});

export default router;
