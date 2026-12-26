import { icon } from '../icons.js';
import { escapeHtml, toast, confirmDialog } from '../ui.js';
import {
  recordTransactionPayment,
  deleteTransaction,
  formatMoney,
  formatDateTime,
} from '../store.js';
import { transactionsToCSV, downloadFile } from '../dataTransfer.js';
import { exportTransactionsPDF } from '../pdf.js';

export function renderTransactions(container, { state, auth }) {
  const currency = state.settings.currency || '₹';
  const canDelete = auth.user?.role === 'OWNER' || auth.user?.role === 'MANAGER';

  const local = container._txnLocal || {
    search: '',
    typeFilter: 'ALL',
    productFilter: 'ALL',
    from: '',
    to: '',
    payModalTxn: null,
  };
  container._txnLocal = local;

  function filtered() {
    const q = local.search.trim().toLowerCase();
    return state.transactions.filter((t) => {
      if (local.typeFilter !== 'ALL' && t.type !== local.typeFilter) return false;
      if (local.productFilter !== 'ALL' && t.productId !== local.productFilter) return false;
      const dStr = String(t.date || '').slice(0, 10);
      if (local.from && dStr < local.from) return false;
      if (local.to && dStr > local.to) return false;
      if (!q) return true;
      return (
        String(t.productName || '').toLowerCase().includes(q) ||
        String(t.counterparty || '').toLowerCase().includes(q) ||
        String(t.reference || '').toLowerCase().includes(q) ||
        String(t.note || '').toLowerCase().includes(q)
      );
    });
  }

  function paymentBadge(t) {
    const status = String(t.paymentStatus || 'PAID').toUpperCase();
    if (status === 'PAID' || Number(t.dueAmount || 0) <= 0) return '<span class="badge badge-ok">Paid</span>';
    if (status === 'PARTIAL') return '<span class="badge badge-low">Partial</span>';
    return '<span class="badge badge-out">Unpaid</span>';
  }

  function render() {
    const items = filtered();
    const inTotal = items.filter((t) => t.type === 'in').reduce((s, t) => s + Number(t.totalAmount ?? (t.quantity * t.rate)), 0);
    const outTotal = items.filter((t) => t.type === 'out').reduce((s, t) => s + Number(t.totalAmount ?? (t.quantity * t.rate)), 0);
    const dueTotal = items.reduce((s, t) => s + Number(t.dueAmount || 0), 0);

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>Transactions &amp; Stock Ledger</h1>
            <p class="subtitle">${items.length} matching records</p>
          </div>
          <div class="head-actions">
            <button type="button" class="btn btn-ghost" id="txn-csv-btn">${icon('download', 16)} Export CSV</button>
            <button type="button" class="btn btn-primary" id="txn-pdf-btn">${icon('download', 16)} Export PDF</button>
          </div>
        </div>

        <div class="txn-summary">
          <div class="txn-sum-card in">
            <span>Stock In Total</span>
            <strong>${escapeHtml(formatMoney(inTotal, currency))}</strong>
          </div>
          <div class="txn-sum-card out">
            <span>Stock Out (Sales) Total</span>
            <strong>${escapeHtml(formatMoney(outTotal, currency))}</strong>
          </div>
          <div class="txn-sum-card neutral">
            <span>Outstanding Due</span>
            <strong>${escapeHtml(formatMoney(dueTotal, currency))}</strong>
          </div>
        </div>

        <div class="toolbar">
          <div class="search-box">
            ${icon('search', 16)}
            <input id="txn-search" placeholder="Search product, supplier, customer, reference..." value="${escapeHtml(local.search)}" />
          </div>
          <div class="filters">
            <select id="txn-type-filter">
              <option value="ALL" ${local.typeFilter === 'ALL' ? 'selected' : ''}>All Types</option>
              <option value="in" ${local.typeFilter === 'in' ? 'selected' : ''}>Stock In</option>
              <option value="out" ${local.typeFilter === 'out' ? 'selected' : ''}>Stock Out</option>
            </select>
            <select id="txn-prod-filter">
              <option value="ALL">All Products</option>
              ${state.products.map((p) => `<option value="${escapeHtml(p.id)}" ${local.productFilter === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
            </select>
            <input type="date" id="txn-from" value="${escapeHtml(local.from)}" title="From date" />
            <input type="date" id="txn-to" value="${escapeHtml(local.to)}" title="To date" />
          </div>
        </div>

        <div class="card">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Product</th>
                  <th>Type</th>
                  <th class="num">Qty</th>
                  <th class="num">Rate</th>
                  <th class="num">Total</th>
                  <th>Payment</th>
                  <th>Party / Ref</th>
                  <th class="actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${items.length ? items.map((t) => {
                  const total = Number(t.totalAmount ?? (t.quantity * t.rate));
                  const due = Number(t.dueAmount || 0);
                  return `
                    <tr>
                      <td class="muted">${escapeHtml(formatDateTime(t.date))}</td>
                      <td>
                        <strong>${escapeHtml(t.productName)}</strong>
                        ${t.note ? `<div class="muted" style="font-size:11.5px">${escapeHtml(t.note)}</div>` : ''}
                      </td>
                      <td><span class="badge ${t.type === 'in' ? 'badge-in' : 'badge-out'}">${t.type === 'in' ? 'Stock In' : 'Stock Out'}</span></td>
                      <td class="num">${t.quantity} <span class="muted">${escapeHtml(t.unit || '')}</span></td>
                      <td class="num">${escapeHtml(formatMoney(t.rate, currency))}</td>
                      <td class="num"><strong>${escapeHtml(formatMoney(total, currency))}</strong></td>
                      <td>
                        ${paymentBadge(t)}
                        ${due > 0 ? `<div class="cell-loss" style="font-size:11.5px">Due ${escapeHtml(formatMoney(due, currency))}</div>` : ''}
                      </td>
                      <td>
                        <div>${escapeHtml(t.counterparty || '—')}</div>
                        ${t.reference ? `<div class="muted" style="font-size:11.5px">${escapeHtml(t.reference)}</div>` : ''}
                      </td>
                      <td class="actions-col">
                        ${due > 0 ? `<button type="button" class="btn btn-sm btn-primary" data-settle-txn="${escapeHtml(t.id)}">Pay</button>` : ''}
                        ${canDelete ? `<button type="button" class="icon-btn danger" data-del-txn="${escapeHtml(t.id)}" title="Delete & restore stock">${icon('trash-2', 15)}</button>` : ''}
                      </td>
                    </tr>
                  `;
                }).join('') : '<tr><td colspan="9" class="empty">No matching transactions.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      ${local.payModalTxn ? `
        <div class="modal-overlay" id="txn-pay-overlay">
          <div class="modal confirm-modal">
            <div class="modal-head">
              <h2>Settle Transaction Payment</h2>
              <button type="button" class="icon-btn" id="txn-pay-close">${icon('x', 18)}</button>
            </div>
            <form id="txn-pay-form">
              <div class="modal-body">
                <p class="muted" style="margin-bottom:12px">
                  <strong>${escapeHtml(local.payModalTxn.productName)}</strong> —
                  Remaining due: <strong>${escapeHtml(formatMoney(local.payModalTxn.dueAmount, currency))}</strong>
                </p>
                <div class="form-grid">
                  <label class="field">
                    <span>Amount (${escapeHtml(currency)}) *</span>
                    <input name="amount" type="number" min="0.01" max="${Number(local.payModalTxn.dueAmount)}" step="0.01" value="${Number(local.payModalTxn.dueAmount).toFixed(2)}" required />
                  </label>
                  <label class="field">
                    <span>Method</span>
                    <select name="method">
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="CARD">Card</option>
                    </select>
                  </label>
                  <label class="field full">
                    <span>Note</span>
                    <input name="note" placeholder="Optional payment note" />
                  </label>
                </div>
              </div>
              <div class="modal-actions">
                <button type="button" class="btn btn-ghost" id="txn-pay-cancel">Cancel</button>
                <button type="submit" class="btn btn-primary">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      ` : ''}
    `;

    const sEl = container.querySelector('#txn-search');
    sEl.addEventListener('input', (e) => {
      local.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const n = container.querySelector('#txn-search');
      if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    });
    container.querySelector('#txn-type-filter').addEventListener('change', (e) => { local.typeFilter = e.target.value; render(); });
    container.querySelector('#txn-prod-filter').addEventListener('change', (e) => { local.productFilter = e.target.value; render(); });
    container.querySelector('#txn-from').addEventListener('change', (e) => { local.from = e.target.value; render(); });
    container.querySelector('#txn-to').addEventListener('change', (e) => { local.to = e.target.value; render(); });

    container.querySelector('#txn-csv-btn').addEventListener('click', () => {
      downloadFile(`stockgo-transactions-${new Date().toISOString().slice(0, 10)}.csv`, transactionsToCSV(items), 'text/csv');
      toast('Transactions exported to CSV');
    });
    container.querySelector('#txn-pdf-btn').addEventListener('click', () => {
      exportTransactionsPDF(items, 'Stock. Go — Transactions Ledger', currency);
    });

    container.querySelectorAll('[data-settle-txn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-settle-txn');
        local.payModalTxn = state.transactions.find((t) => t.id === id) || null;
        render();
      });
    });

    container.querySelectorAll('[data-del-txn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-txn');
        confirmDialog({
          title: 'Delete Transaction',
          message: 'Delete this transaction and reverse its stock adjustment?',
          onConfirm: async () => {
            const res = await deleteTransaction(id);
            if (res.ok) toast('Transaction deleted & stock restored');
            else toast(res.error || 'Delete failed', 'error');
          },
        });
      });
    });

    const pOverlay = container.querySelector('#txn-pay-overlay');
    if (pOverlay) {
      const close = () => { local.payModalTxn = null; render(); };
      pOverlay.addEventListener('click', (e) => { if (e.target.id === 'txn-pay-overlay') close(); });
      container.querySelector('#txn-pay-close').addEventListener('click', close);
      container.querySelector('#txn-pay-cancel').addEventListener('click', close);
      container.querySelector('#txn-pay-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const res = await recordTransactionPayment(local.payModalTxn.id, {
          amount: Number(fd.get('amount')),
          method: String(fd.get('method') || 'CASH'),
          note: String(fd.get('note') || '').trim(),
        });
        if (!res.ok) {
          toast(res.error || 'Failed to settle payment', 'error');
          return;
        }
        local.payModalTxn = null;
        toast('Payment settled');
      });
    }
  }

  render();
}
