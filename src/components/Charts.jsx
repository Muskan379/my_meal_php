import { formatMoney } from '../lib/inventory.js';

export function BarChart({ data }) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.inQty, d.outQty)));
  return (
    <div className="barchart">
      <div className="barchart-plot">
        {data.map((d, i) => (
          <div className="barchart-group" key={i} title={`${d.label}: In ${d.inQty} / Out ${d.outQty}`}>
            <div className="barchart-bars">
              <div className="barchart-bar bar-in" style={{ height: `${(d.inQty / max) * 100}%` }} />
              <div className="barchart-bar bar-out" style={{ height: `${(d.outQty / max) * 100}%` }} />
            </div>
            <span className="barchart-label">{d.label}</span>
          </div>
        ))}
      </div>
      <div className="barchart-legend">
        <span><i className="dot dot-in" /> Stock In</span>
        <span><i className="dot dot-out" /> Stock Out</span>
      </div>
    </div>
  );
}

export function DonutChart({ data }) {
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

  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background }}>
        <div className="donut-hole">
          <strong>{data.length}</strong>
          <span>categories</span>
        </div>
      </div>
      <ul className="donut-legend">
        {data.slice(0, 6).map((d, i) => (
          <li key={d.category}>
            <i className="dot" style={{ background: colors[i % colors.length] }} />
            <span className="legend-name">{d.category}</span>
            <span className="legend-value">{((d.value / total) * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MiniSparkline({ data }) {
  const max = Math.max(1, ...data.map((d) => d.outQty));
  return (
    <div className="sparkline">
      {data.map((d, i) => (
        <div key={i} className="sparkline-col" style={{ height: `${Math.max(6, (d.outQty / max) * 100)}%` }} title={`${d.label}: ${d.outQty} out`} />
      ))}
    </div>
  );
}

export function ProfitLossChart({ data, currency = '$' }) {
  const slice = data.slice(-16);
  const max = Math.max(
    1,
    ...slice.map((d) => Math.max(d.salesRevenue || 0, (d.cogs || 0) + (d.operatingExpenses || 0), Math.abs(d.netProfit || 0))),
  );

  if (!slice.length) {
    return <div className="empty-state">No financial records in this period yet.</div>;
  }

  return (
    <div className="barchart">
      <div className="barchart-plot">
        {slice.map((d) => {
          const costs = (d.cogs || 0) + (d.operatingExpenses || 0);
          const profitH = (Math.abs(d.netProfit || 0) / max) * 100;
          const profitNeg = (d.netProfit || 0) < 0;
          return (
            <div
              className="barchart-group"
              key={d.key}
              title={`${d.label}\nRevenue: ${formatMoney(d.salesRevenue, currency)}\nCOGS + Expenses: ${formatMoney(costs, currency)}\nNet Profit: ${formatMoney(d.netProfit, currency)}`}
            >
              <div className="barchart-bars">
                <div className="barchart-bar bar-rev" style={{ height: `${((d.salesRevenue || 0) / max) * 100}%` }} />
                <div className="barchart-bar bar-cost" style={{ height: `${(costs / max) * 100}%` }} />
                <div className={`barchart-bar ${profitNeg ? 'bar-loss' : 'bar-profit'}`} style={{ height: `${profitH}%` }} />
              </div>
              <span className="barchart-label">{d.label}</span>
            </div>
          );
        })}
      </div>
      <div className="barchart-legend">
        <span><i className="dot dot-rev" /> Sales Revenue</span>
        <span><i className="dot dot-cost" /> COGS &amp; Expenses</span>
        <span><i className="dot dot-profit" /> Net Profit</span>
      </div>
    </div>
  );
}

export function SalesTrendChart({ data, currency = '$' }) {
  const slice = data.slice(-18);
  if (!slice.length) {
    return <div className="empty-state">No sales data recorded in this period.</div>;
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

  return (
    <div className="trend-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} className="trend-svg" preserveAspectRatio="none">
        {areaPath && <path d={areaPath} fill="rgba(22, 103, 173, 0.12)" />}
        {points.length > 1 && <path d={linePath} fill="none" stroke="#1667ad" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
        {points.map((p) => (
          <circle key={p.key} cx={p.x} cy={p.y} r="3.5" fill="#0d4f84">
            <title>{`${p.label}: ${formatMoney(p.salesRevenue, currency)} (${p.unitsSold} units)`}</title>
          </circle>
        ))}
      </svg>
      <div className="trend-labels">
        <span>{slice[0]?.label}</span>
        <span>Peak: {formatMoney(max, currency)}</span>
        <span>{slice[slice.length - 1]?.label}</span>
      </div>
    </div>
  );
}
