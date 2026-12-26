import { apiFetch } from './api.js';

export const UNITS = ['Piece', 'Kg', 'Gram', 'Litre', 'ml', 'Metre', 'Box', 'Pack', 'Dozen', 'Bag'];

const state = {
  products: [],
  categories: [],
  transactions: [],
  expenses: [],
  settings: { businessName: 'Stock. Go', currency: '$', lowStockGlobal: 10, ownerName: '' },
  analytics: null,
  loaded: false,
  loading: false,
};

const listeners = new Set();

export function subscribeStore(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getStoreState() {
  return state;
}

export function updateStore(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(state));
}

export function resetStore() {
  Object.assign(state, {
    products: [],
    categories: [],
    transactions: [],
    expenses: [],
    settings: { businessName: 'Stock. Go', currency: '$', lowStockGlobal: 10, ownerName: '' },
    analytics: null,
    loaded: false,
    loading: false,
  });
  listeners.forEach((fn) => fn(state));
}

export async function refreshAllData(analyticsQuery = { period: 'monthly' }) {
  updateStore({ loading: true });
  try {
    const qs = new URLSearchParams(
      Object.entries(analyticsQuery || {}).filter(([, v]) => v !== undefined && v !== ''),
    ).toString();
    const [prodRes, catRes, txnRes, expRes, setRes, anaRes] = await Promise.all([
      apiFetch('/api/products'),
      apiFetch('/api/categories'),
      apiFetch('/api/transactions'),
      apiFetch('/api/expenses'),
      apiFetch('/api/settings'),
      apiFetch(`/api/analytics/financial${qs ? `?${qs}` : ''}`),
    ]);
    updateStore({
      products: prodRes.products || [],
      categories: catRes.categories || [],
      transactions: txnRes.transactions || [],
      expenses: expRes.expenses || [],
      settings: setRes.settings || {},
      analytics: anaRes,
      loaded: true,
      loading: false,
    });
    return { ok: true };
  } catch (err) {
    updateStore({ loading: false });
    return { ok: false, error: err.message };
  }
}

export async function refreshAnalytics(query = { period: 'monthly' }) {
  try {
    const qs = new URLSearchParams(
      Object.entries(query || {}).filter(([, v]) => v !== undefined && v !== ''),
    ).toString();
    const anaRes = await apiFetch(`/api/analytics/financial${qs ? `?${qs}` : ''}`);
    updateStore({ analytics: anaRes });
    return { ok: true, data: anaRes };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function saveProduct(data) {
  try {
    const payload = {
      name: data.name,
      sku: data.sku || '',
      category: data.category,
      unit: data.unit || 'Piece',
      purchasePrice: Number(data.purchasePrice),
      sellingPrice: Number(data.sellingPrice),
      quantity: Number(data.quantity),
      lowStockLimit: Number(data.lowStockLimit) || 0,
      supplier: data.supplier || '',
      notes: data.notes || '',
    };
    const res = data.id
      ? await apiFetch(`/api/products/${data.id}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await apiFetch('/api/products', { method: 'POST', body: JSON.stringify(payload) });
    await refreshAllData();
    return { ok: true, product: res.product };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function saveProductsBulk(products) {
  try {
    const res = await apiFetch('/api/products/bulk', {
      method: 'POST',
      body: JSON.stringify({ products }),
    });
    await refreshAllData();
    return { ok: true, count: res.count };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function deleteProduct(id) {
  try {
    await apiFetch(`/api/products/${id}`, { method: 'DELETE' });
    await refreshAllData();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function stockMove({ type, productId, quantity, rate, paidAmount, counterparty, reference, note, date }) {
  try {
    const res = await apiFetch('/api/transactions/move', {
      method: 'POST',
      body: JSON.stringify({
        type,
        productId,
        quantity: Number(quantity),
        rate: rate !== undefined && rate !== '' ? Number(rate) : undefined,
        paidAmount: paidAmount !== undefined && paidAmount !== '' ? Number(paidAmount) : undefined,
        counterparty: counterparty || '',
        reference: reference || '',
        note: note || '',
        date,
      }),
    });
    await refreshAllData();
    return { ok: true, product: res.product, txn: res.transaction };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function recordTransactionPayment(transactionId, payload) {
  try {
    const res = await apiFetch(`/api/transactions/${transactionId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await refreshAllData();
    return { ok: true, transaction: res.transaction };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function deleteTransaction(id) {
  try {
    await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
    await refreshAllData();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function addCategory(name) {
  try {
    const res = await apiFetch('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim() }),
    });
    await refreshAllData();
    return { ok: true, category: res.category };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function renameCategory(oldName, newName) {
  try {
    const res = await apiFetch('/api/categories/rename', {
      method: 'PATCH',
      body: JSON.stringify({ oldName, newName: newName.trim() }),
    });
    await refreshAllData();
    return { ok: true, category: res.category };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function deleteCategory(name) {
  try {
    await apiFetch(`/api/categories/${encodeURIComponent(name)}`, { method: 'DELETE' });
    await refreshAllData();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function saveExpense(payload) {
  try {
    const res = await apiFetch('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await refreshAllData();
    return { ok: true, expense: res.expense };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function payExpense(id, payload) {
  try {
    const res = await apiFetch(`/api/expenses/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await refreshAllData();
    return { ok: true, expense: res.expense };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function deleteExpense(id) {
  try {
    await apiFetch(`/api/expenses/${id}`, { method: 'DELETE' });
    await refreshAllData();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function saveSettings(next) {
  try {
    const res = await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(next),
    });
    updateStore({ settings: res.settings });
    return { ok: true, settings: res.settings };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function computeStats(products, transactions) {
  const totalProducts = products.length;
  const totalUnits = products.reduce((s, p) => s + p.quantity, 0);
  const stockValue = products.reduce((s, p) => s + p.quantity * p.purchasePrice, 0);
  const retailValue = products.reduce((s, p) => s + p.quantity * p.sellingPrice, 0);
  const lowStock = products.filter((p) => p.quantity > 0 && p.quantity <= p.lowStockLimit);
  const outOfStock = products.filter((p) => p.quantity === 0);

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthTxns = transactions.filter((t) => new Date(t.date) >= monthStart);
  const stockInMonth = monthTxns.filter((t) => t.type === 'in').reduce((s, t) => s + t.quantity, 0);
  const stockOutMonth = monthTxns.filter((t) => t.type === 'out').reduce((s, t) => s + t.quantity, 0);

  return {
    totalProducts,
    totalUnits,
    stockValue,
    retailValue,
    potentialProfit: retailValue - stockValue,
    lowStock,
    outOfStock,
    alerts: [...outOfStock, ...lowStock],
    stockInMonth,
    stockOutMonth,
    monthTxns,
  };
}

export function recentTransactions(transactions, n = 8) {
  return [...transactions]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, n);
}

export function dailyMovement(transactions, days = 14) {
  const out = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    let inQty = 0;
    let outQty = 0;
    transactions.forEach((t) => {
      if (String(t.date).slice(0, 10) === key) {
        if (t.type === 'in') inQty += t.quantity;
        else if (t.type === 'out') outQty += t.quantity;
      }
    });
    out.push({ label: `${d.getDate()}/${d.getMonth() + 1}`, inQty, outQty });
  }
  return out;
}

export function categoryBreakdown(products) {
  const map = new Map();
  products.forEach((p) => {
    const cur = map.get(p.category) || { category: p.category, units: 0, value: 0, items: 0 };
    cur.units += p.quantity;
    cur.value += p.quantity * p.purchasePrice;
    cur.items += 1;
    map.set(p.category, cur);
  });
  return [...map.values()].sort((a, b) => b.value - a.value);
}

export function topSelling(transactions, n = 5) {
  const map = new Map();
  transactions
    .filter((t) => t.type === 'out' && t.reference !== 'ADJ')
    .forEach((t) => {
      const key = t.productId || t.productName;
      const cur = map.get(key) || { name: t.productName, qty: 0, revenue: 0 };
      cur.qty += t.quantity;
      cur.revenue += t.quantity * (t.rate || 0);
      map.set(key, cur);
    });
  return [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, n);
}

export function formatMoney(value, currency = '$') {
  const num = Number(value || 0);
  const sign = num < 0 ? '-' : '';
  return `${sign}${currency}${Math.abs(num).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso) {
  const d = new Date(iso);
  return `${d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}
