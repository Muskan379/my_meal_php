import { useEffect, useMemo, useState } from 'react';
import Sidebar from './components/Sidebar.jsx';
import { ToastProvider, useToast } from './components/UI.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Analytics from './pages/Analytics.jsx';
import Products from './pages/Products.jsx';
import Categories from './pages/Categories.jsx';
import StockMove from './pages/StockMove.jsx';
import Transactions from './pages/Transactions.jsx';
import Reports from './pages/Reports.jsx';
import DataBackup from './pages/DataBackup.jsx';
import Settings from './pages/Settings.jsx';
import { AuthProvider, useAuth } from './lib/authContext.jsx';
import { useStoreSnapshot } from './lib/hooks.js';
import { computeStats, refreshAllData } from './lib/inventory.js';
import { resetStore } from './lib/store.js';
import './App.css';

function Shell() {
  const { user, authenticated, loading, logout } = useAuth();
  const toast = useToast();
  const [view, viewSet] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const store = useStoreSnapshot();
  const { products, transactions, categories, expenses, settings, analytics } = store;

  useEffect(() => {
    if (authenticated) {
      refreshAllData({ period: 'monthly' });
    } else {
      resetStore();
    }
  }, [authenticated, user?.id]);

  const alertsCount = useMemo(
    () => computeStats(products, transactions).alerts.length,
    [products, transactions],
  );

  function navigate(id) {
    if (id === '__toggle') { setSidebarOpen((o) => !o); return; }
    viewSet(id);
    setSidebarOpen(false);
    window.scrollTo({ top: 0 });
  }

  async function handleLogout() {
    await logout();
    resetStore();
    toast('Signed out');
  }

  if (loading) {
    return (
      <div className="auth-loading">
        <div className="brand-mark">SG</div>
        <p>Loading Stock. Go...</p>
      </div>
    );
  }

  if (!authenticated) {
    return <AuthPage />;
  }

  const currency = settings.currency || '$';
  const businessName = settings.businessName || 'Stock. Go';

  const pages = {
    dashboard: <Dashboard products={products} transactions={transactions} analytics={analytics} currency={currency} onNavigate={navigate} />,
    analytics: <Analytics analytics={analytics} expenses={expenses} currency={currency} businessName={businessName} userRole={user.role} />,
    products: <Products products={products} categories={categories} currency={currency} userRole={user.role} />,
    categories: <Categories products={products} categories={categories} currency={currency} onNavigate={navigate} userRole={user.role} />,
    'stock-in': <StockMove products={products} transactions={transactions} currency={currency} defaultType="in" />,
    'stock-out': <StockMove products={products} transactions={transactions} currency={currency} defaultType="out" />,
    transactions: <Transactions products={products} transactions={transactions} currency={currency} userRole={user.role} />,
    reports: <Reports products={products} transactions={transactions} categories={categories} currency={currency} businessName={businessName} />,
    data: <DataBackup products={products} transactions={transactions} categories={categories} userRole={user.role} />,
    settings: <Settings settings={settings} categories={categories} products={products} />,
  };

  return (
    <div className="app-shell">
      <Sidebar
        view={view}
        onNavigate={navigate}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        alertsCount={alertsCount}
        user={user}
        onLogout={handleLogout}
      />
      <main className="main">
        <header className="topbar">
          <div>
            <span className="topbar-business">{businessName}</span>
            <span className="topbar-view">{view.replace('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</span>
          </div>
          <div className="topbar-right">
            {alertsCount > 0 && <span className="topbar-alert">{alertsCount} stock alert{alertsCount > 1 ? 's' : ''}</span>}
            <span className="chip">{user.role}</span>
            <span className="topbar-avatar" title={`${user.name} (${user.email})`}>{(user.name || settings.ownerName || 'S')[0].toUpperCase()}</span>
          </div>
        </header>
        {pages[view]}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </ToastProvider>
  );
}
