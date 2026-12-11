import { apiFetch } from './api.js';
import { refreshAllData } from './inventory.js';

function parseCSVLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i += 1; }
        else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function productsToCSV(products) {
  const header = ['name', 'sku', 'category', 'unit', 'purchasePrice', 'sellingPrice', 'quantity', 'lowStockLimit', 'supplier', 'notes'];
  const rows = products.map((p) =>
    header.map((h) => {
      const val = String(p[h] ?? '');
      return val.includes(',') || val.includes('"') || val.includes('\n') ? `"${val.replace(/"/g, '""')}"` : val;
    }).join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

export function transactionsToCSV(txns) {
  const header = ['date', 'type', 'productName', 'quantity', 'unit', 'rate', 'totalAmount', 'paidAmount', 'dueAmount', 'paymentStatus', 'counterparty', 'reference', 'note'];
  const rows = txns.map((t) =>
    header.map((h) => {
      const val = String(t[h] ?? '');
      return val.includes(',') || val.includes('"') ? `"${val.replace(/"/g, '""')}"` : val;
    }).join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

export function parseProductsCSV(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { ok: false, error: 'CSV file is empty or has no data rows.' };
  const header = parseCSVLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, ''));
  const nameIdx = header.indexOf('name');
  if (nameIdx === -1) return { ok: false, error: 'CSV must have a "name" column.' };
  const idx = (key, alt) => {
    let i = header.indexOf(key);
    if (i === -1 && alt) i = header.indexOf(alt);
    return i;
  };
  const skuI = idx('sku', 'barcode');
  const catI = idx('category');
  const unitI = idx('unit');
  const ppI = idx('purchaseprice', 'costprice');
  const spI = idx('sellingprice', 'price');
  const qtyI = idx('quantity', 'qty', 'stock');
  const lowI = idx('lowstocklimit', 'lowstock', 'minstock');
  const supI = idx('supplier');
  const notesI = idx('notes', 'note');

  const products = [];
  const errors = [];
  for (let r = 1; r < lines.length; r += 1) {
    const cells = parseCSVLine(lines[r]);
    const name = cells[nameIdx];
    if (!name) { errors.push(`Row ${r + 1}: missing product name — skipped.`); continue; }
    const num = (i, dflt) => {
      if (i === -1) return dflt;
      const v = parseFloat(cells[i]);
      return Number.isFinite(v) ? v : dflt;
    };
    products.push({
      name,
      sku: skuI !== -1 ? cells[skuI] || '' : '',
      category: catI !== -1 && cells[catI] ? cells[catI] : 'General',
      unit: unitI !== -1 && cells[unitI] ? cells[unitI] : 'Piece',
      purchasePrice: Math.max(0, num(ppI, 0)),
      sellingPrice: Math.max(0, num(spI, 0)),
      quantity: Math.max(0, Math.floor(num(qtyI, 0))),
      lowStockLimit: Math.max(0, Math.floor(num(lowI, 5))),
      supplier: supI !== -1 ? cells[supI] || '' : '',
      notes: notesI !== -1 ? cells[notesI] || '' : '',
    });
  }
  return { ok: true, products, errors };
}

export async function importProducts(products) {
  try {
    const res = await apiFetch('/api/backup/import-products', {
      method: 'POST',
      body: JSON.stringify({ products }),
    });
    await refreshAllData();
    return { ok: true, added: res.added, updated: res.updated };
  } catch (err) {
    return { ok: false, error: err.message, added: 0, updated: 0 };
  }
}

export async function createBackup() {
  return apiFetch('/api/backup/export');
}

export function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function restoreBackup(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' };
  }
  const d = parsed.data;
  if (!d || !Array.isArray(d.products)) {
    return { ok: false, error: 'This file is not a Stock. Go backup file.' };
  }
  try {
    const res = await apiFetch('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify(parsed),
    });
    await refreshAllData();
    return { ok: true, products: res.products, transactions: res.transactions, expenses: res.expenses };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function resetAllData() {
  try {
    await apiFetch('/api/backup/reset', { method: 'POST' });
    await refreshAllData();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
