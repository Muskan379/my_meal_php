const state = {
  products: [],
  categories: [],
  transactions: [],
  expenses: [],
  settings: { businessName: 'Stock. Go', currency: '$', lowStockGlobal: 10, ownerName: '' },
  analytics: null,
  loaded: false,
  loading: false,
};

const listeners = new Set();

export function subscribeStore(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getStoreState() {
  return state;
}

export function updateStore(patch) {
  Object.assign(state, patch);
  listeners.forEach((fn) => fn(state));
}

export function resetStore() {
  Object.assign(state, {
    products: [],
    categories: [],
    transactions: [],
    expenses: [],
    settings: { businessName: 'Stock. Go', currency: '$', lowStockGlobal: 10, ownerName: '' },
    analytics: null,
    loaded: false,
    loading: false,
  });
  listeners.forEach((fn) => fn(state));
}
