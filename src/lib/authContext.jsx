import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, clearStoredToken, getStoredToken, setStoredToken } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      try {
        const res = await apiFetch('/api/auth/me');
        setUser(res.user);
      } catch {
        setUser(null);
      } finally {
        setLoading(false);
      }
      return;
    }
    try {
      const res = await apiFetch('/api/auth/me');
      setUser(res.user);
    } catch {
      clearStoredToken();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const signup = useCallback(async (payload) => {
    return apiFetch('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }, []);

  const verifyEmail = useCallback(async (otpOrToken, email) => {
    const res = await apiFetch('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ otp: otpOrToken, ...(email ? { email } : {}) }),
    });
    if (res.token) setStoredToken(res.token);
    setUser(res.user);
    return res;
  }, []);

  const resendVerification = useCallback(async (email) => {
    return apiFetch('/api/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }, []);

  const login = useCallback(async (payload) => {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) setStoredToken(res.token);
    setUser(res.user);
    return res;
  }, []);

  const requestLoginOtp = useCallback(async (email) => {
    return apiFetch('/api/auth/login-otp/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }, []);

  const verifyLoginOtp = useCallback(async (email, otp) => {
    const res = await apiFetch('/api/auth/login-otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    });
    if (res.token) setStoredToken(res.token);
    setUser(res.user);
    return res;
  }, []);

  const forgotPassword = useCallback(async (email) => {
    return apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }, []);

  const resetPassword = useCallback(async (otpOrToken, password, email) => {
    return apiFetch('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ otp: otpOrToken, password, ...(email ? { email } : {}) }),
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore if already expired
    }
    clearStoredToken();
    setUser(null);
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
    } catch {
      // ignore
    }
    clearStoredToken();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        business: user?.business || null,
        loading,
        authenticated: !!user && user.emailVerified,
        refreshSession,
        signup,
        verifyEmail,
        resendVerification,
        login,
        requestLoginOtp,
        verifyLoginOtp,
        forgotPassword,
        resetPassword,
        logout,
        logoutAll,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
