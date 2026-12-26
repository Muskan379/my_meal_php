import { formatDateTime } from './store.js';

const BRAND = [13, 79, 132];

function createDoc(options = {}) {
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) {
    throw new Error('PDF library is still loading. Please try again.');
  }
  return new jsPDF(options);
}

function runAutoTable(doc, config) {
  if (typeof doc.autoTable === 'function') {
    doc.autoTable(config);
  } else if (window.jspdf && typeof window.jspdf.autoTable === 'function') {
    window.jspdf.autoTable(doc, config);
  }
}

function docHeader(doc, title, subtitle, businessName = 'Stock. Go') {
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, 210, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(businessName || 'Stock. Go', 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Inventory & Financial Management', 14, 19);
  doc.setFontSize(11);
  doc.text(title, 196, 12, { align: 'right' });
  if (subtitle) doc.setFontSize(8);
  doc.text(subtitle || '', 196, 19, { align: 'right' });
  doc.setTextColor(0, 0, 0);
}

function docHeaderLandscape(doc, title, subtitle, businessName = 'Stock. Go') {
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(businessName || 'Stock. Go', 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Inventory & Financial Management', 14, 19);
  doc.setFontSize(11);
  doc.text(title, 283, 12, { align: 'right' });
  if (subtitle) doc.setFontSize(8);
  doc.text(subtitle || '', 283, 19, { align: 'right' });
  doc.setTextColor(0, 0, 0);
}

function docFooter(doc) {
  const pages = doc.internal.getNumberOfPages();
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Generated ${formatDateTime(new Date().toISOString())}  |  Page ${i} of ${pages}`, pageW / 2, pageH - 6, { align: 'center' });
  }
}

function tableStyles() {
  return {
    headStyles: { fillColor: BRAND, textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    alternateRowStyles: { fillColor: [244, 247, 250] },
    margin: { top: 34 },
  };
}

export function exportStockSheetPDF(products, _categories, currency = '$') {
  const doc = createDoc();
  docHeader(doc, 'Stock Sheet', 'All products, current quantities');

  runAutoTable(doc, {
    ...tableStyles(),
    startY: 34,
    head: [['Product', 'Category', 'Unit', 'Qty', 'Low Limit', `Cost (${currency})`, `Price (${currency})`, `Value (${currency})`, 'Status']],
    body: products.map((p) => {
      const status = p.quantity === 0 ? 'Out of stock' : p.quantity <= p.lowStockLimit ? 'Low' : 'OK';
      return [
        p.name, p.category, p.unit, p.quantity, p.lowStockLimit,
        Number(p.purchasePrice).toFixed(2), Number(p.sellingPrice).toFixed(2),
        (p.quantity * p.purchasePrice).toFixed(2), status,
      ];
    }),
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 8) {
        const v = data.cell.raw;
        if (v === 'Out of stock' || v === 'Low') {
          data.cell.styles.textColor = [183, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        }
      }
    },
    foot: [[
      'Totals', '', '',
      products.reduce((s, p) => s + p.quantity, 0),
      '', '', '',
      products.reduce((s, p) => s + p.quantity * p.purchasePrice, 0).toFixed(2), '',
    ]],
    showFoot: 'lastPage',
    footStyles: { fillColor: [230, 236, 242], textColor: 30, fontStyle: 'bold', fontSize: 8 },
  });
  docFooter(doc);
  doc.save('stockgo-stock-sheet.pdf');
}

export function exportTransactionsPDF(transactions, title = 'Transactions', currency = '$') {
  const doc = createDoc({ orientation: 'landscape' });
  docHeaderLandscape(doc, title, `${transactions.length} records`);

  runAutoTable(doc, {
    ...tableStyles(),
    startY: 34,
    head: [['Date', 'Type', 'Product', 'Qty', 'Unit', `Rate (${currency})`, `Value (${currency})`, 'Status', 'Party', 'Reference', 'Note']],
    body: transactions.map((t) => [
      formatDateTime(t.date),
      t.type === 'in' ? 'Stock In' : 'Stock Out',
      t.productName,
      t.quantity,
      t.unit,
      Number(t.rate || 0).toFixed(2),
      (t.quantity * (t.rate || 0)).toFixed(2),
      t.paymentStatus || 'PAID',
      t.counterparty || '',
      t.reference || '',
      t.note || '',
    ]),
    columnStyles: { 0: { cellWidth: 34 } },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 1) {
        data.cell.styles.textColor = data.cell.raw === 'Stock In' ? [27, 94, 32] : [183, 28, 28];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });
  docFooter(doc);
  doc.save(`stockgo-${title.toLowerCase().replace(/\s+/g, '-')}.pdf`);
}

export function exportCategoryReportPDF(breakdown, products, currency = '$') {
  const doc = createDoc();
  docHeader(doc, 'Category Report', 'Inventory value by category');

  runAutoTable(doc, {
    ...tableStyles(),
    startY: 34,
    head: [['Category', 'Products', 'Units in stock', `Stock value (${currency})`, `Retail value (${currency})`]],
    body: breakdown.map((c) => {
      const prods = products.filter((p) => p.category === c.category);
      return [
        c.category,
        c.items,
        c.units,
        c.value.toFixed(2),
        prods.reduce((s, p) => s + p.quantity * p.sellingPrice, 0).toFixed(2),
      ];
    }),
    foot: [[
      'Total',
      breakdown.reduce((s, c) => s + c.items, 0),
      breakdown.reduce((s, c) => s + c.units, 0),
      breakdown.reduce((s, c) => s + c.value, 0).toFixed(2),
      products.reduce((s, p) => s + p.quantity * p.sellingPrice, 0).toFixed(2),
    ]],
    footStyles: { fillColor: [230, 236, 242], textColor: 30, fontStyle: 'bold' },
  });
  docFooter(doc);
  doc.save('stockgo-category-report.pdf');
}

export function exportItemReportPDF(product, transactions, currency = '$') {
  const doc = createDoc();
  docHeader(doc, `Item Report: ${product.name}`, `Category: ${product.category} | Current stock: ${product.quantity} ${product.unit}(s)`);

  runAutoTable(doc, {
    ...tableStyles(),
    startY: 34,
    head: [['Date', 'Type', 'Qty', `Rate (${currency})`, `Value (${currency})`, 'Reference', 'Note']],
    body: transactions.map((t) => [
      formatDateTime(t.date),
      t.type === 'in' ? 'Stock In' : 'Stock Out',
      t.quantity,
      Number(t.rate || 0).toFixed(2),
      (t.quantity * (t.rate || 0)).toFixed(2),
      t.reference || '',
      t.note || '',
    ]),
  });
  docFooter(doc);
  doc.save(`stockgo-item-${product.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}.pdf`);
}

export function exportFinancialReportPDF(analytics, currency = '$', businessName = 'Stock. Go', title = 'Financial & Profit Report') {
  if (!analytics) return;
  const doc = createDoc();
  const s = analytics.summary;
  const fromStr = analytics.range?.from ? new Date(analytics.range.from).toLocaleDateString() : '';
  const toStr = analytics.range?.to ? new Date(analytics.range.to).toLocaleDateString() : '';
  docHeader(doc, title, `${String(analytics.range?.period || 'monthly').toUpperCase()} · ${fromStr} – ${toStr}`, businessName);

  runAutoTable(doc, {
    ...tableStyles(),
    startY: 34,
    head: [['Financial Metric', `Amount (${currency})`, 'Notes']],
    body: [
      ['Total Sales Revenue', s.totalSalesRevenue.toFixed(2), `${s.salesCount} sales · ${s.unitsSold} units sold`],
      ['Cost of Goods Sold (COGS)', s.cogs.toFixed(2), 'Purchase cost of sold inventory'],
      ['Gross Profit (Revenue - COGS)', s.grossProfit.toFixed(2), `${s.grossMarginPct.toFixed(1)}% gross margin`],
      ['Operating Expenses', s.operatingExpenses.toFixed(2), `${s.expensesCount} expense entries`],
      ['Net Profit (Actual Profit)', s.netProfit.toFixed(2), `${s.netMarginPct.toFixed(1)}% net margin`],
      ['Purchase Expenses (Stock Bought)', s.purchaseExpenses.toFixed(2), `${s.purchasesCount} purchases · ${s.unitsPurchased} units`],
      ['Current Stock Purchase Value', s.stockPurchaseValue.toFixed(2), `Retail value ${currency}${s.stockRetailValue.toFixed(2)}`],
      ['Outstanding Receivables (Due from Customers)', s.outstandingReceivables.toFixed(2), 'Unpaid / partial sales'],
      ['Outstanding Payables (Due to Suppliers/Bills)', s.outstandingPayables.toFixed(2), 'Unpaid purchases & expenses'],
    ],
  });

  if (analytics.dateWiseSeries?.length) {
    runAutoTable(doc, {
      ...tableStyles(),
      startY: doc.lastAutoTable.finalY + 10,
      head: [['Period', `Revenue (${currency})`, `COGS (${currency})`, `Gross Profit`, `Expenses`, `Net Profit`, `Purchases`]],
      body: analytics.dateWiseSeries.map((r) => [
        r.label,
        r.salesRevenue.toFixed(2),
        r.cogs.toFixed(2),
        r.grossProfit.toFixed(2),
        r.operatingExpenses.toFixed(2),
        r.netProfit.toFixed(2),
        r.purchaseExpenses.toFixed(2),
      ]),
    });
  }

  docFooter(doc);
  doc.save(`stockgo-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`);
}

export function exportSalesOrPurchasePDF(records, type = 'sales', currency = '$', businessName = 'Stock. Go') {
  const doc = createDoc({ orientation: 'landscape' });
  const isSales = type === 'sales';
  docHeaderLandscape(doc, isSales ? 'Sales & Profit Report' : 'Purchase Report', `${records.length} records`, businessName);

  const head = isSales
    ? [['Date', 'Product', 'Qty', `Rate (${currency})`, `Revenue (${currency})`, `COGS (${currency})`, `Gross Profit`, 'Paid', 'Due', 'Status', 'Customer', 'Ref']]
    : [['Date', 'Product', 'Qty', `Rate (${currency})`, `Total (${currency})`, 'Paid', 'Due', 'Status', 'Supplier', 'Ref']];

  const body = records.map((r) => (
    isSales
      ? [
          formatDateTime(r.date), r.productName, `${r.quantity} ${r.unit}`,
          Number(r.rate).toFixed(2), Number(r.totalAmount).toFixed(2),
          Number(r.cogs).toFixed(2), Number(r.profit).toFixed(2),
          Number(r.paidAmount).toFixed(2), Number(r.dueAmount).toFixed(2),
          r.paymentStatus, r.counterparty || '-', r.reference || '-',
        ]
      : [
          formatDateTime(r.date), r.productName, `${r.quantity} ${r.unit}`,
          Number(r.rate).toFixed(2), Number(r.totalAmount).toFixed(2),
          Number(r.paidAmount).toFixed(2), Number(r.dueAmount).toFixed(2),
          r.paymentStatus, r.counterparty || '-', r.reference || '-',
        ]
  ));

  runAutoTable(doc, {
    ...tableStyles(),
    startY: 34,
    head,
    body,
  });

  docFooter(doc);
  doc.save(`stockgo-${type}-report.pdf`);
}
