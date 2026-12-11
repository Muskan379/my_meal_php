import { useRef, useState } from 'react';
import {
  Upload, Download, FileSpreadsheet, DatabaseBackup, Trash2, ShieldAlert, FileJson,
} from 'lucide-react';
import {
  parseProductsCSV, importProducts, createBackup, restoreBackup,
  downloadFile, productsToCSV, transactionsToCSV, resetAllData,
} from '../lib/dataTransfer.js';
import { ConfirmDialog, useToast } from '../components/UI.jsx';

export default function DataBackup({ products, transactions, categories, userRole = 'OWNER' }) {
  const toast = useToast();
  const csvInputRef = useRef(null);
  const backupInputRef = useRef(null);
  const [csvResult, setCsvResult] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const isOwner = userRole === 'OWNER';
  const canManage = ['OWNER', 'MANAGER'].includes(userRole);

  function onCSVFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = parseProductsCSV(String(reader.result));
      if (!res.ok) { toast(res.error, 'error'); return; }
      setCsvResult(res);
      toast(`${res.products.length} rows found. Review and import below.`, 'info');
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function runImport() {
    if (!csvResult?.products?.length) return;
    const res = await importProducts(csvResult.products);
    if (res.ok) {
      toast(`${res.added} new products added, ${res.updated} existing updated`);
      setCsvResult(null);
    } else {
      toast(res.error || 'Import failed', 'error');
    }
  }

  function onBackupFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setConfirm({
        title: 'Restore database backup?',
        message: 'All current products, categories, transactions and expenses in your business database will be REPLACED with the backup file contents.',
        confirmLabel: 'Restore',
        onConfirm: async () => {
          const res = await restoreBackup(String(reader.result));
          if (res.ok) toast(`Restored ${res.products} products, ${res.transactions} transactions`);
          else toast(res.error, 'error');
          setConfirm(null);
        },
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  async function downloadBackup() {
    try {
      const data = await createBackup();
      downloadFile(`stockgo-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
      toast('Database backup downloaded');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Backup &amp; Data</h1>
          <p className="page-sub">Import, export and safeguard your PostgreSQL business data</p>
        </div>
      </div>

      <div className="data-grid">
        <div className="card data-card">
          <div className="data-icon"><FileSpreadsheet size={20} /></div>
          <h3>CSV Import</h3>
          <p>Bulk-add or update products from a spreadsheet. Columns: name, sku, category, unit, purchasePrice, sellingPrice, quantity, lowStockLimit, supplier.</p>
          <input ref={csvInputRef} type="file" accept=".csv,text/csv" hidden onChange={onCSVFile} />
          <div className="btn-row">
            <button className="btn btn-primary" disabled={!canManage} onClick={() => csvInputRef.current?.click()}><Upload size={16} /> Choose CSV file</button>
            <button
              className="btn btn-outline"
              onClick={() => { downloadFile('stockgo-product-template.csv', productsToCSV([{ name: 'Sample Product', sku: 'SKU001', category: 'Groceries', unit: 'Piece', purchasePrice: '1.00', sellingPrice: '1.50', quantity: '10', lowStockLimit: '3', supplier: '', notes: '' }]), 'text/csv'); }}
            >
              Download template
            </button>
          </div>
          {csvResult && (
            <div className="csv-preview">
              <div className="csv-preview-head">
                <strong>{csvResult.products.length} rows parsed</strong>
                <button className="btn btn-primary btn-sm" onClick={runImport}>Import now</button>
              </div>
              <ul>
                {csvResult.products.slice(0, 6).map((p, i) => (
                  <li key={i}>{p.name} — {p.quantity} {p.unit} · {p.category}</li>
                ))}
                {csvResult.products.length > 6 && <li>...and {csvResult.products.length - 6} more</li>}
              </ul>
              {csvResult.errors.length > 0 && <div className="csv-warnings">{csvResult.errors.slice(0, 3).join(' ')}</div>}
              <button className="btn btn-ghost btn-sm" onClick={() => setCsvResult(null)}>Cancel</button>
            </div>
          )}
        </div>

        <div className="card data-card">
          <div className="data-icon"><Download size={20} /></div>
          <h3>CSV Export</h3>
          <p>Download your full product list or transaction history as spreadsheet-ready CSV files.</p>
          <div className="btn-row">
            <button className="btn btn-outline" onClick={() => { downloadFile('stockgo-products.csv', productsToCSV(products), 'text/csv'); toast(`Exported ${products.length} products`); }}>
              Products CSV
            </button>
            <button className="btn btn-outline" onClick={() => { downloadFile('stockgo-transactions.csv', transactionsToCSV(transactions), 'text/csv'); toast(`Exported ${transactions.length} transactions`); }}>
              Transactions CSV
            </button>
          </div>
        </div>

        <div className="card data-card">
          <div className="data-icon"><DatabaseBackup size={20} /></div>
          <h3>Database Backup &amp; Restore</h3>
          <p>Save your entire isolated business database (products, categories, transactions, payments, expenses, settings) to JSON, or restore atomically.</p>
          <input ref={backupInputRef} type="file" accept=".json,application/json" hidden onChange={onBackupFile} />
          <div className="btn-row">
            <button className="btn btn-primary" disabled={!canManage} onClick={downloadBackup}><Download size={16} /> Download backup</button>
            <button className="btn btn-outline" disabled={!isOwner} title={!isOwner ? 'Only business owners can restore backups' : ''} onClick={() => backupInputRef.current?.click()}>
              <Upload size={16} /> Restore from file
            </button>
          </div>
          {!isOwner && <span className="cell-muted cell-small">Note: Only the Business Owner can perform a full database restore.</span>}
        </div>

        <div className="card data-card danger-zone">
          <div className="data-icon danger"><ShieldAlert size={20} /></div>
          <h3>Reset Business Data</h3>
          <p>Clear all products, transactions and expenses for this business and start fresh. Only the Business Owner can perform this action.</p>
          <button
            className="btn btn-danger"
            disabled={!isOwner}
            onClick={() => setConfirm({
              title: 'Reset all business data?',
              message: 'Every product, transaction, payment and expense for your business will be permanently deleted from PostgreSQL. Download a backup first.',
              confirmLabel: 'Delete everything',
              onConfirm: async () => {
                const res = await resetAllData();
                if (res.ok) toast('All business data cleared', 'info');
                else toast(res.error, 'error');
                setConfirm(null);
              },
            })}
          >
            <Trash2 size={16} /> Reset all data
          </button>
          <div className="data-counts">
            <span><FileJson size={14} /> {products.length} products · {transactions.length} transactions · {categories.length} categories</span>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        onCancel={() => setConfirm(null)}
        onConfirm={confirm?.onConfirm}
      />
    </div>
  );
}
