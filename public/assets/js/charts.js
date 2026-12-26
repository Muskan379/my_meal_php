import { formatMoney } from './store.js';
import { escapeHtml } from './ui.js';

export function renderBarChart(data) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.inQty, d.outQty)));
  return `
    <div class="barchart">
      <div class="barchart-plot">
        ${data.map((d) => `
          <div class="barchart-group" title="${escapeHtml(`${d.label}: In ${d.inQty} / Out ${d.outQty}`)}">
            <div class="barchart-bars">
              <div class="barchart-bar bar-in" style="height: ${(d.inQty / max) * 100}%"></div>
              <div class="barchart-bar bar-out" style="height: ${(d.outQty / max) * 100}%"></div>
            </div>
            <span class="barchart-label">${escapeHtml(d.label)}</span>
          </div>
        `).join('')}
      </div>
      <div class="barchart-legend">
        <span><i class="dot dot-in"></i> Stock In</span>
        <span><i class="dot dot-out"></i> Stock Out</span>
      </div>
    </div>
  `;
}

export function renderDonutChart(data) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const colors = ['#0d4f84', '#2e7d32', '#ef6c00', '#00838f', '#6d4c41', '#455a64', '#ad1457', '#558b2f', '#f9a825', '#283593', '#4e342e', '#37474f'];
  let offset = 0;
  const stops = data.map((d, i) => {
    const pct = (d.value / total) * 100;
    const stop = `${colors[i % colors.length]} ${offset}% ${offset + pct}%`;
    offset += pct;
    return stop;
  });
  const background = data.length ? `conic-gradient(${stops.join(', ')})` : 'conic-gradient(#e3e8ef 0% 100%)';

  return `
    <div class="donut-wrap">
      <div class="donut" style="background: ${background}">
        <div class="donut-hole">
          <strong>${data.length}</strong>
          <span>categories</span>
        </div>
      </div>
      <ul class="donut-legend">
        ${data.slice(0, 6).map((d, i) => `
          <li>
            <i class="dot" style="background: ${colors[i % colors.length]}"></i>
            <span class="legend-name">${escapeHtml(d.category)}</span>
            <span class="legend-value">${((d.value / total) * 100).toFixed(1)}%</span>
          </li>
        `).join('')}
      </ul>
    </div>
  `;
}

export function renderMiniSparkline(data) {
  const max = Math.max(1, ...data.map((d) => d.outQty));
  return `
    <div class="sparkline">
      ${data.map((d) => `
        <div class="sparkline-col" style="height: ${Math.max(6, (d.outQty / max) * 100)}%" title="${escapeHtml(`${d.label}: ${d.outQty} out`)}"></div>
      `).join('')}
    </div>
  `;
}

export function renderProfitLossChart(data, currency = '$') {
  const slice = (data || []).slice(-16);
  if (!slice.length) {
    return '<div class="empty-state">No financial records in this period yet.</div>';
  }
  const max = Math.max(
    1,
    ...slice.map((d) => Math.max(d.salesRevenue || 0, (d.cogs || 0) + (d.operatingExpenses || 0), Math.abs(d.netProfit || 0))),
  );

  return `
    <div class="barchart">
      <div class="barchart-plot">
        ${slice.map((d) => {
          const costs = (d.cogs || 0) + (d.operatingExpenses || 0);
          const profitH = (Math.abs(d.netProfit || 0) / max) * 100;
          const profitNeg = (d.netProfit || 0) < 0;
          const tip = `${d.label}\nRevenue: ${formatMoney(d.salesRevenue, currency)}\nCOGS + Expenses: ${formatMoney(costs, currency)}\nNet Profit: ${formatMoney(d.netProfit, currency)}`;
          return `
            <div class="barchart-group" title="${escapeHtml(tip)}">
              <div class="barchart-bars">
                <div class="barchart-bar bar-rev" style="height: ${((d.salesRevenue || 0) / max) * 100}%"></div>
                <div class="barchart-bar bar-cost" style="height: ${(costs / max) * 100}%"></div>
                <div class="barchart-bar ${profitNeg ? 'bar-loss' : 'bar-profit'}" style="height: ${profitH}%"></div>
              </div>
              <span class="barchart-label">${escapeHtml(d.label)}</span>
            </div>
          `;
        }).join('')}
      </div>
      <div class="barchart-legend">
        <span><i class="dot dot-rev"></i> Sales Revenue</span>
        <span><i class="dot dot-cost"></i> COGS &amp; Expenses</span>
        <span><i class="dot dot-profit"></i> Net Profit</span>
      </div>
    </div>
  `;
}

export function renderSalesTrendChart(data, currency = '$') {
  const slice = (data || []).slice(-18);
  if (!slice.length) {
    return '<div class="empty-state">No sales data recorded in this period.</div>';
  }

  const w = 520;
  const h = 160;
  const pad = 16;
  const max = Math.max(1, ...slice.map((d) => d.salesRevenue || 0));
  const stepX = slice.length > 1 ? (w - pad * 2) / (slice.length - 1) : 0;

  const points = slice.map((d, i) => {
    const x = slice.length === 1 ? w / 2 : pad + i * stepX;
    const y = h - pad - ((d.salesRevenue || 0) / max) * (h - pad * 2);
    return { x, y, ...d };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = points.length > 1
    ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${h - pad} L ${points[0].x.toFixed(1)} ${h - pad} Z`
    : '';

  return `
    <div class="trend-wrap">
      <svg viewBox="0 0 ${w} ${h}" class="trend-svg" preserveAspectRatio="none">
        ${areaPath ? `<path d="${areaPath}" fill="rgba(22, 103, 173, 0.12)" />` : ''}
        ${points.length > 1 ? `<path d="${linePath}" fill="none" stroke="#1667ad" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${points.map((p) => `
          <circle cx="${p.x}" cy="${p.y}" r="3.5" fill="#0d4f84">
            <title>${escapeHtml(`${p.label}: ${formatMoney(p.salesRevenue, currency)} (${p.unitsSold} units)`)}</title>
          </circle>
        `).join('')}
      </svg>
      <div class="trend-labels">
        <span>${escapeHtml(slice[0]?.label || '')}</span>
        <span>Peak: ${escapeHtml(formatMoney(max, currency))}</span>
        <span>${escapeHtml(slice[slice.length - 1]?.label || '')}</span>
      </div>
    </div>
  `;
}
