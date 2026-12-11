import { useEffect, useState } from 'react';
import {
  TrendingUp, Wallet, Receipt, DollarSign, PiggyBank, AlertCircle,
  Plus, Download, Trash2, CheckCircle2, Calendar,
} from 'lucide-react';
import {
  refreshAnalytics, saveExpense, payExpense, deleteExpense,
  recordTransactionPayment, formatMoney, formatDate,
} from '../lib/inventory.js';
import { exportFinancialReportPDF } from '../lib/pdf.js';
import { ProfitLossChart, SalesTrendChart } from '../components/Charts.jsx';
import { ConfirmDialog, useToast } from '../components/UI.jsx';

const EXPENSE_CATEGORIES = ['Rent', 'Utilities', 'Salaries', 'Shipping & Logistics', 'Marketing', 'Maintenance', 'Taxes & Fees', 'General'];

export default function Analytics({ analytics, expenses, currency, businessName, userRole }) {
  const toast = useToast();
  const [period, setPeriod] = useState('monthly');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tab, setTab] = useState('overview'); // 'overview' | 'ledger' | 'comparisons' | 'outstanding'
  const [loading, setLoading] = useState(false);

  const [expModal, setExpModal] = useState(false);
  const [expForm, setExpForm] = useState({
    title: '', category: 'General', amount: '', paidAmount: '', vendor: '', note: '', date: new Date().toISOString().slice(0, 10),
  });
  const [payModal, setPayModal] = useState(null); // { kind: 'txn' | 'expense', item }
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [confirm, setConfirm] = useState(null);

  useEffect(() => {
    load(period, from, to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  async function load(p = period, f = from, t = to) {
    setLoading(true);
    const res = await refreshAnalytics({ period: p, from: f, to: t });
    setLoading(false);
    if (!res.ok) toast(res.error || 'Failed to load analytics', 'error');
  }

  const s = analytics?.summary || {
    totalSalesRevenue: 0, purchaseExpenses: 0, cogs: 0, grossProfit: 0, grossMarginPct: 0,
    operatingExpenses: 0, netProfit: 0, netMarginPct: 0, stockPurchaseValue: 0,
    stockRetailValue: 0, outstandingReceivables: 0, outstandingPayables: 0, totalOutstanding: 0,
    salesCount: 0, purchasesCount: 0, expensesCount: 0, unitsSold: 0, unitsPurchased: 0,
  };

  async function submitExpense(e) {
    e.preventDefault();
    if (!expForm.title.trim() || Number(expForm.amount) <= 0) {
      toast('Enter a valid expense title and amount', 'error');
      return;
    }
    const res = await saveExpense({
      title: expForm.title.trim(),
      category: expForm.category,
      amount: Number(expForm.amount),
      paidAmount: expForm.paidAmount !== '' ? Number(expForm.paidAmount) : Number(expForm.amount),
      vendor: expForm.vendor.trim(),
      note: expForm.note.trim(),
      date: expForm.date,
    });
    if (res.ok) {
      toast('Operating expense recorded');
      setExpModal(false);
      setExpForm({ title: '', category: 'General', amount: '', paidAmount: '', vendor: '', note: '', date: new Date().toISOString().slice(0, 10) });
      load(period, from, to);
    } else {
      toast(res.error, 'error');
    }
  }

  async function submitPayment(e) {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!amt || amt <= 0) { toast('Enter a valid payment amount', 'error'); return; }
    const res = payModal.kind === 'txn'
      ? await recordTransactionPayment(payModal.item.id, { amount: amt, method: payMethod })
      : await payExpense(payModal.item.id, { amount: amt, method: payMethod });
    if (res.ok) {
      toast('Payment recorded and analytics updated');
      setPayModal(null);
      setPayAmount('');
      load(period, from, to);
    } else {
      toast(res.error, 'error');
    }
  }

  const unpaidExpenses = (expenses || []).filter((e) => e.dueAmount > 0);
  const outstandingTxns = analytics?.outstandingTransactions || [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Income &amp; Profit Analytics</h1>
          <p className="page-sub">Real revenue, COGS, gross &amp; net profit, expenses, and outstanding dues</p>
        </div>
        <div className="head-actions">
          <button className="btn btn-outline" onClick={() => setExpModal(true)}>
            <Plus size={16} /> Record Expense
          </button>
          <button
            className="btn btn-primary"
            onClick={() => { exportFinancialReportPDF(analytics, currency, businessName); toast('Financial P&L PDF downloaded'); }}
          >
            <Download size={16} /> Export P&amp;L PDF
          </button>
        </div>
      </div>

      {/* Period Filter Bar */}
      <div className="card filter-card">
        <div className="filter-bar wrap" style={{ marginBottom: 0 }}>
          <div className="period-pills">
            {[
              ['daily', 'Daily'],
              ['weekly', 'Weekly'],
              ['monthly', 'Monthly'],
              ['yearly', 'Yearly'],
              ['all', 'All Time'],
              ['custom', 'Custom'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`period-pill ${period === id ? 'active' : ''}`}
                onClick={() => setPeriod(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {period === 'custom' && (
            <>
              <label className="date-label"><Calendar size={14} /> From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="date-label">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => load('custom', from, to)}>Apply</button>
            </>
          )}
          {loading && <span className="cell-muted cell-small">Updating...</span>}
        </div>
      </div>

      {/* Revenue vs Actual Profit Distinction Banner */}
      <div className="profit-distinction">
        <div>
          <strong>Revenue vs Actual Profit:</strong> Sales Revenue (<strong>{formatMoney(s.totalSalesRevenue, currency)}</strong>) is total invoiced sales before costs.
          {' '}Subtracting Cost of Goods Sold (<strong>{formatMoney(s.cogs, currency)}</strong>) yields Gross Profit (<strong>{formatMoney(s.grossProfit, currency)}</strong>),
          {' '}and subtracting Operating Expenses (<strong>{formatMoney(s.operatingExpenses, currency)}</strong>) yields your actual <strong>Net Profit ({formatMoney(s.netProfit, currency)})</strong>.
        </div>
      </div>

      {/* Financial KPIs */}
      <div className="stat-grid">
        <div className="stat-card tone-blue">
          <div className="stat-icon"><DollarSign size={20} /></div>
          <div className="stat-body">
            <span className="stat-label">Total Sales Revenue</span>
            <strong className="stat-value">{formatMoney(s.totalSalesRevenue, currency)}</strong>
            <span className="stat-sub">{s.salesCount} sales · {s.unitsSold} units sold</span>
          </div>
        </div>
        <div className="stat-card tone-orange">
          <div className="stat-icon"><Receipt size={20} /></div>
          <div className="stat-body">
            <span className="stat-label">COGS &amp; Operating Expenses</span>
            <strong className="stat-value">{formatMoney(s.cogs + s.operatingExpenses, currency)}</strong>
            <span className="stat-sub">COGS {formatMoney(s.cogs, currency)} · OpEx {formatMoney(s.operatingExpenses, currency)}</span>
          </div>
        </div>
        <div className="stat-card tone-teal">
          <div className="stat-icon"><TrendingUp size={20} /></div>
          <div className="stat-body">
            <span className="stat-label">Gross Profit</span>
            <strong className="stat-value">{formatMoney(s.grossProfit, currency)}</strong>
            <span className="stat-sub">{s.grossMarginPct.toFixed(1)}% gross margin</span>
          </div>
        </div>
        <div className={`stat-card ${s.netProfit >= 0 ? 'tone-green' : 'tone-red'}`}>
          <div className="stat-icon"><PiggyBank size={20} /></div>
          <div className="stat-body">
            <span className="stat-label">Actual Net Profit</span>
            <strong className="stat-value">{formatMoney(s.netProfit, currency)}</strong>
            <span className="stat-sub">{s.netMarginPct.toFixed(1)}% net margin</span>
          </div>
        </div>
        <div className="stat-card tone-violet">
          <div className="stat-icon"><Wallet size={20} /></div>
          <div className="stat-body">
            <span className="stat-label">Stock Purchase Value</span>
            <strong className="stat-value">{formatMoney(s.stockPurchaseValue, currency)}</strong>
            <span className="stat-sub">Purchases in period: {formatMoney(s.purchaseExpenses, currency)}</span>
          </div>
        </div>
        <div className="stat-card tone-red">
          <div className="stat-icon"><AlertCircle size={20} /></div>
          <div className="stat-body">
            <span className="stat-label">Outstanding Payments</span>
            <strong className="stat-value">{formatMoney(s.totalOutstanding, currency)}</strong>
            <span className="stat-sub">Receivable {formatMoney(s.outstandingReceivables, currency)} · Payable {formatMoney(s.outstandingPayables, currency)}</span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs" style={{ marginTop: 20 }}>
        <button className={`tab ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>P&amp;L &amp; Sales Trends</button>
        <button className={`tab ${tab === 'ledger' ? 'active' : ''}`} onClick={() => setTab('ledger')}>Date-wise Income &amp; Expenses</button>
        <button className={`tab ${tab === 'comparisons' ? 'active' : ''}`} onClick={() => setTab('comparisons')}>Monthly &amp; Annual Summary</button>
        <button className={`tab ${tab === 'outstanding' ? 'active' : ''}`} onClick={() => setTab('outstanding')}>
          Outstanding Dues ({outstandingTxns.length + unpaidExpenses.length})
        </button>
      </div>

      {tab === 'overview' && (
        <>
          <div className="grid-2" style={{ marginTop: 0 }}>
            <div className="card">
              <div className="card-head"><h2>Profit &amp; Loss Breakdown</h2></div>
              <ProfitLossChart data={analytics?.dateWiseSeries || []} currency={currency} />
            </div>
            <div className="card">
              <div className="card-head"><h2>Sales Revenue Trend</h2></div>
              <SalesTrendChart data={analytics?.dateWiseSeries || []} currency={currency} />
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head"><h2>Top Profitable Products (Period)</h2></div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Product</th><th>Sold</th><th>Revenue</th><th>COGS</th><th>Gross Profit</th><th>Margin</th></tr>
                  </thead>
                  <tbody>
                    {(analytics?.topProfitableProducts || []).map((p) => (
                      <tr key={p.productName}>
                        <td className="cell-strong">{p.productName}</td>
                        <td>{p.unitsSold}</td>
                        <td>{formatMoney(p.revenue, currency)}</td>
                        <td className="cell-muted">{formatMoney(p.cogs, currency)}</td>
                        <td className={p.grossProfit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(p.grossProfit, currency)}</td>
                        <td>{p.marginPct.toFixed(1)}%</td>
                      </tr>
                    ))}
                    {!(analytics?.topProfitableProducts || []).length && (
                      <tr><td colSpan="6" className="empty-row">No sales recorded in this period</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h2>Operating Expenses</h2>
                <button className="btn btn-outline btn-sm" onClick={() => setExpModal(true)}><Plus size={14} /> Add</button>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Expense</th><th>Category</th><th>Amount</th><th>Status</th><th /></tr></thead>
                  <tbody>
                    {(expenses || []).slice(0, 10).map((exp) => (
                      <tr key={exp.id}>
                        <td className="cell-muted">{formatDate(exp.date)}</td>
                        <td className="cell-strong">{exp.title}</td>
                        <td><span className="chip">{exp.category}</span></td>
                        <td className="cell-strong">{formatMoney(exp.amount, currency)}</td>
                        <td><span className={`pill ${exp.paymentStatus === 'PAID' ? 'pill-ok' : 'pill-warn'}`}>{exp.paymentStatus}</span></td>
                        <td className="th-actions">
                          {['OWNER', 'MANAGER'].includes(userRole) && (
                            <button
                              className="icon-btn icon-danger"
                              onClick={() => setConfirm({
                                title: 'Delete expense?',
                                message: `Remove "${exp.title}" (${formatMoney(exp.amount, currency)})?`,
                                onConfirm: async () => { await deleteExpense(exp.id); toast('Expense deleted'); setConfirm(null); },
                              })}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!(expenses || []).length && <tr><td colSpan="6" className="empty-row">No operating expenses recorded</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {tab === 'ledger' && (
        <div className="card">
          <div className="card-head"><h2>Date-wise Income, Costs &amp; Net Profit</h2></div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date / Period</th><th>Sales Revenue</th><th>COGS</th><th>Gross Profit</th>
                  <th>Stock Purchases</th><th>Operating Expenses</th><th>Actual Net Profit</th>
                </tr>
              </thead>
              <tbody>
                {(analytics?.dateWiseSeries || []).map((r) => (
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
                {!(analytics?.dateWiseSeries || []).length && (
                  <tr><td colSpan="7" className="empty-row">No ledger entries in this period</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'comparisons' && (
        <div className="stack">
          <div className="card">
            <div className="card-head"><h2>Monthly Comparison (Last 12 Months)</h2></div>
            <ProfitLossChart data={analytics?.monthlyComparison || []} currency={currency} />
            <div className="table-wrap" style={{ marginTop: 16 }}>
              <table>
                <thead>
                  <tr><th>Month</th><th>Revenue</th><th>COGS</th><th>Gross Profit</th><th>Purchases</th><th>Op. Expenses</th><th>Net Profit</th></tr>
                </thead>
                <tbody>
                  {(analytics?.monthlyComparison || []).map((m) => (
                    <tr key={m.key}>
                      <td className="cell-strong">{m.label}</td>
                      <td>{formatMoney(m.salesRevenue, currency)}</td>
                      <td className="cell-muted">{formatMoney(m.cogs, currency)}</td>
                      <td className={m.grossProfit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(m.grossProfit, currency)}</td>
                      <td>{formatMoney(m.purchaseExpenses, currency)}</td>
                      <td>{formatMoney(m.operatingExpenses, currency)}</td>
                      <td className={m.netProfit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(m.netProfit, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h2>Annual Summary</h2></div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Year</th><th>Sales Revenue</th><th>COGS</th><th>Gross Profit</th><th>Purchase Expenses</th><th>Op. Expenses</th><th>Net Profit</th></tr>
                </thead>
                <tbody>
                  {(analytics?.annualSummary || []).map((y) => (
                    <tr key={y.year}>
                      <td className="cell-strong">{y.year}</td>
                      <td>{formatMoney(y.salesRevenue, currency)}</td>
                      <td className="cell-muted">{formatMoney(y.cogs, currency)}</td>
                      <td className={y.grossProfit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(y.grossProfit, currency)}</td>
                      <td>{formatMoney(y.purchaseExpenses, currency)}</td>
                      <td>{formatMoney(y.operatingExpenses, currency)}</td>
                      <td className={y.netProfit >= 0 ? 'cell-profit' : 'cell-loss'}>{formatMoney(y.netProfit, currency)}</td>
                    </tr>
                  ))}
                  {!(analytics?.annualSummary || []).length && (
                    <tr><td colSpan="7" className="empty-row">No annual data yet</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'outstanding' && (
        <div className="stack">
          <div className="card">
            <div className="card-head"><h2>Outstanding Receivables &amp; Payables (Stock Transactions)</h2></div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Date</th><th>Type</th><th>Product</th><th>Party</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th><th /></tr>
                </thead>
                <tbody>
                  {outstandingTxns.map((t) => (
                    <tr key={t.id}>
                      <td className="cell-muted">{formatDate(t.date)}</td>
                      <td><span className={`pill ${t.type === 'out' ? 'pill-ok' : 'pill-warn'}`}>{t.type === 'out' ? 'Receivable' : 'Payable'}</span></td>
                      <td className="cell-strong">{t.productName}</td>
                      <td>{t.counterparty || '-'}</td>
                      <td>{formatMoney(t.totalAmount, currency)}</td>
                      <td>{formatMoney(t.paidAmount, currency)}</td>
                      <td className="cell-loss">{formatMoney(t.dueAmount, currency)}</td>
                      <td><span className="pill pill-warn">{t.paymentStatus}</span></td>
                      <td className="th-actions">
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => { setPayModal({ kind: 'txn', item: t }); setPayAmount(String(t.dueAmount)); }}
                        >
                          <CheckCircle2 size={14} /> Record Payment
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!outstandingTxns.length && <tr><td colSpan="9" className="empty-row">No outstanding invoice or purchase dues</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {unpaidExpenses.length > 0 && (
            <div className="card">
              <div className="card-head"><h2>Unpaid Operating Expenses</h2></div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Title</th><th>Vendor</th><th>Total</th><th>Paid</th><th>Due</th><th /></tr></thead>
                  <tbody>
                    {unpaidExpenses.map((e) => (
                      <tr key={e.id}>
                        <td className="cell-muted">{formatDate(e.date)}</td>
                        <td className="cell-strong">{e.title}</td>
                        <td>{e.vendor || '-'}</td>
                        <td>{formatMoney(e.amount, currency)}</td>
                        <td>{formatMoney(e.paidAmount, currency)}</td>
                        <td className="cell-loss">{formatMoney(e.dueAmount, currency)}</td>
                        <td className="th-actions">
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => { setPayModal({ kind: 'expense', item: e }); setPayAmount(String(e.dueAmount)); }}
                          >
                            Pay Due
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add Expense Modal */}
      {expModal && (
        <div className="modal-overlay" onClick={() => setExpModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><h3>Record Operating Expense</h3></div>
            <form onSubmit={submitExpense}>
              <div className="form-grid">
                <div className="field">
                  <label>Title *</label>
                  <input required value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} placeholder="e.g. Shop Rent, Electricity Bill" />
                </div>
                <div className="field">
                  <label>Category</label>
                  <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Total Amount ({currency}) *</label>
                  <input type="number" step="0.01" min="0.01" required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} />
                </div>
                <div className="field">
                  <label>Paid Now ({currency}) — leave blank if paid in full</label>
                  <input type="number" step="0.01" min="0" value={expForm.paidAmount} onChange={(e) => setExpForm({ ...expForm, paidAmount: e.target.value })} placeholder={expForm.amount || 'Full amount'} />
                </div>
                <div className="field">
                  <label>Vendor / Payee</label>
                  <input value={expForm.vendor} onChange={(e) => setExpForm({ ...expForm, vendor: e.target.value })} placeholder="Optional" />
                </div>
                <div className="field">
                  <label>Date</label>
                  <input type="date" value={expForm.date} onChange={(e) => setExpForm({ ...expForm, date: e.target.value })} />
                </div>
                <div className="field field-full">
                  <label>Note</label>
                  <input value={expForm.note} onChange={(e) => setExpForm({ ...expForm, note: e.target.value })} placeholder="Optional note" />
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setExpModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Expense</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payModal && (
        <div className="modal-overlay" onClick={() => setPayModal(null)}>
          <div className="modal modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><h3>Record Payment</h3></div>
            <form onSubmit={submitPayment}>
              <p className="cell-muted" style={{ marginBottom: 12 }}>
                Remaining due: <strong>{formatMoney(payModal.item.dueAmount, currency)}</strong>
              </p>
              <div className="form-grid" style={{ gridTemplateColumns: '1fr' }}>
                <div className="field">
                  <label>Amount ({currency}) *</label>
                  <input type="number" step="0.01" min="0.01" max={payModal.item.dueAmount} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                </div>
                <div className="field">
                  <label>Payment Method</label>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="UPI / Card">UPI / Card</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setPayModal(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Apply Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        message={confirm?.message}
        onCancel={() => setConfirm(null)}
        onConfirm={confirm?.onConfirm}
      />
    </div>
  );
}
