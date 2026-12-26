import { icon } from '../icons.js';
import { escapeHtml, toast, confirmDialog } from '../ui.js';
import {
  refreshAnalytics,
  saveExpense,
  payExpense,
  deleteExpense,
  recordTransactionPayment,
  formatMoney,
  formatDate,
} from '../store.js';
import { renderProfitLossChart, renderSalesTrendChart } from '../charts.js';
import { exportFinancialReportPDF } from '../pdf.js';

const PERIODS = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'yearly', label: 'Yearly' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom Range' },
];

export function renderAnalytics(container, { state, auth }) {
  const currency = state.settings.currency || '₹';
  const businessName = state.settings.businessName || auth.business?.name || 'Stock. Go';
  const local = container._analyticsLocal || {
    period: 'monthly',
    from: '',
    to: '',
    tab: 'overview',
    loading: false,
    expenseModal: false,
    paymentModal: null, // { kind: 'txn'|'expense', item }
  };
  container._analyticsLocal = local;

  const analytics = state.analytics;
  const s = analytics?.summary || {};
  const expenses = state.expenses || [];
  const outstandingTxns = analytics?.outstandingTransactions || [];
  const outstandingExpenses = expenses.filter((e) => Number(e.dueAmount || 0) > 0);

  async function loadPeriod(query) {
    local.loading = true;
    render();
    const res = await refreshAnalytics(query);
    if (!res.ok) toast(res.error || 'Failed to load analytics', 'error');
    local.loading = false;
    render();
  }

  function renderModal() {
    if (local.expenseModal) {
      const today = new Date().toISOString().slice(0, 10);
      return `
        <div class="modal-overlay" id="an-modal-overlay">
          <div class="modal">
            <div class="modal-head">
              <h2>Record Business Expense</h2>
              <button type="button" class="icon-btn" id="an-modal-close">${icon('x', 18)}</button>
            </div>
            <form id="expense-form">
              <div class="modal-body">
                <div class="form-grid">
                  <label class="field">
                    <span>Title *</span>
                    <input name="title" required placeholder="e.g. Shop Rent, Electricity, Delivery" />
                  </label>
                  <label class="field">
                    <span>Category *</span>
                    <input name="category" required value="General" placeholder="Rent, Utilities, Salary..." />
                  </label>
                  <label class="field">
                    <span>Amount (${escapeHtml(currency)}) *</span>
                    <input name="amount" type="number" min="0.01" step="0.01" required placeholder="0.00" />
                  </label>
                  <label class="field">
                    <span>Paid Now (${escapeHtml(currency)})</span>
                    <input name="paidAmount" type="number" min="0" step="0.01" placeholder="Leave blank = full paid" />
                  </label>
                  <label class="field">
                    <span>Date *</span>
                    <input name="date" type="date" value="${today}" required />
                  </label>
                  <label class="field">
                    <span>Vendor / Payee</span>
                    <input name="vendor" placeholder="Optional" />
                  </label>
                  <label class="field full">
                    <span>Notes</span>
                    <input name="notes" placeholder="Optional details" />
                  </label>
                </div>
              </div>
              <div class="modal-actions">
                <button type="button" class="btn btn-ghost" id="an-modal-cancel">Cancel</button>
                <button type="submit" class="btn btn-primary">Save Expense</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (local.paymentModal) {
      const { kind, item } = local.paymentModal;
      const due = Number(item.dueAmount || 0);
      return `
        <div class="modal-overlay" id="an-modal-overlay">
          <div class="modal">
            <div class="modal-head">
              <h2>${kind === 'txn' ? 'Record Transaction Payment' : 'Pay Operating Expense'}</h2>
              <button type="button" class="icon-btn" id="an-modal-close">${icon('x', 18)}</button>
            </div>
            <form id="an-pay-form">
              <div class="modal-body">
                <p class="muted" style="margin-bottom:12px">
                  <strong>${escapeHtml(kind === 'txn' ? item.productName : item.title)}</strong> —
                  Outstanding balance: <strong>${escapeHtml(formatMoney(due, currency))}</strong>
                </p>
                <div class="form-grid">
                  <label class="field">
                    <span>Payment Amount (${escapeHtml(currency)}) *</span>
                    <input name="amount" type="number" min="0.01" max="${due}" step="0.01" value="${due.toFixed(2)}" required />
                  </label>
                  <label class="field">
                    <span>Payment Method</span>
                    <select name="method">
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI / Wallet</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="CARD">Card</option>
                    </select>
                  </label>
                  <label class="field full">
                    <span>Note</span>
                    <input name="note" placeholder="Optional payment reference" />
                  </label>
                </div>
              </div>
              <div class="modal-actions">
                <button type="button" class="btn btn-ghost" id="an-modal-cancel">Cancel</button>
                <button type="submit" class="btn btn-primary">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    return '';
  }

  function renderTabBody() {
    if (!analytics) {
      return '<div class="card"><div class="empty-state">Loading financial analytics...</div></div>';
    }

    if (local.tab === 'overview') {
      return `
        <div class="grid-2">
          <div class="card">
            <div class="card-head">
              <h3>Profit &amp; Loss Comparison</h3>
              <span class="muted">Revenue vs Costs vs Net Profit</span>
            </div>
            ${renderProfitLossChart(analytics.dateWiseSeries, currency)}
          </div>
          <div class="card">
            <div class="card-head">
              <h3>Sales Trend</h3>
              <span class="muted">${escapeHtml(analytics.range?.bucket || 'day')} buckets</span>
            </div>
            ${renderSalesTrendChart(analytics.dateWiseSeries, currency)}
          </div>
        </div>

        <div class="grid-2" style="margin-top:18px">
          <div class="card">
            <div class="card-head">
              <h3>Top Profitable Products</h3>
              <span class="muted">By gross profit (Revenue − COGS)</span>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th class="num">Sold</th>
                    <th class="num">Revenue</th>
                    <th class="num">COGS</th>
                    <th class="num">Gross Profit</th>
                    <th class="num">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  ${(analytics.topProfitableProducts || []).length ? analytics.topProfitableProducts.map((p) => `
                    <tr>
                      <td><strong>${escapeHtml(p.productName)}</strong><div class="muted" style="font-size:11.5px">${escapeHtml(p.category)}</div></td>
                      <td class="num">${p.unitsSold}</td>
                      <td class="num">${escapeHtml(formatMoney(p.revenue, currency))}</td>
                      <td class="num">${escapeHtml(formatMoney(p.cogs, currency))}</td>
                      <td class="num ${p.grossProfit < 0 ? 'cell-loss' : ''}">${escapeHtml(formatMoney(p.grossProfit, currency))}</td>
                      <td class="num">${Number(p.marginPct || 0).toFixed(1)}%</td>
                    </tr>
                  `).join('') : '<tr><td colspan="6" class="empty">No sales recorded in this period.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <h3>Expense Breakdown</h3>
              <span class="muted">${analytics.summary?.expensesCount || 0} entries</span>
            </div>
            <div class="table-wrap" style="margin-bottom:14px">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th class="num">Total Expense</th>
                  </tr>
                </thead>
                <tbody>
                  ${(analytics.expensesByCategory || []).length ? analytics.expensesByCategory.map((c) => `
                    <tr>
                      <td><strong>${escapeHtml(c.category)}</strong></td>
                      <td class="num">${escapeHtml(formatMoney(c.amount, currency))}</td>
                    </tr>
                  `).join('') : '<tr><td colspan="2" class="empty">No operating expenses in this period.</td></tr>'}
                </tbody>
              </table>
            </div>

            <div class="card-head" style="margin-top:8px">
              <h3>Recent Operating Expenses</h3>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Date</th>
                    <th class="num">Amount</th>
                    <th class="num">Due</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  ${expenses.slice(0, 6).length ? expenses.slice(0, 6).map((exp) => `
                    <tr>
                      <td><strong>${escapeHtml(exp.title)}</strong><div class="muted" style="font-size:11.5px">${escapeHtml(exp.category)}</div></td>
                      <td>${escapeHtml(formatDate(exp.date))}</td>
                      <td class="num">${escapeHtml(formatMoney(exp.amount, currency))}</td>
                      <td class="num">${Number(exp.dueAmount || 0) > 0 ? escapeHtml(formatMoney(exp.dueAmount, currency)) : '<span class="badge badge-ok">Paid</span>'}</td>
                      <td class="actions-col">
                        <button type="button" class="icon-btn danger" data-del-exp="${escapeHtml(exp.id)}" title="Delete expense">${icon('trash-2', 14)}</button>
                      </td>
                    </tr>
                  `).join('') : '<tr><td colspan="5" class="empty">No expenses recorded yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    if (local.tab === 'ledger') {
      const series = analytics.dateWiseSeries || [];
      return `
        <div class="card">
          <div class="card-head">
            <h3>Date-Wise Income, Expenses &amp; Net Profit</h3>
            <span class="muted">${series.length} period buckets</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date / Bucket</th>
                  <th class="num">Units Sold</th>
                  <th class="num">Sales Revenue</th>
                  <th class="num">Purchases</th>
                  <th class="num">COGS</th>
                  <th class="num">Gross Profit</th>
                  <th class="num">Op. Expenses</th>
                  <th class="num">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                ${series.length ? series.map((r) => `
                  <tr>
                    <td><strong>${escapeHtml(r.label)}</strong></td>
                    <td class="num">${r.unitsSold}</td>
                    <td class="num">${escapeHtml(formatMoney(r.salesRevenue, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.purchaseExpenses, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.cogs, currency))}</td>
                    <td class="num ${r.grossProfit < 0 ? 'cell-loss' : ''}">${escapeHtml(formatMoney(r.grossProfit, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(r.operatingExpenses, currency))}</td>
                    <td class="num ${r.netProfit < 0 ? 'cell-loss' : ''}"><strong>${escapeHtml(formatMoney(r.netProfit, currency))}</strong></td>
                  </tr>
                `).join('') : '<tr><td colspan="8" class="empty">No records in selected date range.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    if (local.tab === 'comparisons') {
      return `
        <div class="card" style="margin-bottom:18px">
          <div class="card-head">
            <h3>12-Month Performance Comparison</h3>
            <span class="muted">Monthly revenue, COGS, operating expenses &amp; net profit</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th class="num">Sales Revenue</th>
                  <th class="num">Purchases</th>
                  <th class="num">COGS</th>
                  <th class="num">Gross Profit</th>
                  <th class="num">Expenses</th>
                  <th class="num">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                ${(analytics.monthlyComparison || []).map((m) => `
                  <tr>
                    <td><strong>${escapeHtml(m.label)}</strong></td>
                    <td class="num">${escapeHtml(formatMoney(m.salesRevenue, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(m.purchaseExpenses, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(m.cogs, currency))}</td>
                    <td class="num ${m.grossProfit < 0 ? 'cell-loss' : ''}">${escapeHtml(formatMoney(m.grossProfit, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(m.operatingExpenses, currency))}</td>
                    <td class="num ${m.netProfit < 0 ? 'cell-loss' : ''}"><strong>${escapeHtml(formatMoney(m.netProfit, currency))}</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>Annual Financial Summary</h3>
            <span class="muted">Year-over-year totals</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Year</th>
                  <th class="num">Units Sold</th>
                  <th class="num">Sales Revenue</th>
                  <th class="num">Purchases</th>
                  <th class="num">COGS</th>
                  <th class="num">Gross Profit</th>
                  <th class="num">Op. Expenses</th>
                  <th class="num">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                ${(analytics.annualSummary || []).length ? analytics.annualSummary.map((y) => `
                  <tr>
                    <td><strong>${escapeHtml(y.year)}</strong></td>
                    <td class="num">${y.unitsSold}</td>
                    <td class="num">${escapeHtml(formatMoney(y.salesRevenue, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(y.purchaseExpenses, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(y.cogs, currency))}</td>
                    <td class="num ${y.grossProfit < 0 ? 'cell-loss' : ''}">${escapeHtml(formatMoney(y.grossProfit, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(y.operatingExpenses, currency))}</td>
                    <td class="num ${y.netProfit < 0 ? 'cell-loss' : ''}"><strong>${escapeHtml(formatMoney(y.netProfit, currency))}</strong></td>
                  </tr>
                `).join('') : '<tr><td colspan="8" class="empty">No annual data yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    // outstanding tab
    return `
      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <h3>Unpaid Sales &amp; Purchase Dues</h3>
            <span class="muted">Recv ${escapeHtml(formatMoney(s.outstandingReceivables || 0, currency))} · Pay ${escapeHtml(formatMoney(s.outstandingPayables || 0, currency))}</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Item / Counterparty</th>
                  <th>Type</th>
                  <th class="num">Total</th>
                  <th class="num">Due</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${outstandingTxns.length ? outstandingTxns.map((t) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(t.productName)}</strong>
                      <div class="muted" style="font-size:11.5px">${escapeHtml(t.counterparty || formatDate(t.date))}</div>
                    </td>
                    <td><span class="badge ${t.type === 'out' ? 'badge-out' : 'badge-in'}">${t.type === 'out' ? 'Receivable' : 'Payable'}</span></td>
                    <td class="num">${escapeHtml(formatMoney(t.totalAmount ?? (t.quantity * t.rate), currency))}</td>
                    <td class="num cell-loss">${escapeHtml(formatMoney(t.dueAmount, currency))}</td>
                    <td>
                      <button type="button" class="btn btn-sm btn-primary" data-pay-txn="${escapeHtml(t.id)}">Settle</button>
                    </td>
                  </tr>
                `).join('') : '<tr><td colspan="5" class="empty">All sales &amp; purchase invoices are settled.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>Unpaid Operating Expenses</h3>
            <span class="muted">${outstandingExpenses.length} open</span>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Expense</th>
                  <th>Date</th>
                  <th class="num">Amount</th>
                  <th class="num">Due</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                ${outstandingExpenses.length ? outstandingExpenses.map((e) => `
                  <tr>
                    <td><strong>${escapeHtml(e.title)}</strong><div class="muted" style="font-size:11.5px">${escapeHtml(e.category)}</div></td>
                    <td>${escapeHtml(formatDate(e.date))}</td>
                    <td class="num">${escapeHtml(formatMoney(e.amount, currency))}</td>
                    <td class="num cell-loss">${escapeHtml(formatMoney(e.dueAmount, currency))}</td>
                    <td>
                      <button type="button" class="btn btn-sm btn-primary" data-pay-exp="${escapeHtml(e.id)}">Pay</button>
                    </td>
                  </tr>
                `).join('') : '<tr><td colspan="5" class="empty">No unpaid operating expenses.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>Income &amp; Profit Analytics</h1>
            <p class="subtitle">Sales revenue vs COGS, gross profit, operating expenses &amp; actual net profit</p>
          </div>
          <div class="head-actions">
            <button type="button" class="btn btn-ghost" id="an-add-exp">${icon('plus', 16)} Add Expense</button>
            <button type="button" class="btn btn-primary" id="an-export-pdf" ${!analytics ? 'disabled' : ''}>${icon('download', 16)} Export P&amp;L PDF</button>
          </div>
        </div>

        <div class="card filter-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <div class="period-pills">
              ${PERIODS.map((p) => `
                <button type="button" class="period-pill ${local.period === p.id ? 'active' : ''}" data-period="${p.id}">
                  ${escapeHtml(p.label)}
                </button>
              `).join('')}
            </div>
            ${local.period === 'custom' ? `
              <form id="custom-range-form" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                <input type="date" name="from" value="${escapeHtml(local.from)}" class="btn btn-sm btn-ghost" style="cursor:text" required />
                <span class="muted">to</span>
                <input type="date" name="to" value="${escapeHtml(local.to)}" class="btn btn-sm btn-ghost" style="cursor:text" required />
                <button type="submit" class="btn btn-sm btn-primary">Apply</button>
              </form>
            ` : `
              <span class="muted" style="font-size:12.5px">
                ${local.loading ? 'Refreshing...' : (analytics?.range ? `${formatDate(analytics.range.from)} — ${formatDate(analytics.range.to)}` : '')}
              </span>
            `}
          </div>
        </div>

        <div class="profit-distinction">
          <strong>Revenue vs Real Profit:</strong>
          Sales Revenue (${escapeHtml(formatMoney(s.totalSalesRevenue || 0, currency))}) minus COGS (${escapeHtml(formatMoney(s.cogs || 0, currency))}) =
          <strong>Gross Profit (${escapeHtml(formatMoney(s.grossProfit || 0, currency))})</strong>.
          Subtracting Operating Expenses (${escapeHtml(formatMoney(s.operatingExpenses || 0, currency))}) gives
          <strong>Actual Net Profit (${escapeHtml(formatMoney(s.netProfit || 0, currency))})</strong>.
          Stock purchases (${escapeHtml(formatMoney(s.purchaseExpenses || 0, currency))}) convert cash into inventory value rather than reducing net profit until sold.
        </div>

        <div class="stat-grid">
          <div class="stat-card">
            <div class="stat-icon tone-blue">${icon('dollar-sign', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Total Sales Revenue</span>
              <strong class="stat-value">${escapeHtml(formatMoney(s.totalSalesRevenue || 0, currency))}</strong>
              <span class="stat-sub">${s.salesCount || 0} sales · ${s.unitsSold || 0} units</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon tone-amber">${icon('shopping-cart', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Stock Purchases + COGS</span>
              <strong class="stat-value">${escapeHtml(formatMoney(s.cogs || 0, currency))}</strong>
              <span class="stat-sub">Purchases: ${escapeHtml(formatMoney(s.purchaseExpenses || 0, currency))}</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon tone-teal">${icon('trending-up', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Gross Profit</span>
              <strong class="stat-value">${escapeHtml(formatMoney(s.grossProfit || 0, currency))}</strong>
              <span class="stat-sub">Margin ${Number(s.grossMarginPct || 0).toFixed(1)}%</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon ${(s.netProfit || 0) >= 0 ? 'tone-green' : 'tone-red'}">${icon('piggy-bank', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Actual Net Profit</span>
              <strong class="stat-value">${escapeHtml(formatMoney(s.netProfit || 0, currency))}</strong>
              <span class="stat-sub">Op. Exp: ${escapeHtml(formatMoney(s.operatingExpenses || 0, currency))}</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon tone-indigo">${icon('package-check', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Current Stock Value</span>
              <strong class="stat-value">${escapeHtml(formatMoney(s.stockPurchaseValue || 0, currency))}</strong>
              <span class="stat-sub">Retail value ${escapeHtml(formatMoney(s.stockRetailValue || 0, currency))}</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon tone-red">${icon('receipt', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Outstanding Payments</span>
              <strong class="stat-value">${escapeHtml(formatMoney(s.totalOutstanding || 0, currency))}</strong>
              <span class="stat-sub">Recv ${escapeHtml(formatMoney(s.outstandingReceivables || 0, currency))} · Pay ${escapeHtml(formatMoney(s.outstandingPayables || 0, currency))}</span>
            </div>
          </div>
        </div>

        <div class="tabs">
          <button type="button" class="tab ${local.tab === 'overview' ? 'active' : ''}" data-an-tab="overview">${icon('trending-up', 16)} Overview &amp; Charts</button>
          <button type="button" class="tab ${local.tab === 'ledger' ? 'active' : ''}" data-an-tab="ledger">${icon('calendar', 16)} Date-Wise P&amp;L</button>
          <button type="button" class="tab ${local.tab === 'comparisons' ? 'active' : ''}" data-an-tab="comparisons">${icon('file-bar-chart', 16)} Monthly &amp; Annual</button>
          <button type="button" class="tab ${local.tab === 'outstanding' ? 'active' : ''}" data-an-tab="outstanding">${icon('receipt', 16)} Outstanding Dues (${outstandingTxns.length + outstandingExpenses.length})</button>
        </div>

        ${renderTabBody()}
      </div>
      ${renderModal()}
    `;

    container.querySelectorAll('[data-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPeriod = btn.getAttribute('data-period');
        local.period = nextPeriod;
        if (nextPeriod === 'custom') {
          if (!local.from || !local.to) {
            const now = new Date();
            local.to = now.toISOString().slice(0, 10);
            local.from = new Date(now.getTime() - 29 * 86400000).toISOString().slice(0, 10);
          }
          loadPeriod({ period: 'custom', from: local.from, to: local.to });
        } else {
          loadPeriod({ period: nextPeriod });
        }
      });
    });

    const customForm = container.querySelector('#custom-range-form');
    if (customForm) {
      customForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(customForm);
        local.from = String(fd.get('from') || '');
        local.to = String(fd.get('to') || '');
        loadPeriod({ period: 'custom', from: local.from, to: local.to });
      });
    }

    container.querySelectorAll('[data-an-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.tab = btn.getAttribute('data-an-tab');
        render();
      });
    });

    container.querySelector('#an-add-exp').addEventListener('click', () => {
      local.expenseModal = true;
      render();
    });

    container.querySelector('#an-export-pdf').addEventListener('click', () => {
      if (analytics) exportFinancialReportPDF(analytics, currency, businessName);
    });

    container.querySelectorAll('[data-del-exp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-exp');
        confirmDialog({
          title: 'Delete Expense',
          message: 'Remove this operating expense record? Net profit will recalculate automatically.',
          onConfirm: async () => {
            const res = await deleteExpense(id);
            if (res.ok) toast('Expense deleted');
            else toast(res.error || 'Failed to delete expense', 'error');
          },
        });
      });
    });

    container.querySelectorAll('[data-pay-txn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-pay-txn');
        const item = outstandingTxns.find((t) => t.id === id);
        if (item) {
          local.paymentModal = { kind: 'txn', item };
          render();
        }
      });
    });

    container.querySelectorAll('[data-pay-exp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-pay-exp');
        const item = outstandingExpenses.find((e) => e.id === id);
        if (item) {
          local.paymentModal = { kind: 'expense', item };
          render();
        }
      });
    });

    const closeModal = () => {
      local.expenseModal = false;
      local.paymentModal = null;
      render();
    };
    const overlay = container.querySelector('#an-modal-overlay');
    if (overlay) {
      overlay.addEventListener('click', (e) => {
        if (e.target.id === 'an-modal-overlay') closeModal();
      });
    }
    const closeBtn = container.querySelector('#an-modal-close');
    const cancelBtn = container.querySelector('#an-modal-cancel');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

    const expForm = container.querySelector('#expense-form');
    if (expForm) {
      expForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(expForm);
        const amount = Number(fd.get('amount'));
        const paidRaw = String(fd.get('paidAmount') || '').trim();
        const res = await saveExpense({
          title: String(fd.get('title') || '').trim(),
          category: String(fd.get('category') || 'General').trim(),
          amount,
          paidAmount: paidRaw === '' ? amount : Number(paidRaw),
          date: String(fd.get('date') || ''),
          vendor: String(fd.get('vendor') || '').trim(),
          notes: String(fd.get('notes') || '').trim(),
        });
        if (!res.ok) {
          toast(res.error || 'Failed to save expense', 'error');
          return;
        }
        local.expenseModal = false;
        toast('Expense recorded');
      });
    }

    const payForm = container.querySelector('#an-pay-form');
    if (payForm) {
      payForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(payForm);
        const payload = {
          amount: Number(fd.get('amount')),
          method: String(fd.get('method') || 'CASH'),
          note: String(fd.get('note') || '').trim(),
        };
        const res = local.paymentModal.kind === 'txn'
          ? await recordTransactionPayment(local.paymentModal.item.id, payload)
          : await payExpense(local.paymentModal.item.id, payload);
        if (!res.ok) {
          toast(res.error || 'Failed to record payment', 'error');
          return;
        }
        local.paymentModal = null;
        toast('Payment recorded');
      });
    }
  }

  render();
}
