import { icon } from '../icons.js';
import { escapeHtml, toast, confirmDialog } from '../ui.js';
import {
  addCategory,
  renameCategory,
  deleteCategory,
  categoryBreakdown,
  formatMoney,
} from '../store.js';
import { exportCategoryReportPDF } from '../pdf.js';

export function renderCategories(container, { state, auth, onNavigate }) {
  const currency = state.settings.currency || '$';
  const lowDefault = Number(state.settings.lowStockGlobal ?? 10);
  const canDelete = auth.user?.role === 'OWNER' || auth.user?.role === 'MANAGER';

  const local = container._catLocal || {
    modalOpen: false,
    renaming: null, // oldName or null
  };
  container._catLocal = local;

  function render() {
    const breakdown = categoryBreakdown(state.products);
    const byName = Object.fromEntries(breakdown.map((b) => [b.category, b]));
    const cards = state.categories.map((cat) => {
      const items = state.products.filter((p) => p.category === cat);
      const b = byName[cat] || { items: 0, units: 0, value: 0 };
      const low = items.filter((p) => p.quantity <= (p.lowStockLimit ?? lowDefault)).length;
      return { name: cat, items: b.items, units: b.units, value: b.value, low };
    });

    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>Categories</h1>
            <p class="subtitle">${state.categories.length} categories organizing ${state.products.length} products</p>
          </div>
          <div class="head-actions">
            <button type="button" class="btn btn-ghost" id="cat-pdf-btn">${icon('download', 16)} Category PDF</button>
            <button type="button" class="btn btn-primary" id="cat-add-btn">${icon('plus', 16)} New Category</button>
          </div>
        </div>

        <div class="cat-grid">
          ${cards.length ? cards.map((c) => `
            <div class="card cat-card">
              <div class="cat-head">
                <div class="cat-icon">${icon('layers', 20)}</div>
                <div class="cat-actions">
                  <button type="button" class="icon-btn" data-rename-cat="${escapeHtml(c.name)}" title="Rename">${icon('pencil', 15)}</button>
                  ${canDelete ? `<button type="button" class="icon-btn danger" data-del-cat="${escapeHtml(c.name)}" title="Delete">${icon('trash-2', 15)}</button>` : ''}
                </div>
              </div>
              <h3>${escapeHtml(c.name)}</h3>
              <div class="cat-stats">
                <span>${c.items} product${c.items === 1 ? '' : 's'}</span>
                <span>${c.units.toLocaleString()} units in stock</span>
                <span>Value: <strong>${escapeHtml(formatMoney(c.value, currency))}</strong></span>
              </div>
              ${c.low > 0 ? `<span class="badge badge-low cat-alert">${c.low} low/out alert${c.low > 1 ? 's' : ''}</span>` : ''}
              <button type="button" class="btn btn-sm btn-ghost cat-link" data-open-products="${escapeHtml(c.name)}">View Products →</button>
            </div>
          `).join('') : '<div class="empty-state">No categories yet. Click "New Category" to add one.</div>'}
        </div>
      </div>

      ${local.modalOpen ? `
        <div class="modal-overlay" id="cat-modal-overlay">
          <div class="modal confirm-modal">
            <div class="modal-head">
              <h2>${local.renaming ? 'Rename Category' : 'Add Category'}</h2>
              <button type="button" class="icon-btn" id="cat-modal-close">${icon('x', 18)}</button>
            </div>
            <form id="cat-form">
              <div class="modal-body">
                <label class="field">
                  <span>Category Name *</span>
                  <input name="name" required value="${escapeHtml(local.renaming || '')}" placeholder="e.g. Beverages" autofocus />
                </label>
              </div>
              <div class="modal-actions">
                <button type="button" class="btn btn-ghost" id="cat-modal-cancel">Cancel</button>
                <button type="submit" class="btn btn-primary">${local.renaming ? 'Rename' : 'Create'}</button>
              </div>
            </form>
          </div>
        </div>
      ` : ''}
    `;

    container.querySelector('#cat-pdf-btn').addEventListener('click', () => {
      exportCategoryReportPDF(breakdown, state.products, currency);
    });

    container.querySelector('#cat-add-btn').addEventListener('click', () => {
      local.renaming = null;
      local.modalOpen = true;
      render();
    });

    container.querySelectorAll('[data-rename-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.renaming = btn.getAttribute('data-rename-cat');
        local.modalOpen = true;
        render();
      });
    });

    container.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.getAttribute('data-del-cat');
        confirmDialog({
          title: 'Delete Category',
          message: `Delete category "${name}"? Products in it will remain under a fallback category.`,
          onConfirm: async () => {
            const res = await deleteCategory(name);
            if (res.ok) toast(`Category "${name}" deleted`);
            else toast(res.error || 'Could not delete category', 'error');
          },
        });
      });
    });

    container.querySelectorAll('[data-open-products]').forEach((btn) => {
      btn.addEventListener('click', () => onNavigate('products'));
    });

    const overlay = container.querySelector('#cat-modal-overlay');
    if (overlay) {
      const close = () => {
        local.modalOpen = false;
        local.renaming = null;
        render();
      };
      overlay.addEventListener('click', (e) => { if (e.target.id === 'cat-modal-overlay') close(); });
      container.querySelector('#cat-modal-close').addEventListener('click', close);
      container.querySelector('#cat-modal-cancel').addEventListener('click', close);
      container.querySelector('#cat-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = String(new FormData(e.target).get('name') || '').trim();
        if (!name) return;
        const res = local.renaming
          ? await renameCategory(local.renaming, name)
          : await addCategory(name);
        if (!res.ok) {
          toast(res.error || 'Operation failed', 'error');
          return;
        }
        toast(local.renaming ? 'Category renamed' : 'Category added');
        local.modalOpen = false;
        local.renaming = null;
      });
    }
  }

  render();
}
