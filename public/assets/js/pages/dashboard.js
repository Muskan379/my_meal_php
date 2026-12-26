import { icon } from '../icons.js';
import { escapeHtml } from '../ui.js';
import {
  computeStats,
  recentTransactions,
  dailyMovement,
  categoryBreakdown,
  topSelling,
  formatMoney,
  formatDateTime,
} from '../store.js';
import { renderBarChart, renderDonutChart, renderMiniSparkline } from '../charts.js';

export function renderDashboard(container, { state, onNavigate }) {
  const { products, transactions, settings, analytics } = state;
  const currency = settings.currency || '₹';
  const stats = computeStats(products, transactions);
  const lowCount = stats.lowStock.length;
  const outCount = stats.outOfStock.length;
  const recent = recentTransactions(transactions, 7);
  const movement = dailyMovement(transactions, 7);
  const breakdown = categoryBreakdown(products);
  const top = topSelling(transactions, 4);

  const fin = analytics?.summary || {};
  const netProfit = Number(fin.netProfit || 0);

  container.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>Dashboard Overview</h1>
          <p class="subtitle">Real-time snapshot of your stock, purchases, sales &amp; net profit</p>
        </div>
        <div class="head-actions">
          <button type="button" class="btn btn-primary" data-goto="products">
            ${icon('plus', 16)} Add Product
          </button>
          <button type="button" class="btn btn-ghost" data-goto="analytics">
            ${icon('trending-up', 16)} Profit Analytics
          </button>
        </div>
      </div>

      ${(lowCount > 0 || outCount > 0) ? `
        <div class="alert-banner">
          ${icon('alert-triangle', 18)}
          <span>
            <strong>${lowCount + outCount} product${lowCount + outCount > 1 ? 's' : ''}</strong>
            require restocking (${outCount} out of stock, ${lowCount} low stock).
          </span>
          <button type="button" class="btn btn-sm btn-ghost" data-goto="products">View Items</button>
        </div>
      ` : ''}

      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-icon tone-blue">${icon('boxes', 20)}</div>
          <div class="stat-body">
            <span class="stat-label">Total Products</span>
            <strong class="stat-value">${stats.totalProducts}</strong>
            <span class="stat-sub">${state.categories.length} categories</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tone-teal">${icon('package', 20)}</div>
          <div class="stat-body">
            <span class="stat-label">Available Units</span>
            <strong class="stat-value">${stats.totalUnits.toLocaleString()}</strong>
            <span class="stat-sub">Across all stock</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tone-amber">${icon('alert-circle', 20)}</div>
          <div class="stat-body">
            <span class="stat-label">Low / Out Alerts</span>
            <strong class="stat-value">${lowCount + outCount}</strong>
            <span class="stat-sub">${outCount} out of stock</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tone-green">${icon('arrow-down', 20)}</div>
          <div class="stat-body">
            <span class="stat-label">Stock In (Month)</span>
            <strong class="stat-value">${stats.stockInMonth.toLocaleString()}</strong>
            <span class="stat-sub">Units received</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tone-red">${icon('arrow-up', 20)}</div>
          <div class="stat-body">
            <span class="stat-label">Stock Out (Month)</span>
            <strong class="stat-value">${stats.stockOutMonth.toLocaleString()}</strong>
            <span class="stat-sub">Units sold/issued</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tone-indigo">${icon('wallet', 20)}</div>
          <div class="stat-body">
            <span class="stat-label">Stock Value (Cost)</span>
            <strong class="stat-value">${escapeHtml(formatMoney(stats.stockValue, currency))}</strong>
            <span class="stat-sub">Est. margin ${escapeHtml(formatMoney(stats.potentialProfit, currency))}</span>
          </div>
        </div>
      </div>

      ${analytics ? `
        <div class="stat-grid" style="margin-top:4px">
          <div class="stat-card">
            <div class="stat-icon tone-blue">${icon('dollar-sign', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Monthly Sales Revenue</span>
              <strong class="stat-value">${escapeHtml(formatMoney(fin.totalSalesRevenue || 0, currency))}</strong>
              <span class="stat-sub">${fin.salesCount || 0} sales (${fin.unitsSold || 0} units)</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon tone-teal">${icon('trending-up', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Monthly Gross Profit</span>
              <strong class="stat-value">${escapeHtml(formatMoney(fin.grossProfit || 0, currency))}</strong>
              <span class="stat-sub">Margin ${Number(fin.grossMarginPct || 0).toFixed(1)}%</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon ${netProfit >= 0 ? 'tone-green' : 'tone-red'}">${icon('piggy-bank', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Actual Net Profit</span>
              <strong class="stat-value">${escapeHtml(formatMoney(netProfit, currency))}</strong>
              <span class="stat-sub">After COGS &amp; expenses</span>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon tone-amber">${icon('receipt', 20)}</div>
            <div class="stat-body">
              <span class="stat-label">Outstanding Dues</span>
              <strong class="stat-value">${escapeHtml(formatMoney(fin.totalOutstanding || 0, currency))}</strong>
              <span class="stat-sub">Recv ${escapeHtml(formatMoney(fin.outstandingReceivables || 0, currency))}</span>
            </div>
          </div>
        </div>
      ` : ''}

      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <h3>7-Day Stock Movement</h3>
            <span class="muted">Units In vs Units Out</span>
          </div>
          ${renderBarChart(movement)}
        </div>

        <div class="card">
          <div class="card-head">
            <h3>Category Inventory Mix</h3>
            <span class="muted">By cost value</span>
          </div>
          ${renderDonutChart(breakdown)}
        </div>
      </div>

      <div class="grid-2" style="margin-top:18px">
        <div class="card">
          <div class="card-head">
            <h3>Recent Transactions</h3>
            <button type="button" class="btn btn-sm btn-ghost" data-goto="transactions">View All</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Type</th>
                  <th class="num">Qty</th>
                  <th class="num">Amount</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                ${recent.length ? recent.map((t) => `
                  <tr>
                    <td><strong>${escapeHtml(t.productName)}</strong></td>
                    <td>
                      <span class="badge ${t.type === 'in' ? 'badge-in' : 'badge-out'}">
                        ${t.type === 'in' ? 'In' : 'Out'}
                      </span>
                    </td>
                    <td class="num">${t.quantity}</td>
                    <td class="num">${escapeHtml(formatMoney((t.totalAmount ?? (t.quantity * t.rate)), currency))}</td>
                    <td class="muted">${escapeHtml(formatDateTime(t.date))}</td>
                  </tr>
                `).join('') : `<tr><td colspan="5" class="empty">No transactions yet</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>Top Selling Items &amp; Quick Actions</h3>
          </div>
          ${top.length ? `
            <ul class="top-list" style="margin-bottom:16px">
              ${top.map((item) => `
                <li>
                  <div>
                    <strong>${escapeHtml(item.name)}</strong>
                    <span class="muted">${item.qty} units sold</span>
                  </div>
                  <strong>${escapeHtml(formatMoney(item.revenue, currency))}</strong>
                </li>
              `).join('')}
            </ul>
          ` : '<p class="muted" style="margin-bottom:14px">Record Stock Out sales to see top-selling items.</p>'}

          <div class="muted" style="font-size:12px;margin-bottom:6px">7-Day Outflow Trend</div>
          ${renderMiniSparkline(movement)}

          <div class="quick-actions" style="margin-top:16px">
            <button type="button" class="qa-btn qa-in" data-goto="stock-in">
              ${icon('arrow-down', 18)} Record Stock In
            </button>
            <button type="button" class="qa-btn qa-out" data-goto="stock-out">
              ${icon('arrow-up', 18)} Record Stock Out
            </button>
            <button type="button" class="qa-btn qa-report" data-goto="reports">
              ${icon('file-bar-chart', 18)} Financial &amp; Stock Reports
            </button>
            <button type="button" class="qa-btn" data-goto="data" style="background:var(--bg);color:var(--text)">
              ${icon('database-backup', 18)} Import / Backup
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-goto]').forEach((btn) => {
    btn.addEventListener('click', () => onNavigate(btn.getAttribute('data-goto')));
  });
}
