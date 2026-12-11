import { prisma } from '../config/prisma.js';

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

export function resolveDateRange({ period = 'monthly', from, to }) {
  const now = new Date();
  let start;
  let end = endOfDay(now);
  let bucket = 'day';

  if (period === 'custom' && (from || to)) {
    start = from ? startOfDay(new Date(from)) : new Date(2000, 0, 1);
    end = to ? endOfDay(new Date(to)) : endOfDay(now);
    const diffDays = Math.ceil((end - start) / 86400000);
    bucket = diffDays > 180 ? 'month' : 'day';
    return { period, start, end, bucket };
  }

  switch (period) {
    case 'daily': {
      // Last 14 days by day, with today's numbers highlighted or exact selected day
      start = startOfDay(from ? new Date(from) : now);
      end = endOfDay(to ? new Date(to) : (from ? new Date(from) : now));
      bucket = 'day';
      break;
    }
    case 'weekly': {
      const s = new Date(now);
      s.setDate(s.getDate() - 6);
      start = startOfDay(s);
      bucket = 'day';
      break;
    }
    case 'yearly': {
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      bucket = 'month';
      break;
    }
    case 'all': {
      start = new Date(2000, 0, 1, 0, 0, 0, 0);
      bucket = 'month';
      break;
    }
    case 'monthly':
    default: {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      bucket = 'day';
      break;
    }
  }

  return { period, start, end, bucket };
}

function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function getBucketKey(date, bucket) {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  if (bucket === 'year') return `${y}`;
  if (bucket === 'month') return `${y}-${m}`;
  if (bucket === 'week') {
    const tmp = startOfDay(d);
    const dow = tmp.getDay();
    tmp.setDate(tmp.getDate() - (dow === 0 ? 6 : dow - 1));
    return tmp.toISOString().slice(0, 10);
  }
  return `${y}-${m}-${day}`;
}

function formatBucketLabel(key, bucket) {
  if (bucket === 'year') return key;
  if (bucket === 'month') {
    const [y, m] = key.split('-');
    const d = new Date(Number(y), Number(m) - 1, 1);
    return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
  }
  const [y, m, day] = key.split('-');
  const d = new Date(Number(y), Number(m) - 1, Number(day));
  return d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
}

export async function computeFinancialAnalytics(businessId, query = {}) {
  const { period = 'monthly', from, to, groupBy } = query;
  const range = resolveDateRange({ period, from, to });
  const bucket = groupBy || range.bucket;

  const [products, allTxns, allExpenses] = await Promise.all([
    prisma.product.findMany({
      where: { businessId },
      include: { category: { select: { name: true } } },
    }),
    prisma.transaction.findMany({
      where: { businessId },
      orderBy: { date: 'desc' },
      include: {
        product: { select: { id: true, name: true, purchasePrice: true, category: { select: { name: true } } } },
        createdBy: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.expense.findMany({
      where: { businessId },
      orderBy: { date: 'desc' },
    }),
  ]);

  const txnsInRange = allTxns.filter((t) => {
    const dt = new Date(t.date);
    return dt >= range.start && dt <= range.end;
  });

  const expensesInRange = allExpenses.filter((e) => {
    const dt = new Date(e.date);
    return dt >= range.start && dt <= range.end;
  });

  // 1. Period Financial Metrics (strictly from real transactions & expenses)
  let totalSalesRevenue = 0;
  let purchaseExpenses = 0;
  let openingStockValueRecorded = 0;
  let cogs = 0;
  let unitsSold = 0;
  let unitsPurchased = 0;
  let salesCount = 0;
  let purchasesCount = 0;
  let cashCollectedFromSales = 0;
  let cashPaidForPurchases = 0;

  const seriesMap = new Map();
  const ensureBucket = (dateVal) => {
    const key = getBucketKey(dateVal, bucket);
    if (!seriesMap.has(key)) {
      seriesMap.set(key, {
        key,
        label: formatBucketLabel(key, bucket),
        salesRevenue: 0,
        purchaseExpenses: 0,
        cogs: 0,
        grossProfit: 0,
        operatingExpenses: 0,
        netProfit: 0,
        unitsSold: 0,
        unitsPurchased: 0,
      });
    }
    return seriesMap.get(key);
  };

  // Pre-seed continuous days/months for clean charts when range is bounded
  if (bucket === 'day') {
    const spanDays = Math.ceil((range.end - range.start) / 86400000);
    if (spanDays >= 1 && spanDays <= 45) {
      for (let i = 0; i < spanDays; i += 1) {
        const d = new Date(range.start);
        d.setDate(d.getDate() + i);
        ensureBucket(d);
      }
    }
  } else if (bucket === 'month') {
    const cur = new Date(range.start.getFullYear(), range.start.getMonth(), 1);
    const limit = new Date(range.end.getFullYear(), range.end.getMonth(), 1);
    let guard = 0;
    while (cur <= limit && guard < 24) {
      ensureBucket(cur);
      cur.setMonth(cur.getMonth() + 1);
      guard += 1;
    }
  }

  const productProfitMap = new Map();

  for (const t of txnsInRange) {
    const isAdjustment = t.reference === 'ADJ' || t.type === 'adjustment';
    const isOpening = t.reference === 'OPEN';
    const amount = Number(t.totalAmount || t.quantity * (t.rate || 0));
    const unitCost = Number(t.costRate > 0 ? t.costRate : (t.product?.purchasePrice || 0));
    const bucketRow = ensureBucket(t.date);

    if (t.type === 'out' && !isAdjustment) {
      const txnCogs = t.quantity * unitCost;
      totalSalesRevenue += amount;
      cogs += txnCogs;
      unitsSold += t.quantity;
      salesCount += 1;
      cashCollectedFromSales += Number(t.paidAmount || 0);

      bucketRow.salesRevenue += amount;
      bucketRow.cogs += txnCogs;
      bucketRow.unitsSold += t.quantity;

      const pKey = t.productId || t.productName;
      const prev = productProfitMap.get(pKey) || {
        productId: t.productId,
        productName: t.productName,
        category: t.product?.category?.name || 'Uncategorised',
        unitsSold: 0,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
      };
      prev.unitsSold += t.quantity;
      prev.revenue += amount;
      prev.cogs += txnCogs;
      prev.grossProfit = prev.revenue - prev.cogs;
      productProfitMap.set(pKey, prev);
    } else if (t.type === 'in' && !isAdjustment) {
      if (isOpening) {
        openingStockValueRecorded += amount;
      } else {
        purchaseExpenses += amount;
        unitsPurchased += t.quantity;
        purchasesCount += 1;
        cashPaidForPurchases += Number(t.paidAmount || 0);
        bucketRow.purchaseExpenses += amount;
        bucketRow.unitsPurchased += t.quantity;
      }
    }
  }

  let operatingExpenses = 0;
  let cashPaidForExpenses = 0;
  const expenseByCategoryMap = new Map();
  for (const exp of expensesInRange) {
    operatingExpenses += Number(exp.amount || 0);
    cashPaidForExpenses += Number(exp.paidAmount || 0);
    const bucketRow = ensureBucket(exp.date);
    bucketRow.operatingExpenses += Number(exp.amount || 0);

    const cat = exp.category || 'General';
    expenseByCategoryMap.set(cat, (expenseByCategoryMap.get(cat) || 0) + Number(exp.amount || 0));
  }

  const dateWiseSeries = [...seriesMap.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((row) => {
      const grossProfit = row.salesRevenue - row.cogs;
      const netProfit = grossProfit - row.operatingExpenses;
      return {
        ...row,
        salesRevenue: round2(row.salesRevenue),
        purchaseExpenses: round2(row.purchaseExpenses),
        cogs: round2(row.cogs),
        grossProfit: round2(grossProfit),
        operatingExpenses: round2(row.operatingExpenses),
        netProfit: round2(netProfit),
      };
    });

  const grossProfit = totalSalesRevenue - cogs;
  const netProfit = grossProfit - operatingExpenses;
  const grossMarginPct = totalSalesRevenue > 0 ? (grossProfit / totalSalesRevenue) * 100 : 0;
  const netMarginPct = totalSalesRevenue > 0 ? (netProfit / totalSalesRevenue) * 100 : 0;

  // 2. Current Stock Purchase Value & Outstanding Payments (current real ledger state)
  const stockPurchaseValue = products.reduce((s, p) => s + p.quantity * p.purchasePrice, 0);
  const stockRetailValue = products.reduce((s, p) => s + p.quantity * p.sellingPrice, 0);

  const outstandingReceivables = allTxns
    .filter((t) => t.type === 'out' && t.dueAmount > 0)
    .reduce((s, t) => s + Number(t.dueAmount || 0), 0);
  const outstandingPurchasePayables = allTxns
    .filter((t) => t.type === 'in' && t.dueAmount > 0)
    .reduce((s, t) => s + Number(t.dueAmount || 0), 0);
  const outstandingExpensePayables = allExpenses
    .filter((e) => e.dueAmount > 0)
    .reduce((s, e) => s + Number(e.dueAmount || 0), 0);
  const outstandingPayables = outstandingPurchasePayables + outstandingExpensePayables;

  // 3. Monthly Comparisons (last 12 months)
  const monthlyMap = new Map();
  const now = new Date();
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    monthlyMap.set(key, {
      key,
      label: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      salesRevenue: 0,
      purchaseExpenses: 0,
      cogs: 0,
      grossProfit: 0,
      operatingExpenses: 0,
      netProfit: 0,
      unitsSold: 0,
      unitsPurchased: 0,
    });
  }
  for (const t of allTxns) {
    const isAdj = t.reference === 'ADJ' || t.type === 'adjustment';
    const isOpen = t.reference === 'OPEN';
    if (isAdj || isOpen) continue;
    const key = getBucketKey(t.date, 'month');
    const row = monthlyMap.get(key);
    if (!row) continue;
    const amount = Number(t.totalAmount || t.quantity * (t.rate || 0));
    const unitCost = Number(t.costRate > 0 ? t.costRate : (t.product?.purchasePrice || 0));
    if (t.type === 'out') {
      row.salesRevenue += amount;
      row.cogs += t.quantity * unitCost;
      row.unitsSold += t.quantity;
    } else if (t.type === 'in') {
      row.purchaseExpenses += amount;
      row.unitsPurchased += t.quantity;
    }
  }
  for (const exp of allExpenses) {
    const key = getBucketKey(exp.date, 'month');
    const row = monthlyMap.get(key);
    if (row) row.operatingExpenses += Number(exp.amount || 0);
  }
  const monthlyComparison = [...monthlyMap.values()].map((r) => {
    const gp = r.salesRevenue - r.cogs;
    const np = gp - r.operatingExpenses;
    return {
      ...r,
      salesRevenue: round2(r.salesRevenue),
      purchaseExpenses: round2(r.purchaseExpenses),
      cogs: round2(r.cogs),
      grossProfit: round2(gp),
      operatingExpenses: round2(r.operatingExpenses),
      netProfit: round2(np),
    };
  });

  // 4. Annual Summaries
  const annualMap = new Map();
  const ensureYear = (y) => {
    const key = String(y);
    if (!annualMap.has(key)) {
      annualMap.set(key, {
        year: key,
        salesRevenue: 0,
        purchaseExpenses: 0,
        cogs: 0,
        grossProfit: 0,
        operatingExpenses: 0,
        netProfit: 0,
        unitsSold: 0,
        unitsPurchased: 0,
      });
    }
    return annualMap.get(key);
  };
  for (const t of allTxns) {
    const isAdj = t.reference === 'ADJ' || t.type === 'adjustment';
    const isOpen = t.reference === 'OPEN';
    if (isAdj || isOpen) continue;
    const row = ensureYear(new Date(t.date).getFullYear());
    const amount = Number(t.totalAmount || t.quantity * (t.rate || 0));
    const unitCost = Number(t.costRate > 0 ? t.costRate : (t.product?.purchasePrice || 0));
    if (t.type === 'out') {
      row.salesRevenue += amount;
      row.cogs += t.quantity * unitCost;
      row.unitsSold += t.quantity;
    } else if (t.type === 'in') {
      row.purchaseExpenses += amount;
      row.unitsPurchased += t.quantity;
    }
  }
  for (const exp of allExpenses) {
    const row = ensureYear(new Date(exp.date).getFullYear());
    row.operatingExpenses += Number(exp.amount || 0);
  }
  const annualSummary = [...annualMap.values()]
    .sort((a, b) => b.year.localeCompare(a.year))
    .map((r) => {
      const gp = r.salesRevenue - r.cogs;
      const np = gp - r.operatingExpenses;
      return {
        ...r,
        salesRevenue: round2(r.salesRevenue),
        purchaseExpenses: round2(r.purchaseExpenses),
        cogs: round2(r.cogs),
        grossProfit: round2(gp),
        operatingExpenses: round2(r.operatingExpenses),
        netProfit: round2(np),
      };
    });

  const topProfitableProducts = [...productProfitMap.values()]
    .map((p) => ({
      ...p,
      revenue: round2(p.revenue),
      cogs: round2(p.cogs),
      grossProfit: round2(p.grossProfit),
      marginPct: p.revenue > 0 ? round2((p.grossProfit / p.revenue) * 100) : 0,
    }))
    .sort((a, b) => b.grossProfit - a.grossProfit)
    .slice(0, 10);

  const expensesByCategory = [...expenseByCategoryMap.entries()]
    .map(([category, amount]) => ({ category, amount: round2(amount) }))
    .sort((a, b) => b.amount - a.amount);

  return {
    range: {
      period: range.period,
      from: range.start.toISOString(),
      to: range.end.toISOString(),
      bucket,
    },
    summary: {
      totalSalesRevenue: round2(totalSalesRevenue),
      purchaseExpenses: round2(purchaseExpenses),
      openingStockValueRecorded: round2(openingStockValueRecorded),
      cogs: round2(cogs),
      grossProfit: round2(grossProfit),
      grossMarginPct: round2(grossMarginPct),
      operatingExpenses: round2(operatingExpenses),
      netProfit: round2(netProfit),
      netMarginPct: round2(netMarginPct),
      stockPurchaseValue: round2(stockPurchaseValue),
      stockRetailValue: round2(stockRetailValue),
      potentialInventoryProfit: round2(stockRetailValue - stockPurchaseValue),
      outstandingReceivables: round2(outstandingReceivables),
      outstandingPayables: round2(outstandingPayables),
      totalOutstanding: round2(outstandingReceivables + outstandingPayables),
      cashCollectedFromSales: round2(cashCollectedFromSales),
      cashPaidOut: round2(cashPaidForPurchases + cashPaidForExpenses),
      unitsSold,
      unitsPurchased,
      salesCount,
      purchasesCount,
      expensesCount: expensesInRange.length,
    },
    dateWiseSeries,
    monthlyComparison,
    annualSummary,
    topProfitableProducts,
    expensesByCategory,
    outstandingTransactions: allTxns
      .filter((t) => t.dueAmount > 0)
      .slice(0, 50),
  };
}
