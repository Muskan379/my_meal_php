import { icon } from '../icons.js';
import { escapeHtml, toast, confirmDialog } from '../ui.js';
import {
  productsToCSV,
  transactionsToCSV,
  parseProductsCSV,
  importProducts,
  createBackup,
  downloadFile,
  restoreBackup,
  resetAllData,
} from '../dataTransfer.js';

const CSV_TEMPLATE = 'name,category,unit,quantity,purchasePrice,sellingPrice,minStock,notes\nBasmati Rice 25kg,Groceries,bags,20,1200,1450,5,Top shelf\nOlive Oil 1L,Groceries,bottles,35,380,460,10,Extra virgin\n';

export function renderDataBackup(container, { state, auth }) {
  const isOwner = auth.user?.role === 'OWNER';
  const local = container._dataLocal || {
    preview: null, // { products, errors }
    busy: false,
  };
  container._dataLocal = local;

  function render() {
    container.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <h1>Backup &amp; Data Management</h1>
            <p class="subtitle">Import CSV inventory, export spreadsheets, and create or restore full MongoDB JSON backups</p>
          </div>
          <div class="data-counts">
            <span>${icon('package', 14)} ${state.products.length} products</span> ·
            <span>${state.transactions.length} transactions</span> ·
            <span>${state.categories.length} categories</span>
          </div>
        </div>

        <div class="data-grid">
          <div class="card data-card">
            <div class="data-icon">${icon('upload', 20)}</div>
            <h3>Import Products from CSV</h3>
            <p>Upload a spreadsheet CSV with columns: <code>name, category, unit, quantity, purchasePrice, sellingPrice</code>.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <label class="btn btn-primary" style="cursor:pointer">
                ${icon('file-spreadsheet', 16)} Choose CSV File
                <input type="file" id="csv-file-input" accept=".csv,text/csv" style="display:none" />
              </label>
              <button type="button" class="btn btn-ghost" id="csv-template-btn">${icon('download', 16)} Sample Template</button>
            </div>

            ${local.preview ? `
              <div class="csv-preview">
                <div class="csv-preview-head">
                  <strong>Ready to import ${local.preview.products.length} products</strong>
                  <button type="button" class="link-btn" id="csv-clear-preview">Clear</button>
                </div>
                ${local.preview.errors.length ? `<div class="csv-warnings">${local.preview.errors.slice(0, 4).map(escapeHtml).join('<br />')}</div>` : ''}
                <ul>
                  ${local.preview.products.slice(0, 5).map((p) => `<li>${escapeHtml(p.name)} (${p.quantity} ${escapeHtml(p.unit)})</li>`).join('')}
                </ul>
                <button type="button" class="btn btn-sm btn-primary" id="csv-confirm-import" ${local.busy ? 'disabled' : ''}>
                  ${local.busy ? 'Importing...' : `Import ${local.preview.products.length} Products`}
                </button>
              </div>
            ` : ''}
          </div>

          <div class="card data-card">
            <div class="data-icon">${icon('download', 20)}</div>
            <h3>Export CSV Spreadsheets</h3>
            <p>Download clean CSV files of all products or transaction ledger history for Excel / Google Sheets.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="btn btn-ghost" id="exp-prod-csv">${icon('download', 15)} Products CSV</button>
              <button type="button" class="btn btn-ghost" id="exp-txn-csv">${icon('download', 15)} Transactions CSV</button>
            </div>
          </div>

          <div class="card data-card">
            <div class="data-icon">${icon('file-json', 20)}</div>
            <h3>Full JSON Database Backup</h3>
            <p>Creates a full snapshot of categories, products, transactions, operating expenses, payments &amp; business settings.</p>
            <button type="button" class="btn btn-primary" id="backup-export-btn" ${local.busy ? 'disabled' : ''}>
              ${icon('database-backup', 16)} Download Full JSON Backup
            </button>
          </div>

          <div class="card data-card ${isOwner ? '' : 'danger-zone'}">
            <div class="data-icon ${isOwner ? '' : 'danger'}">${icon(isOwner ? 'shield-check' : 'shield-alert', 20)}</div>
            <h3>Restore from JSON Backup</h3>
            <p>${isOwner
              ? 'Replace current business inventory, categories, transactions, and expenses from a previously downloaded Stock. Go JSON backup.'
              : 'Only Business Owners (Admins) can perform a full database restore.'}</p>
            ${isOwner ? `
              <label class="btn btn-ghost" style="cursor:pointer">
                ${icon('upload', 16)} Select Backup JSON
                <input type="file" id="backup-file-input" accept=".json,application/json" style="display:none" />
              </label>
            ` : ''}
          </div>
        </div>

        ${isOwner ? `
          <div class="card data-card danger-zone" style="margin-top:18px">
            <div class="data-icon danger">${icon('shield-alert', 20)}</div>
            <h3>Danger Zone — Reset Business Inventory Data</h3>
            <p>Permanently clears all products, categories, transactions, payments, and expenses for your business while keeping your owner/admin login accounts intact.</p>
            <button type="button" class="btn btn-danger" id="reset-all-btn">${icon('trash-2', 16)} Reset All Business Data</button>
          </div>
        ` : ''}
      </div>
    `;

    container.querySelector('#csv-template-btn').addEventListener('click', () => {
      downloadFile('stockgo-import-template.csv', CSV_TEMPLATE, 'text/csv');
      toast('Template CSV downloaded');
    });

    container.querySelector('#csv-file-input').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const parsed = parseProductsCSV(text);
      if (!parsed.ok) {
        toast(parsed.error || 'Invalid CSV file', 'error');
        return;
      }
      local.preview = parsed;
      render();
    });

    const clearBtn = container.querySelector('#csv-clear-preview');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        local.preview = null;
        render();
      });
    }

    const importBtn = container.querySelector('#csv-confirm-import');
    if (importBtn) {
      importBtn.addEventListener('click', async () => {
        if (!local.preview?.products?.length) return;
        local.busy = true;
        render();
        const res = await importProducts(local.preview.products);
        local.busy = false;
        if (!res.ok) {
          toast(res.error || 'Import failed', 'error');
          render();
          return;
        }
        toast(`Imported ${res.added || 0} new product(s), updated ${res.updated || 0}`);
        local.preview = null;
        render();
      });
    }

    container.querySelector('#exp-prod-csv').addEventListener('click', () => {
      downloadFile(`stockgo-products-${new Date().toISOString().slice(0, 10)}.csv`, productsToCSV(state.products), 'text/csv');
      toast('Products CSV exported');
    });

    container.querySelector('#exp-txn-csv').addEventListener('click', () => {
      downloadFile(`stockgo-transactions-${new Date().toISOString().slice(0, 10)}.csv`, transactionsToCSV(state.transactions), 'text/csv');
      toast('Transactions CSV exported');
    });

    container.querySelector('#backup-export-btn').addEventListener('click', async () => {
      local.busy = true;
      render();
      try {
        const backupObj = await createBackup();
        downloadFile(`stockgo-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backupObj, null, 2), 'application/json');
        toast('Full JSON backup downloaded');
      } catch (err) {
        toast(err.message || 'Backup failed', 'error');
      } finally {
        local.busy = false;
        render();
      }
    });

    const backupInp = container.querySelector('#backup-file-input');
    if (backupInp) {
      backupInp.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const text = await file.text();
        confirmDialog({
          title: 'Restore Full Backup?',
          message: `This will replace your current business inventory, categories, transactions, and expenses using "${file.name}".`,
          confirmLabel: 'Restore Backup',
          onConfirm: async () => {
            const res = await restoreBackup(text);
            if (res.ok) {
              toast(`Restored ${res.products || 0} products & ${res.transactions || 0} transactions`);
            } else {
              toast(res.error || 'Restore failed', 'error');
            }
          },
        });
      });
    }

    const resetBtn = container.querySelector('#reset-all-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        confirmDialog({
          title: 'Reset All Business Data?',
          message: 'This permanently deletes all products, categories, transactions, and expenses for this workspace. Download a JSON backup first!',
          confirmLabel: 'Yes, Reset Data',
          onConfirm: async () => {
            const res = await resetAllData();
            if (res.ok) toast('Business data reset', 'info');
            else toast(res.error || 'Reset failed', 'error');
          },
        });
      });
    }
  }

  render();
}
