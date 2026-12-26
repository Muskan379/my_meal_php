import { apiFetch, clearStoredToken, getStoredToken, setStoredToken } from './api.js';

const authState = {
  user: null,
  loading: true,
};

const listeners = new Set();

function notify() {
  listeners.forEach((fn) => fn(authState));
}

export function subscribeAuth(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getAuthState() {
  return {
    ...authState,
    business: authState.user?.business || null,
    authenticated: !!authState.user && authState.user.emailVerified,
  };
}

export async function refreshSession() {
  const token = getStoredToken();
  if (!token) {
    try {
      const res = await apiFetch('/api/auth/me');
      authState.user = res.user;
    } catch {
      authState.user = null;
    } finally {
      authState.loading = false;
      notify();
    }
    return;
  }
  try {
    const res = await apiFetch('/api/auth/me');
    authState.user = res.user;
  } catch {
    clearStoredToken();
    authState.user = null;
  } finally {
    authState.loading = false;
    notify();
  }
}

export async function signup(payload) {
  return apiFetch('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function verifyEmail(otpOrToken, email) {
  const res = await apiFetch('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ otp: otpOrToken, ...(email ? { email } : {}) }),
  });
  if (res.token) setStoredToken(res.token);
  authState.user = res.user;
  notify();
  return res;
}

export async function resendVerification(email) {
  return apiFetch('/api/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function login(payload) {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.token) setStoredToken(res.token);
  authState.user = res.user;
  notify();
  return res;
}

export async function requestLoginOtp(email) {
  return apiFetch('/api/auth/login-otp/request', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function verifyLoginOtp(email, otp) {
  const res = await apiFetch('/api/auth/login-otp/verify', {
    method: 'POST',
    body: JSON.stringify({ email, otp }),
  });
  if (res.token) setStoredToken(res.token);
  authState.user = res.user;
  notify();
  return res;
}

export async function forgotPassword(email) {
  return apiFetch('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(otpOrToken, password, email) {
  return apiFetch('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ otp: otpOrToken, password, ...(email ? { email } : {}) }),
  });
}

export async function logout() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  clearStoredToken();
  authState.user = null;
  notify();
}

export async function logoutAll() {
  try {
    await apiFetch('/api/auth/logout-all', { method: 'POST' });
  } catch {
    // ignore
  }
  clearStoredToken();
  authState.user = null;
  notify();
}
