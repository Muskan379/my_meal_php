import { useEffect, useMemo, useState } from 'react';
import { Download, FileText, Layers, TrendingUp, ShoppingCart, PackageCheck, DollarSign } from 'lucide-react';
import { categoryBreakdown, formatMoney, formatDate } from '../lib/inventory.js';
import { apiFetch } from '../lib/api.js';
import { downloadFile } from '../lib/dataTransfer.js';
import {
  exportCategoryReportPDF,
  exportItemReportPDF,
  exportStockSheetPDF,
  exportFinancialReportPDF,
  exportSalesOrPurchasePDF,
} from '../lib/pdf.js';
import { useToast } from '../components/UI.jsx';

export default function Reports({ products, transactions, categories, currency, businessName }) {
  const toast = useToast();
  const [tab, setTab] = useState('financial'); // 'financial' | 'sales' | 'purchase' | 'stock' | 'category' | 'item'
  const [period, setPeriod] = useState('monthly');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(false);

  const [catFilter, setCatFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);

  const breakdown = useMemo(() => categoryBreakdown(products), [products]);

  useEffect(() => {
    if (['financial', 'sales', 'purchase', 'stock'].includes(tab)) {
      fetchServerReport(tab, period, from, to);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, period]);

  async function fetchServerReport(type = tab, p = period, f = from, t = to) {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        type,
        period: p,
        ...(f ? { from: f } : {}),
        ...(t ? { to: t } : {}),
      }).toString();
      const res = await apiFetch(`/api/reports/generate?${qs}`);
      setReportData(res);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function downloadServerCSV(type) {
    try {
      const qs = new URLSearchParams({
        type,
        period,
        format: 'csv',
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      }).toString();
      const csv = await apiFetch(`/api/reports/generate?${qs}`, { responseType: 'text' });
      downloadFile(`stockgo-${type}-report.csv`, csv, 'text/csv');
      toast(`${type.toUpperCase()} CSV downloaded`);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const itemTransactions = useMemo(() => {
    if (!selectedItem) return [];
    return transactions
      .filter((t) => t.productId === selectedItem.id)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [transactions, selectedItem]);

  const itemStats = useMemo(() => {
    if (!selectedItem) return null;
    const inQty = itemTransactions.filter((t) => t.type === 'in').reduce((s, t) => s + t.quantity, 0);
    const outQty = itemTransactions.filter((t) => t.type === 'out').reduce((s, t) => s + t.quantity, 0);
    const revenue = itemTransactions.filter((t) => t.type === 'out').reduce((s, t) => s + t.quantity * (t.rate || 0), 0);
    const cost = itemTransactions.filter((t) => t.type === 'in').reduce((s, t) => s + t.quantity * (t.rate || 0), 0);
    return { inQty, outQty, revenue, cost };
  }, [itemTransactions, selectedItem]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => (catFilter === 'all' || p.category === catFilter) && (!q || p.name.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, catFilter, search]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Reports</h1>
          <p className="page-sub">Generate, view and download Financial, Sales, Purchase, Stock, Category &amp; Item reports in PDF and CSV</p>
        </div>
        <div className="head-actions">
          {tab === 'financial' && (
            <>
              <button className="btn btn-ghost" onClick={() => downloadServerCSV('financial')}><Download size={16} /> Profit CSV</button>
              <button className="btn btn-primary" onClick={() => { exportFinancialReportPDF(reportData, currency, businessName); toast('Financial & Profit PDF downloaded'); }}>
                <Download size={16} /> Financial PDF
              </button>
            </>
          )}
          {(tab === 'sales' || tab === 'purchase') && (
            <>
              <button className="btn btn-ghost" onClick={() => downloadServerCSV(tab)}><Download size={16} /> CSV</button>
              <button className="btn btn-primary" onClick={() => { exportSalesOrPurchasePDF(reportData?.records || [], tab, currency, businessName); toast(`${tab} report PDF downloaded`); }}>
                <Download size={16} /> PDF
              </button>
            </>
          )}
          {tab === 'stock' && (
            <>
              <button className="btn btn-ghost" onClick={() => downloadServerCSV('stock')}><Download size={16} /> Stock CSV</button>
              <button className="btn btn-primary" onClick={() => { exportStockSheetPDF(products, categories, currency); toast('Stock valuation PDF downloaded'); }}>
                <Download size={16} /> Stock PDF
              </button>
            </>
          )}
          {tab === 'category' && (
            <button className="btn btn-primary" onClick={() => { exportCategoryReportPDF(breakdown, products, currency); toast('Category report PDF downloaded'); }}>
              <Download size={16} /> Export PDF
            </button>
          )}
          {tab === 'item' && (
            <button className="btn btn-ghost" onClick={() => { exportStockSheetPDF(filteredItems, categories, currency); toast('Stock sheet PDF downloaded'); }}>
              <Download size={16} /> Stock sheet PDF
            </button>
          )}
        </div>
      </div>

      <div className="tabs" style={{ overflowX: 'auto' }}>
        <button className={`tab ${tab === 'financial' ? 'active' : ''}`} onClick={() => setTab('financial')}><TrendingUp size={16} /> Financial &amp; Profit</button>
        <button className={`tab ${tab === 'sales' ? 'active' : ''}`} onClick={() => setTab('sales')}><DollarSign size={16} /> Sales</button>
        <button className={`tab ${tab === 'purchase' ? 'active' : ''}`} onClick={() => setTab('purchase')}><ShoppingCart size={16} /> Purchases</button>
        <button className={`tab ${tab === 'stock' ? 'active' : ''}`} onClick={() => setTab('stock')}><PackageCheck size={16} /> Stock Report</button>
        <button className={`tab ${tab === 'category' ? 'active' : ''}`} onClick={() => setTab('category')}><Layers size={16} /> Category</button>
        <button className={`tab ${tab === 'item' ? 'active' : ''}`} onClick={() => setTab('item')}><FileText size={16} /> Item</button>
      </div>

      {['financial', 'sales', 'purchase'].includes(tab) && (
        <div className="filter-bar wrap">
          <div className="period-pills">
            {[['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly'], ['all', 'All Time'], ['custom', 'Custom']].map(([id, label]) => (
              <button key={id} type="button" className={`period-pill ${period === id ? 'active' : ''}`} onClick={() => setPeriod(id)}>{label}</button>
            ))}
          </div>
          {period === 'custom' && (
            <>
              <label className="date-label">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="date-label">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
              <button className="btn btn-primary btn-sm" onClick={() => fetchServerReport(tab, 'custom', from, to)}>Run</button>
            </>
          )}
          {loading && <span className="cell-muted cell-small">Loading report...</span>}
        </div>
      )}

      {tab === 'financial' && reportData?.summary && (
        <div className="stack">
          <div className="txn-summary">
            <div className="txn-sum-card neutral"><span>Sales Revenue</span><strong>{formatMoney(reportData.summary.totalSalesRevenue, currency)}</strong></div>
            <div className="txn-sum-card out"><span>COGS + OpEx</span><strong>{formatMoney(reportData.summary.cogs + reportData.summary.operatingExpenses, currency)}</strong></div>
            <div className="txn-sum-card in"><span>Gross Profit</span><strong>{formatMoney(reportData.summary.grossProfit, currency)}</strong></div>
            <div className="txn-sum-card in"><span>Net Profit (Actual)</span><strong>{formatMoney(reportData.summary.netProfit, currency)}</strong></div>
          </div>
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead><tr><th>Period</th><th>Revenue</th><th>COGS</th><th>Gross Profit</th><th>Purchases</th><th>Op. Expenses</th><th>Net Profit</th></tr></thead>
                <tbody>
                  {(reportData.dateWiseSeries || []).map((r) => (
                    <tr key={r.key}>
                      <td className="cell-strong">{r.label}</td>
                      <td>{formatMoney(r.salesRevenue, currency)}</td>
                      <td className="cell-muted">{formatMoney(r.cogs, currency)}</td>
                      <td className={r.grossProfit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(r.grossProfit, currency)}</td>
                      <td>{formatMoney(r.purchaseExpenses, currency)}</td>
                      <td>{formatMoney(r.operatingExpenses, currency)}</td>
                      <td className={r.netProfit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(r.netProfit, currency)}</td>
                    </tr>
                  ))}
                  {!(reportData.dateWiseSeries || []).length && <tr><td colSpan="7" className="empty-row">No financial records for this range</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {(tab === 'sales' || tab === 'purchase') && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Product</th><th>Qty</th><th>Rate</th><th>Total</th>
                  {tab === 'sales' && <><th>COGS</th><th>Gross Profit</th></>}
                  <th>Paid</th><th>Due</th><th>Status</th><th>{tab === 'sales' ? 'Customer' : 'Supplier'}</th>
                </tr>
              </thead>
              <tbody>
                {(reportData?.records || []).map((r) => (
                  <tr key={r.id}>
                    <td className="cell-muted">{formatDate(r.date)}</td>
                    <td className="cell-strong">{r.productName}</td>
                    <td>{r.quantity} {r.unit}</td>
                    <td>{formatMoney(r.rate, currency)}</td>
                    <td className="cell-strong">{formatMoney(r.totalAmount, currency)}</td>
                    {tab === 'sales' && (
                      <>
                        <td className="cell-muted">{formatMoney(r.cogs, currency)}</td>
                        <td className={r.profit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(r.profit, currency)}</td>
                      </>
                    )}
                    <td>{formatMoney(r.paidAmount, currency)}</td>
                    <td className={r.dueAmount > 0 ? 'cell-loss' : 'cell-muted'}>{formatMoney(r.dueAmount, currency)}</td>
                    <td><span className={`pill ${r.paymentStatus === 'PAID' ? 'pill-ok' : 'pill-warn'}`}>{r.paymentStatus}</span></td>
                    <td className="cell-muted">{r.counterparty || '-'}</td>
                  </tr>
                ))}
                {!(reportData?.records || []).length && <tr><td colSpan={tab === 'sales' ? 11 : 9} className="empty-row">No records in this period</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'stock' && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Product</th><th>Category</th><th>Stock</th><th>Cost</th><th>Price</th><th>Stock Purchase Value</th><th>Retail Value</th><th>Potential Profit</th><th>Status</th></tr>
              </thead>
              <tbody>
                {(reportData?.records || []).map((r) => (
                  <tr key={r.id}>
                    <td className="cell-strong">{r.name}</td>
                    <td><span className="chip">{r.category}</span></td>
                    <td>{r.quantity} {r.unit}</td>
                    <td>{formatMoney(r.purchasePrice, currency)}</td>
                    <td>{formatMoney(r.sellingPrice, currency)}</td>
                    <td className="cell-strong">{formatMoney(r.stockPurchaseValue, currency)}</td>
                    <td>{formatMoney(r.stockRetailValue, currency)}</td>
                    <td className="cell-profit">{formatMoney(r.potentialProfit, currency)}</td>
                    <td><span className={`pill ${r.status === 'OK' ? 'pill-ok' : r.status === 'Low' ? 'pill-warn' : 'pill-danger'}`}>{r.status}</span></td>
                  </tr>
                ))}
                {!(reportData?.records || []).length && <tr><td colSpan="9" className="empty-row">No stock items found</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'category' && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Category</th><th>Products</th><th>Units in stock</th>
                  <th>Stock value</th><th>Retail value</th><th>Potential profit</th><th />
                </tr>
              </thead>
              <tbody>
                {breakdown.map((c) => {
                  const prods = products.filter((p) => p.category === c.category);
                  const retail = prods.reduce((s, p) => s + p.quantity * p.sellingPrice, 0);
                  return (
                    <tr key={c.category}>
                      <td className="cell-strong">{c.category}</td>
                      <td>{c.items}</td>
                      <td>{c.units}</td>
                      <td>{formatMoney(c.value, currency)}</td>
                      <td>{formatMoney(retail, currency)}</td>
                      <td className="cell-profit">{formatMoney(retail - c.value, currency)}</td>
                      <td>
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => { exportCategoryReportPDF([c], prods, currency); toast(`"${c.category}" report PDF downloaded`); }}
                        >
                          <Download size={14} /> PDF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="cell-strong">Total</td>
                  <td className="cell-strong">{products.length}</td>
                  <td className="cell-strong">{breakdown.reduce((s, c) => s + c.units, 0)}</td>
                  <td className="cell-strong">{formatMoney(breakdown.reduce((s, c) => s + c.value, 0), currency)}</td>
                  <td className="cell-strong">{formatMoney(products.reduce((s, p) => s + p.quantity * p.sellingPrice, 0), currency)}</td>
                  <td className="cell-strong">{formatMoney(products.reduce((s, p) => s + p.quantity * (p.sellingPrice - p.purchasePrice), 0), currency)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {tab === 'item' && (
        <>
          <div className="filter-bar">
            <div className="search-box">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items..." />
            </div>
            <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="all">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {selectedItem && (
            <div className="card item-report-card">
              <div className="card-head">
                <h2>{selectedItem.name} — movement history</h2>
                <div className="btn-row">
                  <button className="btn btn-primary btn-sm" onClick={() => { exportItemReportPDF(selectedItem, itemTransactions, currency); toast('Item report PDF downloaded'); }}>
                    <Download size={14} /> Export PDF
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setSelectedItem(null)}>Close</button>
                </div>
              </div>
              <div className="txn-summary">
                <div className="txn-sum-card in"><span>Received</span><strong>{itemStats.inQty}</strong><span>{formatMoney(itemStats.cost, currency)} cost</span></div>
                <div className="txn-sum-card out"><span>Issued</span><strong>{itemStats.outQty}</strong><span>{formatMoney(itemStats.revenue, currency)} sales</span></div>
                <div className="txn-sum-card neutral"><span>On hand</span><strong>{selectedItem.quantity} {selectedItem.unit}</strong><span>{formatMoney(selectedItem.quantity * selectedItem.purchasePrice, currency)}</span></div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Type</th><th>Qty</th><th>Rate</th><th>Value</th><th>Reference</th></tr></thead>
                  <tbody>
                    {itemTransactions.map((t) => (
                      <tr key={t.id}>
                        <td className="cell-muted">{new Date(t.date).toLocaleDateString()}</td>
                        <td><span className={`pill ${t.type === 'in' ? 'pill-in' : 'pill-out'}`}>{t.type === 'in' ? 'In' : 'Out'}</span></td>
                        <td>{t.quantity} {t.unit}</td>
                        <td>{formatMoney(t.rate, currency)}</td>
                        <td className="cell-strong">{formatMoney(t.quantity * (t.rate || 0), currency)}</td>
                        <td className="cell-muted">{t.reference}</td>
                      </tr>
                    ))}
                    {itemTransactions.length === 0 && <tr><td colSpan="6" className="empty-row">No movement recorded</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Item</th><th>Category</th><th>Stock</th><th>Cost</th><th>Price</th><th>Stock value</th><th /></tr>
                </thead>
                <tbody>
                  {filteredItems.map((p) => (
                    <tr key={p.id} className={selectedItem?.id === p.id ? 'row-selected' : ''}>
                      <td className="cell-strong">{p.name}</td>
                      <td><span className="chip">{p.category}</span></td>
                      <td>{p.quantity} {p.unit}</td>
                      <td>{formatMoney(p.purchasePrice, currency)}</td>
                      <td>{formatMoney(p.sellingPrice, currency)}</td>
                      <td className="cell-strong">{formatMoney(p.quantity * p.purchasePrice, currency)}</td>
                      <td>
                        <button className="btn btn-outline btn-sm" onClick={() => setSelectedItem(p)}>View report</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
