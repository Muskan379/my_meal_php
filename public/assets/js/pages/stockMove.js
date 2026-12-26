import { icon } from '../icons.js';
import { escapeHtml, toast, confirmDialog } from '../ui.js';
import { stockMove, formatMoney, formatDateTime } from '../store.js';

export function renderStockMove(container, { state, defaultType = 'in', onNavigate }) {
  const currency = state.settings.currency || '$';
  const lowDefault = Number(state.settings.lowStockGlobal ?? 10);

  const local = container._stockMoveLocal || {
    type: defaultType,
    search: '',
    selectedId: state.products[0]?.id || '',
    quantity: 1,
    rate: '',
    paidAmount: '',
    counterparty: '',
    reference: '',
    note: '',
    date: new Date().toISOString().slice(0, 10),
  };
  if (container._lastPropType !== defaultType) {
    local.type = defaultType;
    container._lastPropType = defaultType;
    local.rate = '';
    local.paidAmount = '';
  }
  container._stockMoveLocal = local;

  function selectedProduct() {
    return state.products.find((p) => p.id === local.selectedId) || state.products[0] || null;
  }

  function defaultRateFor(product) {
    if (!product) return 0;
    return local.type === 'in' ? Number(product.purchasePrice || 0) : Number(product.sellingPrice || 0);
  }

  function render() {
    const picked = selectedProduct();
    if (picked && !local.selectedId) {
      local.selectedId = picked.id;
    }
    const q = local.search.trim().toLowerCase();
    const filtered = state.products.filter((p) =>
      !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q),
    );

    const activeRate = local.rate !== '' ? Number(local.rate) : defaultRateFor(picked);
    const qty = Math.max(0, Number(local.quantity) || 0);
    const lineTotal = qty * (Number.isFinite(activeRate) ? activeRate : 0);
    const recentProductTxns = picked
      ? state.transactions.filter((t) => t.productId === picked.id).slice(0, 6)
      : [];

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>${local.type === 'in' ? 'Stock In (Purchase / Restock)' : 'Stock Out (Sale / Issue)'}</h1>
            <p class="subtitle">Record incoming stock purchases or outgoing customer sales with automatic P&amp;L updates</p>
          </div>
          <div class="type-toggle">
            <button type="button" class="toggle-btn ${local.type === 'in' ? 'active-in' : ''}" data-move-type="in">
              ${icon('arrow-down', 16)} Stock In
            </button>
            <button type="button" class="toggle-btn ${local.type === 'out' ? 'active-out' : ''}" data-move-type="out">
              ${icon('arrow-up', 16)} Stock Out
            </button>
          </div>
        </div>

        <div class="grid-2 move-grid">
          <div class="card">
            <div class="card-head">
              <h3>1. Choose Product</h3>
              <span class="muted">${state.products.length} total</span>
            </div>
            <div class="search-box" style="max-width:none">
              ${icon('search', 16)}
              <input id="sm-search" placeholder="Search product by name or category..." value="${escapeHtml(local.search)}" />
            </div>

            ${state.products.length === 0 ? `
              <div class="empty-state">
                <p>Add a product first before recording stock movement.</p>
                <button type="button" class="btn btn-primary btn-sm" id="sm-goto-prod">${icon('plus', 15)} Go to Products</button>
              </div>
            ` : `
              <ul class="pick-list">
                ${filtered.map((p) => {
                  const min = p.lowStockLimit ?? lowDefault;
                  const cls = p.quantity === 0 ? 'badge-out' : (p.quantity <= min ? 'badge-low' : 'badge-ok');
                  return `
                    <li class="pick-item ${picked?.id === p.id ? 'selected' : ''}" data-pick-id="${escapeHtml(p.id)}">
                      <div>
                        <strong>${escapeHtml(p.name)}</strong>
                        <span class="muted" style="font-size:12px">${escapeHtml(p.category)} · Buy ${escapeHtml(formatMoney(p.purchasePrice, currency))} / Sell ${escapeHtml(formatMoney(p.sellingPrice, currency))}</span>
                      </div>
                      <span class="badge ${cls}">${p.quantity} ${escapeHtml(p.unit)}</span>
                    </li>
                  `;
                }).join('')}
              </ul>
            `}
          </div>

          <div class="card">
            <div class="card-head">
              <h3>2. ${local.type === 'in' ? 'Purchase Entry' : 'Sale / Issue Entry'}</h3>
              ${picked ? `<span class="badge badge-ok">Available: ${picked.quantity} ${escapeHtml(picked.unit)}</span>` : ''}
            </div>

            ${picked ? `
              <form id="sm-form">
                <div class="form-grid">
                  <label class="field full">
                    <span>Selected Item</span>
                    <input disabled value="${escapeHtml(`${picked.name} (${picked.category})`)}"/>
                  </label>
                  <label class="field">
                    <span>Quantity (${escapeHtml(picked.unit)}) *</span>
                    <input name="quantity" type="number" min="1" step="1" ${local.type === 'out' ? `max="${picked.quantity}"` : ''} required value="${escapeHtml(local.quantity)}" />
                  </label>
                  <label class="field">
                    <span>Unit ${local.type === 'in' ? 'Purchase Cost' : 'Selling Rate'} (${escapeHtml(currency)}) *</span>
                    <input name="rate" type="number" min="0" step="0.01" required value="${escapeHtml(local.rate !== '' ? local.rate : defaultRateFor(picked))}" />
                  </label>
                  <label class="field">
                    <span>Paid Now (${escapeHtml(currency)})</span>
                    <input name="paidAmount" type="number" min="0" max="${lineTotal.toFixed(2)}" step="0.01" value="${escapeHtml(local.paidAmount)}" placeholder="Blank = Full paid (${lineTotal.toFixed(2)})" />
                  </label>
                  <label class="field">
                    <span>Date *</span>
                    <input name="date" type="date" required value="${escapeHtml(local.date)}" />
                  </label>
                  <label class="field">
                    <span>${local.type === 'in' ? 'Supplier' : 'Customer'}</span>
                    <input name="counterparty" value="${escapeHtml(local.counterparty)}" placeholder="${local.type === 'in' ? 'e.g. Metro Wholesale' : 'e.g. Walk-in / Rahul'}" />
                  </label>
                  <label class="field">
                    <span>Invoice / Ref #</span>
                    <input name="reference" value="${escapeHtml(local.reference)}" placeholder="e.g. INV-1042" />
                  </label>
                  <label class="field full">
                    <span>Note</span>
                    <input name="note" value="${escapeHtml(local.note)}" placeholder="Optional remarks" />
                  </label>
                </div>

                <div class="total-strip">
                  <span>Line Total: <strong>${escapeHtml(formatMoney(lineTotal, currency))}</strong></span>
                  <span class="muted">· New stock after save: <strong>${local.type === 'in' ? picked.quantity + qty : Math.max(0, picked.quantity - qty)} ${escapeHtml(picked.unit)}</strong></span>
                </div>

                <div style="margin-top:16px;display:flex;justify-content:flex-end">
                  <button type="submit" class="btn ${local.type === 'in' ? 'btn-primary' : 'btn-danger'}">
                    ${local.type === 'in' ? icon('arrow-down', 16) : icon('arrow-up', 16)}
                    Record ${local.type === 'in' ? 'Stock In' : 'Stock Out'}
                  </button>
                </div>
              </form>
            ` : '<div class="empty-state">Select a product on the left to continue.</div>'}
          </div>
        </div>

        ${picked ? `
          <div class="card" style="margin-top:18px">
            <div class="card-head">
              <h3>Recent Activity for ${escapeHtml(picked.name)}</h3>
              <span class="muted">${recentProductTxns.length} shown</span>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th class="num">Qty</th>
                    <th class="num">Rate</th>
                    <th class="num">Total</th>
                    <th>Party</th>
                    <th>Reference</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  ${recentProductTxns.length ? recentProductTxns.map((t) => `
                    <tr>
                      <td><span class="badge ${t.type === 'in' ? 'badge-in' : 'badge-out'}">${t.type === 'in' ? 'In' : 'Out'}</span></td>
                      <td class="num">${t.quantity}</td>
                      <td class="num">${escapeHtml(formatMoney(t.rate, currency))}</td>
                      <td class="num">${escapeHtml(formatMoney(t.totalAmount ?? (t.quantity * t.rate), currency))}</td>
                      <td>${escapeHtml(t.counterparty || '—')}</td>
                      <td class="muted">${escapeHtml(t.reference || '—')}</td>
                      <td class="muted">${escapeHtml(formatDateTime(t.date))}</td>
                    </tr>
                  `).join('') : '<tr><td colspan="7" class="empty">No history for this item yet.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      </div>
    `;

    container.querySelectorAll('[data-move-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.type = btn.getAttribute('data-move-type');
        local.rate = '';
        local.paidAmount = '';
        render();
      });
    });

    const gotoBtn = container.querySelector('#sm-goto-prod');
    if (gotoBtn) gotoBtn.addEventListener('click', () => onNavigate('products'));

    const searchEl = container.querySelector('#sm-search');
    searchEl.addEventListener('input', (e) => {
      local.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const n = container.querySelector('#sm-search');
      if (n) { n.focus(); n.setSelectionRange(pos, pos); }
    });

    container.querySelectorAll('[data-pick-id]').forEach((li) => {
      li.addEventListener('click', () => {
        local.selectedId = li.getAttribute('data-pick-id');
        local.rate = '';
        local.paidAmount = '';
        render();
      });
    });

    const formEl = container.querySelector('#sm-form');
    if (formEl && picked) {
      formEl.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          local[e.target.name] = e.target.value;
          if (e.target.name === 'quantity' || e.target.name === 'rate') {
            const strip = container.querySelector('.total-strip');
            const r = local.rate !== '' ? Number(local.rate) : defaultRateFor(picked);
            const qt = Math.max(0, Number(local.quantity) || 0);
            const tot = qt * (Number.isFinite(r) ? r : 0);
            if (strip) {
              strip.innerHTML = `
                <span>Line Total: <strong>${escapeHtml(formatMoney(tot, currency))}</strong></span>
                <span class="muted">· New stock after save: <strong>${local.type === 'in' ? picked.quantity + qt : Math.max(0, picked.quantity - qt)} ${escapeHtml(picked.unit)}</strong></span>
              `;
            }
          }
        });
      });

      formEl.addEventListener('submit', (e) => {
        e.preventDefault();
        const qtyVal = Number(local.quantity);
        if (!Number.isFinite(qtyVal) || qtyVal <= 0) {
          toast('Quantity must be at least 1', 'error');
          return;
        }
        if (local.type === 'out' && qtyVal > picked.quantity) {
          toast(`Only ${picked.quantity} ${picked.unit} available in stock`, 'error');
          return;
        }
        const rateVal = local.rate !== '' ? Number(local.rate) : defaultRateFor(picked);
        const total = qtyVal * rateVal;
        const paidVal = local.paidAmount !== '' ? Number(local.paidAmount) : total;

        const submitMove = async () => {
          const res = await stockMove({
            type: local.type,
            productId: picked.id,
            quantity: qtyVal,
            rate: rateVal,
            paidAmount: paidVal,
            counterparty: local.counterparty.trim(),
            reference: local.reference.trim(),
            note: local.note.trim(),
            date: local.date,
          });
          if (!res.ok) {
            toast(res.error || 'Transaction failed', 'error');
            return;
          }
          toast(`Recorded Stock ${local.type === 'in' ? 'In' : 'Out'} for ${picked.name}`);
          local.quantity = 1;
          local.paidAmount = '';
          local.reference = '';
          local.note = '';
          render();
        };

        if (local.type === 'out' && picked.quantity - qtyVal === 0) {
          confirmDialog({
            title: 'Confirm Stock Out',
            message: `This sale will bring "${picked.name}" down to 0 ${picked.unit}. Proceed?`,
            confirmLabel: 'Confirm Sale',
            onConfirm: submitMove,
          });
        } else {
          submitMove();
        }
      });
    }
  }

  render();
}
