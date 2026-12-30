import { icon, brandLogo } from './icons.js';
import { escapeHtml, toast } from './ui.js';
import { subscribeAuth, getAuthState, refreshSession, logout } from './auth.js';
import { subscribeStore, getStoreState, refreshAllData, resetStore } from './store.js';
import { mountAuthPage } from './pages/authPage.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderAnalytics } from './pages/analytics.js';
import { renderProducts } from './pages/products.js';
import { renderCategories } from './pages/categories.js';
import { renderStockMove } from './pages/stockMove.js';
import { renderTransactions } from './pages/transactions.js';
import { renderReports } from './pages/reports.js';
import { renderDataBackup } from './pages/dataBackup.js';
import { renderSettings } from './pages/settings.js';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
  { id: 'analytics', label: 'Profit Analytics', icon: 'trending-up' },
  { id: 'products', label: 'Products', icon: 'package' },
  { id: 'categories', label: 'Categories', icon: 'layers' },
  { id: 'stock-in', label: 'Stock In', icon: 'arrow-down' },
  { id: 'stock-out', label: 'Stock Out', icon: 'arrow-up' },
  { id: 'transactions', label: 'Transactions', icon: 'history' },
  { id: 'reports', label: 'Reports', icon: 'file-bar-chart' },
  { id: 'data', label: 'Backup & Data', icon: 'database-backup' },
  { id: 'settings', label: 'Settings & Security', icon: 'settings' },
];

const root = document.getElementById('root');
let activeView = 'dashboard';
let mobileNavOpen = false;
let shellMounted = false;
let authMounted = false;
let pageContainer = null;

function setView(nextView) {
  activeView = nextView;
  mobileNavOpen = false;
  renderApp();
}

function getAlertsCount(store) {
  const lowDefault = Number(store.settings.lowStockGlobal ?? 10);
  return store.products.filter((p) => p.quantity <= (p.lowStockLimit ?? lowDefault)).length;
}

function renderShell(auth, store) {
  const alertsCount = getAlertsCount(store);
  const businessName = store.settings.businessName || auth.business?.name || 'StockGo';
  const activeNav = NAV.find((n) => n.id === activeView) || NAV[0];
  const initials = (auth.user?.name || 'SG').trim().slice(0, 2).toUpperCase();

  root.innerHTML = `
    <div class="app-shell">
      <div class="sidebar-backdrop ${mobileNavOpen ? 'visible' : ''}" id="sidebar-backdrop"></div>
      <aside class="sidebar ${mobileNavOpen ? 'open' : ''}" id="app-sidebar">
        <div class="brand">
          <div class="brand-badge logo-only">${brandLogo(38)}</div>
          <div>
            <div class="brand-name">StockGo</div>
            <div class="brand-sub">${escapeHtml(businessName)}</div>
          </div>
          <button type="button" class="sidebar-close" id="sidebar-close" aria-label="Close navigation">${icon('x', 18)}</button>
        </div>

        <nav class="nav">
          ${NAV.map((item) => `
            <button type="button" class="nav-item ${activeView === item.id ? 'active' : ''}" data-nav="${item.id}">
              ${icon(item.icon, 18)}
              <span>${escapeHtml(item.label)}</span>
              ${item.id === 'products' && alertsCount > 0 ? `<span class="nav-badge">${alertsCount}</span>` : ''}
            </button>
          `).join('')}
        </nav>

        <div class="sidebar-footer">
          <span class="pill-role">${escapeHtml(auth.user?.role || 'STAFF')} · MongoDB</span>
          <button type="button" class="nav-item logout-btn" id="sidebar-logout">
            ${icon('log-out', 16)} <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="topbar">
          <div class="topbar-title">
            <strong>${escapeHtml(businessName)}</strong>
            <span class="muted">· ${escapeHtml(activeNav.label)}</span>
          </div>
          <div class="topbar-meta">
            ${alertsCount > 0
              ? `<button type="button" class="pill pill-warn" id="topbar-alerts">${icon('alert-triangle', 14)} ${alertsCount} stock alert${alertsCount > 1 ? 's' : ''}</button>`
              : `<span class="pill pill-ok">${icon('check-circle', 14)} Healthy stock</span>`}
            <span class="pill pill-role">${escapeHtml(auth.user?.role || 'STAFF')}</span>
            <div class="avatar" title="${escapeHtml(auth.user?.email || '')}">${escapeHtml(initials)}</div>
          </div>
        </header>

        <main class="page-host" id="page-host"></main>
      </div>

      <button type="button" class="mobile-menu-btn" id="mobile-menu-btn" aria-label="Open menu">
        ${icon('menu', 22)}
      </button>
    </div>
  `;

  root.querySelector('#sidebar-backdrop').addEventListener('click', () => {
    mobileNavOpen = false;
    renderApp();
  });
  root.querySelector('#sidebar-close').addEventListener('click', () => {
    mobileNavOpen = false;
    renderApp();
  });
  root.querySelector('#mobile-menu-btn').addEventListener('click', () => {
    mobileNavOpen = !mobileNavOpen;
    renderApp();
  });
  root.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => setView(btn.getAttribute('data-nav')));
  });
  const topAlerts = root.querySelector('#topbar-alerts');
  if (topAlerts) topAlerts.addEventListener('click', () => setView('products'));

  root.querySelector('#sidebar-logout').addEventListener('click', async () => {
    await logout();
    resetStore();
    shellMounted = false;
    toast('Signed out');
    renderApp();
  });

  pageContainer = root.querySelector('#page-host');
  shellMounted = true;
}

function renderActivePage(auth, store) {
  if (!pageContainer) return;

  if (!store.loaded && store.loading) {
    pageContainer.innerHTML = '<div class="auth-loading">Loading workspace from MongoDB...</div>';
    return;
  }

  const ctx = {
    state: store,
    auth,
    onNavigate: setView,
    onLoggedOut: () => {
      resetStore();
      shellMounted = false;
      renderApp();
    },
  };

  switch (activeView) {
    case 'dashboard': renderDashboard(pageContainer, ctx); break;
    case 'analytics': renderAnalytics(pageContainer, ctx); break;
    case 'products': renderProducts(pageContainer, ctx); break;
    case 'categories': renderCategories(pageContainer, ctx); break;
    case 'stock-in': renderStockMove(pageContainer, { ...ctx, defaultType: 'in' }); break;
    case 'stock-out': renderStockMove(pageContainer, { ...ctx, defaultType: 'out' }); break;
    case 'transactions': renderTransactions(pageContainer, ctx); break;
    case 'reports': renderReports(pageContainer, ctx); break;
    case 'data': renderDataBackup(pageContainer, ctx); break;
    case 'settings': renderSettings(pageContainer, ctx); break;
    default: renderDashboard(pageContainer, ctx); break;
  }
}

function renderApp() {
  const auth = getAuthState();
  const store = getStoreState();

  if (auth.loading) {
    shellMounted = false;
    authMounted = false;
    root.innerHTML = `<div class="auth-loading">${brandLogo(44)}<span>Checking secure session...</span></div>`;
    return;
  }

  if (!auth.authenticated) {
    shellMounted = false;
    if (!authMounted) {
      authMounted = true;
      mountAuthPage(root, async () => {
        authMounted = false;
        await refreshAllData({ period: 'monthly' });
        renderApp();
      });
    }
    return;
  }

  authMounted = false;
  renderShell(auth, store);
  renderActivePage(auth, store);
}

subscribeAuth(() => renderApp());
subscribeStore(() => {
  const auth = getAuthState();
  if (auth.authenticated) {
    if (!shellMounted) {
      renderApp();
    } else {
      renderShell(auth, getStoreState());
      renderActivePage(auth, getStoreState());
    }
  }
});

(async () => {
  renderApp();
  await refreshSession();
  const auth = getAuthState();
  if (auth.authenticated) {
    const res = await refreshAllData({ period: 'monthly' });
    if (!res.ok) toast(res.error || 'Could not load workspace data', 'error');
  }
})();
