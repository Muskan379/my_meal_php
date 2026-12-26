import { icon } from '../icons.js';
import { escapeHtml, toast, confirmDialog } from '../ui.js';
import {
  UNITS,
  saveProduct,
  saveProductsBulk,
  deleteProduct,
  formatMoney,
  formatDate,
} from '../store.js';
import { productsToCSV, downloadFile } from '../dataTransfer.js';

function emptySheetRow(defaultCategory) {
  return {
    name: '',
    category: defaultCategory || 'General',
    unit: 'Piece',
    quantity: '',
    purchasePrice: '',
    sellingPrice: '',
    lowStockLimit: 10,
  };
}

export function renderProducts(container, { state, auth }) {
  const currency = state.settings.currency || '$';
  const lowDefault = Number(state.settings.lowStockGlobal ?? 10);
  const canDelete = auth.user?.role === 'OWNER' || auth.user?.role === 'MANAGER';

  const local = container._productsLocal || {
    search: '',
    catFilter: 'ALL',
    stockFilter: 'ALL',
    sortKey: 'updatedAt',
    sortDir: 'desc',
    modalOpen: false,
    editing: null,
    sheetOpen: false,
    sheetRows: [],
  };
  container._productsLocal = local;

  function filteredProducts() {
    const q = local.search.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (local.catFilter !== 'ALL' && p.category !== local.catFilter) return false;
      const min = p.lowStockLimit ?? lowDefault;
      if (local.stockFilter === 'LOW' && !(p.quantity > 0 && p.quantity <= min)) return false;
      if (local.stockFilter === 'OUT' && p.quantity !== 0) return false;
      if (local.stockFilter === 'OK' && p.quantity <= min) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.notes && p.notes.toLowerCase().includes(q))
      );
    });

    list.sort((a, b) => {
      const av = a[local.sortKey] ?? '';
      const bv = b[local.sortKey] ?? '';
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
      else cmp = String(av).localeCompare(String(bv));
      return local.sortDir === 'asc' ? cmp : -cmp;
    });

    return list;
  }

  function statusBadge(p) {
    const min = p.lowStockLimit ?? lowDefault;
    if (p.quantity === 0) return '<span class="badge badge-out">Out of stock</span>';
    if (p.quantity <= min) return '<span class="badge badge-low">Low stock</span>';
    return '<span class="badge badge-ok">In stock</span>';
  }

  function renderModals() {
    let html = '';
    if (local.modalOpen) {
      const p = local.editing || {
        name: '',
        category: state.categories[0] || 'General',
        unit: 'Piece',
        quantity: 0,
        purchasePrice: '',
        sellingPrice: '',
        lowStockLimit: lowDefault,
        notes: '',
      };
      html += `
        <div class="modal-overlay" id="prod-modal-overlay">
          <div class="modal">
            <div class="modal-head">
              <h2>${local.editing ? 'Edit Product' : 'Add Product'}</h2>
              <button type="button" class="icon-btn" id="prod-modal-close">${icon('x', 18)}</button>
            </div>
            <form id="prod-form">
              <div class="modal-body">
                <div class="form-grid">
                  <label class="field full">
                    <span>Product Name *</span>
                    <input name="name" required value="${escapeHtml(p.name)}" placeholder="e.g. Basmati Rice 25kg" />
                  </label>
                  <label class="field">
                    <span>Category *</span>
                    <select name="category">
                      ${state.categories.map((c) => `<option value="${escapeHtml(c)}" ${p.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
                    </select>
                  </label>
                  <label class="field">
                    <span>Unit *</span>
                    <select name="unit">
                      ${UNITS.map((u) => `<option value="${escapeHtml(u)}" ${p.unit === u ? 'selected' : ''}>${escapeHtml(u)}</option>`).join('')}
                    </select>
                  </label>
                  <label class="field">
                    <span>Quantity *</span>
                    <input name="quantity" type="number" min="0" step="1" required value="${escapeHtml(p.quantity)}" />
                  </label>
                  <label class="field">
                    <span>Low-Stock Alert Threshold</span>
                    <input name="lowStockLimit" type="number" min="0" step="1" value="${escapeHtml(p.lowStockLimit ?? lowDefault)}" />
                  </label>
                  <label class="field">
                    <span>Purchase Price (${escapeHtml(currency)}) *</span>
                    <input name="purchasePrice" type="number" min="0" step="0.01" required value="${escapeHtml(p.purchasePrice)}" />
                  </label>
                  <label class="field">
                    <span>Selling Price (${escapeHtml(currency)}) *</span>
                    <input name="sellingPrice" type="number" min="0" step="0.01" required value="${escapeHtml(p.sellingPrice)}" />
                  </label>
                  <label class="field full">
                    <span>Notes</span>
                    <input name="notes" value="${escapeHtml(p.notes || '')}" placeholder="Optional shelf, supplier or SKU info" />
                  </label>
                </div>
              </div>
              <div class="modal-actions">
                <button type="button" class="btn btn-ghost" id="prod-modal-cancel">Cancel</button>
                <button type="submit" class="btn btn-primary">${local.editing ? 'Update Product' : 'Save Product'}</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (local.sheetOpen) {
      html += `
        <div class="modal-overlay" id="sheet-modal-overlay">
          <div class="modal modal-wide">
            <div class="modal-head">
              <h2>Spreadsheet Bulk Stock Entry</h2>
              <button type="button" class="icon-btn" id="sheet-modal-close">${icon('x', 18)}</button>
            </div>
            <div class="modal-body">
              <p class="muted" style="margin-bottom:10px">Enter multiple products quickly. Rows without a product name are skipped.</p>
              <div class="table-wrap sheet-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Product Name *</th>
                      <th>Category</th>
                      <th>Unit</th>
                      <th>Qty *</th>
                      <th>Purchase (${escapeHtml(currency)})</th>
                      <th>Selling (${escapeHtml(currency)})</th>
                      <th>Min Alert</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${local.sheetRows.map((r, idx) => `
                      <tr data-sheet-idx="${idx}">
                        <td class="muted">${idx + 1}</td>
                        <td><input data-field="name" value="${escapeHtml(r.name)}" placeholder="Item name" /></td>
                        <td>
                          <select data-field="category">
                            ${state.categories.map((c) => `<option value="${escapeHtml(c)}" ${r.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
                          </select>
                        </td>
                        <td>
                          <select data-field="unit">
                            ${UNITS.map((u) => `<option value="${escapeHtml(u)}" ${r.unit === u ? 'selected' : ''}>${escapeHtml(u)}</option>`).join('')}
                          </select>
                        </td>
                        <td><input data-field="quantity" type="number" min="0" value="${escapeHtml(r.quantity)}" placeholder="0" /></td>
                        <td><input data-field="purchasePrice" type="number" min="0" step="0.01" value="${escapeHtml(r.purchasePrice)}" placeholder="0.00" /></td>
                        <td><input data-field="sellingPrice" type="number" min="0" step="0.01" value="${escapeHtml(r.sellingPrice)}" placeholder="0.00" /></td>
                        <td><input data-field="lowStockLimit" type="number" min="0" value="${escapeHtml(r.lowStockLimit)}" /></td>
                        <td>
                          ${local.sheetRows.length > 1 ? `<button type="button" class="icon-btn danger" data-remove-row="${idx}">${icon('trash-2', 14)}</button>` : ''}
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
              <button type="button" class="btn btn-sm btn-ghost" id="sheet-add-row" style="margin-top:10px">
                ${icon('plus', 15)} Add Row
              </button>
            </div>
            <div class="modal-actions">
              <button type="button" class="btn btn-ghost" id="sheet-modal-cancel">Cancel</button>
              <button type="button" class="btn btn-primary" id="sheet-save-all">Save All Rows</button>
            </div>
          </div>
        </div>
      `;
    }

    return html;
  }

  function render() {
    const items = filteredProducts();
    const totalCost = items.reduce((s, p) => s + p.quantity * p.purchasePrice, 0);

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>Products &amp; Inventory</h1>
            <p class="subtitle">${items.length} shown · Stock cost ${escapeHtml(formatMoney(totalCost, currency))}</p>
          </div>
          <div class="head-actions">
            <button type="button" class="btn btn-ghost" id="prod-export-csv">${icon('download', 16)} Export CSV</button>
            <button type="button" class="btn btn-ghost" id="prod-open-sheet">${icon('file-spreadsheet', 16)} Spreadsheet Entry</button>
            <button type="button" class="btn btn-primary" id="prod-add-btn">${icon('plus', 16)} Add Product</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="search-box">
            ${icon('search', 16)}
            <input id="prod-search" placeholder="Search products, category or notes..." value="${escapeHtml(local.search)}" />
          </div>
          <div class="filters">
            <select id="prod-cat-filter">
              <option value="ALL">All Categories</option>
              ${state.categories.map((c) => `<option value="${escapeHtml(c)}" ${local.catFilter === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
            <select id="prod-stock-filter">
              <option value="ALL" ${local.stockFilter === 'ALL' ? 'selected' : ''}>All Stock Status</option>
              <option value="OK" ${local.stockFilter === 'OK' ? 'selected' : ''}>In Stock</option>
              <option value="LOW" ${local.stockFilter === 'LOW' ? 'selected' : ''}>Low Stock</option>
              <option value="OUT" ${local.stockFilter === 'OUT' ? 'selected' : ''}>Out of Stock</option>
            </select>
          </div>
        </div>

        <div class="card">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="sortable" data-sort="name">Product</th>
                  <th class="sortable" data-sort="category">Category</th>
                  <th class="num sortable" data-sort="quantity">Stock</th>
                  <th class="num sortable" data-sort="purchasePrice">Purchase</th>
                  <th class="num sortable" data-sort="sellingPrice">Selling</th>
                  <th class="num">Stock Value</th>
                  <th>Status</th>
                  <th class="sortable" data-sort="updatedAt">Updated</th>
                  <th class="actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${items.length ? items.map((p) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(p.name)}</strong>
                      ${p.notes ? `<div class="muted" style="font-size:11.5px">${escapeHtml(p.notes)}</div>` : ''}
                    </td>
                    <td><span class="cat-pill">${escapeHtml(p.category)}</span></td>
                    <td class="num"><strong>${p.quantity}</strong> <span class="muted">${escapeHtml(p.unit)}</span></td>
                    <td class="num">${escapeHtml(formatMoney(p.purchasePrice, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(p.sellingPrice, currency))}</td>
                    <td class="num">${escapeHtml(formatMoney(p.quantity * p.purchasePrice, currency))}</td>
                    <td>${statusBadge(p)}</td>
                    <td class="muted">${escapeHtml(formatDate(p.updatedAt))}</td>
                    <td class="actions-col">
                      <button type="button" class="icon-btn" data-edit-prod="${escapeHtml(p.id)}" title="Edit">${icon('pencil', 15)}</button>
                      ${canDelete ? `<button type="button" class="icon-btn danger" data-del-prod="${escapeHtml(p.id)}" title="Delete">${icon('trash-2', 15)}</button>` : ''}
                    </td>
                  </tr>
                `).join('') : '<tr><td colspan="9" class="empty">No matching products found.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      ${renderModals()}
    `;

    const searchInp = container.querySelector('#prod-search');
    searchInp.addEventListener('input', (e) => {
      local.search = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const nextInp = container.querySelector('#prod-search');
      if (nextInp) {
        nextInp.focus();
        nextInp.setSelectionRange(pos, pos);
      }
    });

    container.querySelector('#prod-cat-filter').addEventListener('change', (e) => {
      local.catFilter = e.target.value;
      render();
    });
    container.querySelector('#prod-stock-filter').addEventListener('change', (e) => {
      local.stockFilter = e.target.value;
      render();
    });

    container.querySelectorAll('[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.getAttribute('data-sort');
        if (local.sortKey === key) local.sortDir = local.sortDir === 'asc' ? 'desc' : 'asc';
        else {
          local.sortKey = key;
          local.sortDir = key === 'name' || key === 'category' ? 'asc' : 'desc';
        }
        render();
      });
    });

    container.querySelector('#prod-export-csv').addEventListener('click', () => {
      downloadFile(`stockgo-products-${new Date().toISOString().slice(0, 10)}.csv`, productsToCSV(items), 'text/csv');
      toast('Products exported to CSV');
    });

    container.querySelector('#prod-add-btn').addEventListener('click', () => {
      local.editing = null;
      local.modalOpen = true;
      render();
    });

    container.querySelector('#prod-open-sheet').addEventListener('click', () => {
      const defCat = state.categories[0] || 'General';
      local.sheetRows = [emptySheetRow(defCat), emptySheetRow(defCat), emptySheetRow(defCat)];
      local.sheetOpen = true;
      render();
    });

    container.querySelectorAll('[data-edit-prod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-edit-prod');
        local.editing = state.products.find((p) => p.id === id) || null;
        local.modalOpen = true;
        render();
      });
    });

    container.querySelectorAll('[data-del-prod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-prod');
        const prod = state.products.find((p) => p.id === id);
        if (!prod) return;
        confirmDialog({
          title: 'Delete Product',
          message: `Delete "${prod.name}" permanently from inventory?`,
          onConfirm: async () => {
            const res = await deleteProduct(id);
            if (res.ok) toast('Product deleted');
            else toast(res.error || 'Delete failed', 'error');
          },
        });
      });
    });

    // Single product modal events
    const closeProdModal = () => {
      local.modalOpen = false;
      local.editing = null;
      render();
    };
    const pOverlay = container.querySelector('#prod-modal-overlay');
    if (pOverlay) {
      pOverlay.addEventListener('click', (e) => { if (e.target.id === 'prod-modal-overlay') closeProdModal(); });
      container.querySelector('#prod-modal-close').addEventListener('click', closeProdModal);
      container.querySelector('#prod-modal-cancel').addEventListener('click', closeProdModal);
      container.querySelector('#prod-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const wasEdit = Boolean(local.editing);
        const res = await saveProduct({
          id: local.editing?.id,
          name: String(fd.get('name') || '').trim(),
          category: String(fd.get('category') || ''),
          unit: String(fd.get('unit') || 'Piece'),
          quantity: Number(fd.get('quantity')),
          purchasePrice: Number(fd.get('purchasePrice')),
          sellingPrice: Number(fd.get('sellingPrice')),
          lowStockLimit: Number(fd.get('lowStockLimit') || lowDefault),
          notes: String(fd.get('notes') || '').trim(),
        });
        if (!res.ok) {
          toast(res.error || 'Failed to save product', 'error');
          return;
        }
        local.modalOpen = false;
        local.editing = null;
        toast(wasEdit ? 'Product updated' : 'Product added');
      });
    }

    // Spreadsheet modal events
    const sOverlay = container.querySelector('#sheet-modal-overlay');
    if (sOverlay) {
      const closeSheet = () => {
        local.sheetOpen = false;
        render();
      };
      sOverlay.addEventListener('click', (e) => { if (e.target.id === 'sheet-modal-overlay') closeSheet(); });
      container.querySelector('#sheet-modal-close').addEventListener('click', closeSheet);
      container.querySelector('#sheet-modal-cancel').addEventListener('click', closeSheet);

      container.querySelectorAll('[data-sheet-idx]').forEach((tr) => {
        const idx = Number(tr.getAttribute('data-sheet-idx'));
        tr.querySelectorAll('[data-field]').forEach((inp) => {
          const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
          inp.addEventListener(ev, (e) => {
            local.sheetRows[idx][inp.getAttribute('data-field')] = e.target.value;
          });
        });
      });

      container.querySelectorAll('[data-remove-row]').forEach((btn) => {
        btn.addEventListener('click', () => {
          local.sheetRows.splice(Number(btn.getAttribute('data-remove-row')), 1);
          render();
        });
      });

      container.querySelector('#sheet-add-row').addEventListener('click', () => {
        local.sheetRows.push(emptySheetRow(state.categories[0] || 'General'));
        render();
      });

      container.querySelector('#sheet-save-all').addEventListener('click', async () => {
        const valid = local.sheetRows
          .filter((r) => String(r.name || '').trim())
          .map((r) => ({
            name: r.name.trim(),
            category: r.category || state.categories[0] || 'General',
            unit: r.unit || 'Piece',
            quantity: Math.max(0, Number(r.quantity) || 0),
            purchasePrice: Math.max(0, Number(r.purchasePrice) || 0),
            sellingPrice: Math.max(0, Number(r.sellingPrice) || 0),
            lowStockLimit: Math.max(0, Number(r.lowStockLimit) || lowDefault),
          }));

        if (!valid.length) {
          toast('Enter at least one product name', 'error');
          return;
        }
        const res = await saveProductsBulk(valid);
        if (!res.ok) {
          toast(res.error || 'Bulk save failed', 'error');
          return;
        }
        local.sheetOpen = false;
        toast(`Added ${valid.length} product${valid.length > 1 ? 's' : ''}`);
      });
    }
  }

  render();
}
