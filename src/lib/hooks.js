import { useEffect, useState } from 'react';
import { getStoreState, subscribeStore } from './store.js';

export function useStoreSnapshot() {
  const [snap, setSnap] = useState(() => ({ ...getStoreState() }));

  useEffect(() => {
    setSnap({ ...getStoreState() });
    return subscribeStore((next) => setSnap({ ...next }));
  }, []);

  return snap;
}

export function useCollection(key) {
  const snap = useStoreSnapshot();
  return snap[key] || [];
}

export function useSettings() {
  const snap = useStoreSnapshot();
  return snap.settings || { businessName: 'Stock. Go', currency: '$', lowStockGlobal: 10, ownerName: '' };
}

export function useCategories() {
  const snap = useStoreSnapshot();
  return snap.categories || [];
}

export function useAnalyticsState() {
  const snap = useStoreSnapshot();
  return snap.analytics;
}
