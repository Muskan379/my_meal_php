import { icon } from '../icons.js';
import { escapeHtml, toast } from '../ui.js';
import { apiFetch, getStoredToken } from '../api.js';
import { categoryBreakdown, formatMoney, formatDate } from '../store.js';
import {
  exportFinancialReportPDF,
  exportSalesOrPurchasePDF,
  exportStockSheetPDF,
  exportCategoryReportPDF,
  exportItemReportPDF,
} from '../pdf.js';

const REPORT_TABS = [
  { id: 'financial', label: 'Financial & P&L', icon: 'trending-up' },
  { id: 'sales', label: 'Sales Report', icon: 'arrow-up' },
  { id: 'purchase', label: 'Purchase Report', icon: 'arrow-down' },
  { id: 'stock', label: 'Stock Sheet', icon: 'package' },
  { id: 'category', label: 'Category Wise', icon: 'layers' },
  { id: 'item', label: 'Item History', icon: 'file-text' },
];

export function renderReports(container, { state, auth }) {
  const currency = state.settings.currency || '₹';
  const businessName = state.settings.businessName || auth.business?.name || 'Stock. Go';

  const local = container._reportsLocal || {
    tab: 'financial',
    period: 'monthly',
    from: '',
    to: '',
    selectedProductId: state.products[0]?.id || '',
    loading: false,
    cache: {},
  };
  container._reportsLocal = local;

  function queryString() {
    const p = new URLSearchParams({ period: local.period });
    if (local.period === 'custom' && local.from && local.to) {
      p.set('from', local.from);
      p.set('to', local.to);
    }
    return p.toString();
  }

  async function loadServerReport(type) {
    if (type === 'category' || type === 'item') return;
    local.loading = true;
    render();
    try {
      const data = await apiFetch(`/api/reports/generate?type=${encodeURIComponent(type)}&format=json&${queryString()}`);
      local.cache[type] = data;
    } catch (err) {
      toast(err.message || 'Could not load report', 'error');
    } finally {
      local.loading = false;
      render();
    }
  }

  async function downloadServerCsv(type) {
    try {
      const token = getStoredToken();
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`/api/reports/generate?type=${encodeURIComponent(type)}&format=csv&${queryString()}`, {
        headers,
        credentials: 'include',
      });
      if (!res.ok) throw new Error('CSV download failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stockgo-${type}-report.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast(`Downloaded ${type} CSV report`);
    } catch (err) {
      toast(err.message || 'CSV export failed', 'error');
    }
  }

  if (!local.cache[local.tab] && ['financial', 'sales', 'purchase', 'stock'].includes(local.tab) && !local.loading) {
    loadServerReport(local.tab);
  }

  function renderTabContent() {
    if (local.loading && ['financial', 'sales', 'purchase', 'stock'].includes(local.tab)) {
      return '<div class="card"><div class="empty-state">Generating report...</div></div>';
    }

    if (local.tab === 'financial') {
      const data = local.cache.financial || state.analytics;
      if (!data) return '<div class="card"><div class="empty-state">No financial data loaded.</div></div>';
      const s = data.summary || {};
      return `
        <div class="stat-grid">
          <div class="stat-card"><div class="stat-body"><span class="stat-label">Sales Revenue</span><strong class="stat-value">${escapeHtml(formatMoney(s.totalSalesRevenue || 0, currency))}</strong></div></div>
          <div class="stat-card"><div class="stat-body"><span class="stat-label">COGS</span><strong class="stat-value">${escapeHtml(formatMoney(s.cogs || 0, currency))}</strong></div></div>
          <div class="stat-card"><div class="stat-body"><span class="stat-label">Gross Profit</span><strong class="stat-value">${escapeHtml(formatMoney(s.grossProfit || 0, currency))}</strong></div></div>
          <div class="stat-card"><div class="stat-body"><span class="stat-label">Operating Expenses</span><strong class="stat-value">${escapeHtml(formatMoney(s.operatingExpenses || 0, currency))}</strong></div></div>
          <div class="stat-card"><div class="stat-body"><span class="stat-label">Net Profit</span><strong class="stat-value">${escapeHtml(formatMoney(s.netProfit || 0, currency))}</strong></div></div>
          <div class="stat-card"><div class="stat-body"><span class="stat-label">Stock Purchase Value</span><strong class="stat-value">${escapeHtml(formatMoney(s.stockPurchaseValue || 0, currency))}</strong></div></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>Profit &amp; Loss Statement</h3><span class="muted">${(data.dateWiseSeries || []).length} periods</span></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Period</th><th class="num">Revenue</th><th class="num">Purchases</th><th class="num">COGS</th>
                  <th class="num">Gross Profit</th><th class="num">Op. Expenses</th><th class="num">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                ${(data.dateWiseSeries || []).length ? data.dateWiseSeries.map((r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.label)}</strong></td>
                    <td class="num">${escapeHtml(formatMoney(r.salesRevenue, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.purchaseExpenses, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.cogs, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.grossProfit, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.operatingExpenses, currency))}</td>
                    <td class="num ${r.netProfit < 0 ? 'cell-loss' : ''}"><strong>${escapeHtml(formatMoney(r.netProfit, currency))}</strong></td>
                  </tr>
                `).join('') : '<tr><td colspan="7" class="empty">No entries in selected period.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (local.tab === 'sales' || local.tab === 'purchase') {
      const records = local.cache[local.tab]?.records || [];
      const isSale = local.tab === 'sales';
      return `
        <div class="card">
          <div class="card-head">
            <h3>${isSale ? 'Sales Transactions Report' : 'Purchase Transactions Report'}</h3>
            <span class="muted">${records.length} records</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date</th><th>Product</th><th class="num">Qty</th><th class="num">Rate</th>
                  <th class="num">Total</th>
                  ${isSale ? '<th class="num">COGS</th><th class="num">Gross Profit</th>' : '<th class="num">Paid</th><th class="num">Due</th>'}
                  <th>Status</th><th>${isSale ? 'Customer' : 'Supplier'}</th>
                </tr>
              </thead>
              <tbody>
                ${records.length ? records.map((r) => `
                  <tr>
                    <td class="muted">${escapeHtml(formatDate(r.date))}</td>
                    <td><strong>${escapeHtml(r.productName)}</strong></td>
                    <td class="num">${r.quantity}</td>
                    <td class="num">${escapeHtml(formatMoney(r.rate, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.totalAmount, currency))}</td>
                    ${isSale
                      ? `<td class="num">${escapeHtml(formatMoney(r.cogs, currency))}</td><td class="num ${r.profit < 0 ? 'cell-loss' : ''}">${escapeHtml(formatMoney(r.profit, currency))}</td>`
                      : `<td class="num">${escapeHtml(formatMoney(r.paidAmount, currency))}</td><td class="num">${escapeHtml(formatMoney(r.dueAmount, currency))}</td>`}
                    <td><span class="badge ${r.paymentStatus === 'PAID' ? 'badge-ok' : 'badge-low'}">${escapeHtml(r.paymentStatus)}</span></td>
                    <td>${escapeHtml(r.counterparty || '—')}</td>
                  </tr>
                `).join('') : '<tr><td colspan="9" class="empty">No records found for this date range.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (local.tab === 'stock') {
      const records = local.cache.stock?.records || [];
      return `
        <div class="card">
          <div class="card-head"><h3>Inventory Valuation &amp; Stock Sheet</h3><span class="muted">${records.length} products</span></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Product</th><th>Category</th><th class="num">Qty</th><th class="num">Purchase Cost</th>
                  <th class="num">Selling Price</th><th class="num">Cost Value</th><th class="num">Retail Value</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${records.length ? records.map((r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.name)}</strong></td>
                    <td><span class="cat-pill">${escapeHtml(r.category)}</span></td>
                    <td class="num">${r.quantity} <span class="muted">${escapeHtml(r.unit)}</span></td>
                    <td class="num">${escapeHtml(formatMoney(r.purchasePrice, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.sellingPrice, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.stockPurchaseValue, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.stockRetailValue, currency))}</td>
                    <td><span class="badge ${r.status === 'OK' ? 'badge-ok' : (r.status === 'Low' ? 'badge-low' : 'badge-out')}">${escapeHtml(r.status)}</span></td>
                  </tr>
                `).join('') : '<tr><td colspan="8" class="empty">No inventory items yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (local.tab === 'category') {
      const breakdown = categoryBreakdown(state.products);
      const totalVal = breakdown.reduce((s, b) => s + b.value, 0) || 1;
      return `
        <div class="card">
          <div class="card-head"><h3>Category Summary</h3><span class="muted">${breakdown.length} categories</span></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>Category</th><th class="num">Items</th><th class="num">Total Units</th><th class="num">Stock Cost Value</th><th class="num">Share</th></tr>
              </thead>
              <tbody>
                ${breakdown.length ? breakdown.map((b) => `
                  <tr>
                    <td><strong>${escapeHtml(b.category)}</strong></td>
                    <td class="num">${b.items}</td>
                    <td class="num">${b.units.toLocaleString()}</td>
                    <td class="num">${escapeHtml(formatMoney(b.value, currency))}</td>
                    <td class="num">${((b.value / totalVal) * 100).toFixed(1)}%</td>
                  </tr>
                `).join('') : '<tr><td colspan="5" class="empty">No categories to report.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // item history tab
    const prod = state.products.find((p) => p.id === local.selectedProductId) || state.products[0] || null;
    const itemTxns = prod ? state.transactions.filter((t) => t.productId === prod.id) : [];
    return `
      <div class="card item-report-card">
        <label class="field" style="max-width:360px">
          <span>Choose Product</span>
          <select id="rep-item-select">
            ${state.products.map((p) => `<option value="${escapeHtml(p.id)}" ${prod?.id === p.id ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.category)})</option>`).join('')}
          </select>
        </label>
      </div>
      ${prod ? `
        <div class="card">
          <div class="card-head">
            <h3>Movement History — ${escapeHtml(prod.name)}</h3>
            <span class="muted">Current stock: ${prod.quantity} ${escapeHtml(prod.unit)}</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>Date</th><th>Type</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Total</th><th>Party</th><th>Note</th></tr>
              </thead>
              <tbody>
                ${itemTxns.length ? itemTxns.map((t) => `
                  <tr>
                    <td class="muted">${escapeHtml(formatDate(t.date))}</td>
                    <td><span class="badge ${t.type === 'in' ? 'badge-in' : 'badge-out'}">${t.type === 'in' ? 'In' : 'Out'}</span></td>
                    <td class="num">${t.quantity}</td>
                    <td class="num">${escapeHtml(formatMoney(t.rate, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(t.totalAmount ?? (t.quantity * t.rate), currency))}</td>
                    <td>${escapeHtml(t.counterparty || '—')}</td>
                    <td class="muted">${escapeHtml(t.note || '—')}</td>
                  </tr>
                `).join('') : '<tr><td colspan="7" class="empty">No movements recorded for this product.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      ` : '<div class="card"><div class="empty-state">Add products to inspect item reports.</div></div>'}
    `;
  }

  function render() {
    const serverTab = ['financial', 'sales', 'purchase', 'stock'].includes(local.tab);

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>Reports &amp; Exports</h1>
            <p class="subtitle">Generate Financial, Sales, Purchase, Stock, Category &amp; Item PDF/CSV reports</p>
          </div>
          <div class="head-actions">
            ${serverTab ? `<button type="button" class="btn btn-ghost" id="rep-csv-btn">${icon('download', 16)} Export CSV</button>` : ''}
            <button type="button" class="btn btn-primary" id="rep-pdf-btn">${icon('download', 16)} Export PDF</button>
          </div>
        </div>

        <div class="tabs" style="overflow-x:auto">
          ${REPORT_TABS.map((t) => `
            <button type="button" class="tab ${local.tab === t.id ? 'active' : ''}" data-rep-tab="${t.id}">
              ${icon(t.icon, 16)} ${escapeHtml(t.label)}
            </button>
          `).join('')}
        </div>

        ${['financial', 'sales', 'purchase'].includes(local.tab) ? `
          <div class="card filter-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
              <div class="period-pills">
                ${['daily', 'weekly', 'monthly', 'yearly', 'all', 'custom'].map((p) => `
                  <button type="button" class="period-pill ${local.period === p ? 'active' : ''}" data-rep-period="${p}">
                    ${p === 'all' ? 'All Time' : p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                `).join('')}
              </div>
              ${local.period === 'custom' ? `
                <form id="rep-custom-form" style="display:flex;gap:8px;align-items:center">
                  <input type="date" name="from" value="${escapeHtml(local.from)}" required />
                  <span>to</span>
                  <input type="date" name="to" value="${escapeHtml(local.to)}" required />
                  <button type="submit" class="btn btn-sm btn-primary">Apply</button>
                </form>
              ` : ''}
            </div>
          </div>
        ` : ''}

        ${renderTabContent()}
      </div>
    `;

    container.querySelectorAll('[data-rep-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.tab = btn.getAttribute('data-rep-tab');
        if (['financial', 'sales', 'purchase', 'stock'].includes(local.tab)) {
          loadServerReport(local.tab);
        } else {
          render();
        }
      });
    });

    container.querySelectorAll('[data-rep-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.period = btn.getAttribute('data-rep-period');
        if (local.period === 'custom' && (!local.from || !local.to)) {
          const now = new Date();
          local.to = now.toISOString().slice(0, 10);
          local.from = new Date(now.getTime() - 29 * 86400000).toISOString().slice(0, 10);
        }
        loadServerReport(local.tab);
      });
    });

    const cf = container.querySelector('#rep-custom-form');
    if (cf) {
      cf.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(cf);
        local.from = String(fd.get('from') || '');
        local.to = String(fd.get('to') || '');
        loadServerReport(local.tab);
      });
    }

    const itemSel = container.querySelector('#rep-item-select');
    if (itemSel) {
      itemSel.addEventListener('change', (e) => {
        local.selectedProductId = e.target.value;
        render();
      });
    }

    const csvBtn = container.querySelector('#rep-csv-btn');
    if (csvBtn) csvBtn.addEventListener('click', () => downloadServerCsv(local.tab));

    container.querySelector('#rep-pdf-btn').addEventListener('click', () => {
      if (local.tab === 'financial') {
        const d = local.cache.financial || state.analytics;
        if (d) exportFinancialReportPDF(d, currency, businessName);
      } else if (local.tab === 'sales' || local.tab === 'purchase') {
        exportSalesOrPurchasePDF(local.cache[local.tab]?.records || [], local.tab, currency, businessName);
      } else if (local.tab === 'stock') {
        exportStockSheetPDF(state.products, state.categories, currency);
      } else if (local.tab === 'category') {
        exportCategoryReportPDF(categoryBreakdown(state.products), state.products, currency);
      } else if (local.tab === 'item') {
        const prod = state.products.find((p) => p.id === local.selectedProductId) || state.products[0];
        if (prod) exportItemReportPDF(prod, state.transactions, currency);
      }
    });
  }

  render();
}
