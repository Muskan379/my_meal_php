import { useEffect, useState } from 'react';
import { Lock, Mail, User, Building2, ShieldCheck, ArrowRight, KeyRound, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../lib/authContext.jsx';
import { useToast } from '../components/UI.jsx';

export default function AuthPage() {
  const { login, requestLoginOtp, verifyLoginOtp, signup, verifyEmail, resendVerification, forgotPassword, resetPassword } = useAuth();
  const toast = useToast();

  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'verify' | 'forgot' | 'reset'
  const [loginMethod, setLoginMethod] = useState('password'); // 'password' | 'otp'
  const [loginOtpSent, setLoginOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [devPreview, setDevPreview] = useState(null);

  const [form, setForm] = useState({
    name: '',
    businessName: '',
    email: '',
    password: '',
    currency: '$',
    token: '',
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const vTok = params.get('verifyOtp') || params.get('verifyToken');
    const vEmail = params.get('verifyEmail');
    const rTok = params.get('resetOtp') || params.get('resetToken');
    const rEmail = params.get('resetEmail');
    if (vTok) {
      setMode('verify');
      setForm((f) => ({ ...f, token: vTok, ...(vEmail ? { email: vEmail } : {}) }));
    } else if (rTok) {
      setMode('reset');
      setForm((f) => ({ ...f, token: rTok, ...(rEmail ? { email: rEmail } : {}) }));
    }
  }, []);

  const setField = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError('');
  };

  async function handleLogin(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await login({ email: form.email, password: form.password });
      toast('Welcome back to Stock. Go!');
    } catch (err) {
      setError(err.message);
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setInfo('Your account needs email verification before signing in.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSendLoginOtp(e) {
    e.preventDefault();
    if (!form.email) { setError('Enter your email address first.'); return; }
    setBusy(true);
    setError('');
    setInfo('');
    setDevPreview(null);
    try {
      const res = await requestLoginOtp(form.email);
      setInfo(res.message);
      setLoginOtpSent(true);
      if (res.devLoginOtp) {
        setDevPreview({ label: '6-Digit Login OTP (Local Dev Preview)', token: res.devLoginOtp });
        setForm((f) => ({ ...f, token: res.devLoginOtp }));
      }
      toast('Login OTP prepared', 'info');
    } catch (err) {
      setError(err.message);
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setMode('verify');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyLoginOtp(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await verifyLoginOtp(form.email, form.token);
      toast('Signed in with Email OTP!');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSignup(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    setDevPreview(null);
    try {
      const res = await signup({
        name: form.name,
        businessName: form.businessName,
        email: form.email,
        password: form.password,
        currency: form.currency,
      });
      toast('Account created! Please verify your email.');
      setInfo(res.message);
      if (res.devVerificationToken) {
        setDevPreview({ label: '6-Digit Verification OTP (Local Dev Preview)', token: res.devVerificationToken });
        setForm((f) => ({ ...f, token: res.devVerificationToken }));
      }
      setMode('verify');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await verifyEmail(form.token, form.email);
      window.history.replaceState({}, '', window.location.pathname);
      toast('Email verified! Signed in.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    if (!form.email) { setError('Enter your email address first.'); return; }
    setBusy(true);
    setError('');
    try {
      const res = await resendVerification(form.email);
      setInfo(res.message);
      if (res.devVerificationToken) {
        setDevPreview({ label: 'New 6-Digit OTP (Local Dev Preview)', token: res.devVerificationToken });
        setForm((f) => ({ ...f, token: res.devVerificationToken }));
      }
      toast('Verification OTP prepared', 'info');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleForgot(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    setDevPreview(null);
    try {
      const res = await forgotPassword(form.email);
      setInfo(res.message);
      if (res.devResetToken) {
        setDevPreview({ label: '6-Digit Reset OTP (Local Dev Preview)', token: res.devResetToken });
        setForm((f) => ({ ...f, token: res.devResetToken }));
      }
      setMode('reset');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleReset(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await resetPassword(form.token, form.password, form.email);
      window.history.replaceState({}, '', window.location.pathname);
      toast(res.message);
      setInfo(res.message);
      setDevPreview(null);
      setForm((f) => ({ ...f, password: '', token: '' }));
      setMode('login');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-hero">
        <div className="auth-brand">
          <div className="brand-mark">SG</div>
          <div>
            <span className="brand-name">Stock. Go</span>
            <span className="brand-sub">Inventory &amp; Profit Intelligence</span>
          </div>
        </div>
        <h1>Run your stock, sales &amp; real profit in one secure place.</h1>
        <p className="auth-lead">
          Each business owner gets an isolated PostgreSQL workspace with role-based access, real-time COGS &amp; net profit analytics, and PDF/CSV reporting.
        </p>
        <ul className="auth-highlights">
          <li><ShieldCheck size={17} /> Strict multi-tenant isolation &amp; bcrypt session security</li>
          <li><CheckCircle2 size={17} /> Live gross profit, COGS, expenses &amp; outstanding dues</li>
          <li><CheckCircle2 size={17} /> One-click PDF/CSV reports and full database backups</li>
        </ul>
      </div>

      <div className="auth-panel">
        <div className="card auth-card">
          <div className="auth-tabs">
            <button type="button" className={`auth-tab ${mode === 'login' ? 'active' : ''}`} onClick={() => { setMode('login'); setError(''); }}>Sign In</button>
            <button type="button" className={`auth-tab ${mode === 'signup' ? 'active' : ''}`} onClick={() => { setMode('signup'); setError(''); }}>Create Account</button>
            <button type="button" className={`auth-tab ${mode === 'verify' ? 'active' : ''}`} onClick={() => { setMode('verify'); setError(''); }}>Verify Email</button>
          </div>

          {error && <div className="auth-alert auth-alert-error">{error}</div>}
          {info && <div className="auth-alert auth-alert-info">{info}</div>}
          {devPreview && (
            <div className="auth-alert auth-alert-dev">
              <strong>{devPreview.label}</strong>
              <code>{devPreview.token}</code>
            </div>
          )}

          {mode === 'login' && (
            <div className="auth-form">
              <div className="period-pills" style={{ justifyContent: 'center' }}>
                <button
                  type="button"
                  className={`period-pill ${loginMethod === 'password' ? 'active' : ''}`}
                  onClick={() => { setLoginMethod('password'); setError(''); setInfo(''); setDevPreview(null); }}
                >
                  With Password
                </button>
                <button
                  type="button"
                  className={`period-pill ${loginMethod === 'otp' ? 'active' : ''}`}
                  onClick={() => { setLoginMethod('otp'); setLoginOtpSent(false); setError(''); setInfo(''); setDevPreview(null); }}
                >
                  Email OTP (No Password)
                </button>
              </div>

              {loginMethod === 'password' ? (
                <form onSubmit={handleLogin} className="auth-form">
                  <div className="field">
                    <label>Email address</label>
                    <div className="input-icon-wrap">
                      <Mail size={16} />
                      <input type="email" required value={form.email} onChange={(e) => setField('email', e.target.value)} placeholder="owner@yourbusiness.com" />
                    </div>
                  </div>
                  <div className="field">
                    <label>Password</label>
                    <div className="input-icon-wrap">
                      <Lock size={16} />
                      <input type="password" required value={form.password} onChange={(e) => setField('password', e.target.value)} placeholder="Enter your password" />
                    </div>
                  </div>
                  <div className="auth-row">
                    <button type="button" className="link-btn" onClick={() => { setMode('forgot'); setError(''); }}>Forgot password?</button>
                    <button type="button" className="link-btn" onClick={() => { setMode('verify'); setError(''); }}>Need email verification?</button>
                  </div>
                  <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                    {busy ? 'Signing in...' : 'Sign In'} <ArrowRight size={16} />
                  </button>
                </form>
              ) : (
                <form onSubmit={loginOtpSent ? handleVerifyLoginOtp : handleSendLoginOtp} className="auth-form">
                  <div className="field">
                    <label>Email address *</label>
                    <div className="input-icon-wrap">
                      <Mail size={16} />
                      <input type="email" required value={form.email} onChange={(e) => setField('email', e.target.value)} placeholder="owner@yourbusiness.com" />
                    </div>
                  </div>
                  {loginOtpSent && (
                    <div className="field">
                      <label>6-Digit Login OTP *</label>
                      <div className="input-icon-wrap">
                        <KeyRound size={16} />
                        <input required maxLength={6} value={form.token} onChange={(e) => setField('token', e.target.value)} placeholder="Enter 6-digit OTP from email" />
                      </div>
                    </div>
                  )}
                  <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                    {busy
                      ? (loginOtpSent ? 'Verifying OTP...' : 'Sending OTP...')
                      : (loginOtpSent ? 'Verify OTP & Sign In' : 'Send 6-Digit Login OTP')}
                    <ArrowRight size={16} />
                  </button>
                  {loginOtpSent && (
                    <button type="button" className="btn btn-outline btn-block" onClick={handleSendLoginOtp} disabled={busy}>
                      Resend Login OTP
                    </button>
                  )}
                </form>
              )}
            </div>
          )}

          {mode === 'signup' && (
            <form onSubmit={handleSignup} className="auth-form">
              <div className="form-grid">
                <div className="field">
                  <label>Owner full name *</label>
                  <div className="input-icon-wrap">
                    <User size={16} />
                    <input required value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="Muskan Ansari" />
                  </div>
                </div>
                <div className="field">
                  <label>Currency</label>
                  <select value={form.currency} onChange={(e) => setField('currency', e.target.value)}>
                    {['$', '€', '£', '₹', '¥', 'R'].map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div className="field">
                <label>Business name *</label>
                <div className="input-icon-wrap">
                  <Building2 size={16} />
                  <input required value={form.businessName} onChange={(e) => setField('businessName', e.target.value)} placeholder="Ansari Traders" />
                </div>
              </div>
              <div className="field">
                <label>Email address *</label>
                <div className="input-icon-wrap">
                  <Mail size={16} />
                  <input type="email" required value={form.email} onChange={(e) => setField('email', e.target.value)} placeholder="owner@ansaritraders.com" />
                </div>
              </div>
              <div className="field">
                <label>Password * (min 8 chars, letters + numbers)</label>
                <div className="input-icon-wrap">
                  <Lock size={16} />
                  <input type="password" required value={form.password} onChange={(e) => setField('password', e.target.value)} placeholder="Create a strong password" />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Creating workspace...' : 'Create Business Account'} <ArrowRight size={16} />
              </button>
            </form>
          )}

          {mode === 'verify' && (
            <form onSubmit={handleVerify} className="auth-form">
              <div className="field">
                <label>Email address (for resend)</label>
                <div className="input-icon-wrap">
                  <Mail size={16} />
                  <input type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} placeholder="owner@yourbusiness.com" />
                </div>
              </div>
              <div className="field">
                <label>6-Digit Verification OTP *</label>
                <div className="input-icon-wrap">
                  <KeyRound size={16} />
                  <input required value={form.token} onChange={(e) => setField('token', e.target.value)} placeholder="Enter 6-digit OTP from email" />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Verifying...' : 'Verify & Activate Account'}
              </button>
              <button type="button" className="btn btn-outline btn-block" onClick={handleResend} disabled={busy}>
                Resend Verification OTP
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="auth-form">
              <p className="cell-muted">Enter your registered email to receive a 6-digit password reset OTP.</p>
              <div className="field">
                <label>Email address *</label>
                <div className="input-icon-wrap">
                  <Mail size={16} />
                  <input type="email" required value={form.email} onChange={(e) => setField('email', e.target.value)} placeholder="owner@yourbusiness.com" />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Preparing reset...' : 'Send Reset Instructions'}
              </button>
              <button type="button" className="btn btn-ghost btn-block" onClick={() => setMode('login')}>
                Back to Sign In
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleReset} className="auth-form">
              <div className="field">
                <label>6-Digit Reset OTP *</label>
                <div className="input-icon-wrap">
                  <KeyRound size={16} />
                  <input required value={form.token} onChange={(e) => setField('token', e.target.value)} placeholder="Enter 6-digit OTP" />
                </div>
              </div>
              <div className="field">
                <label>New password * (min 8 chars, letters + numbers)</label>
                <div className="input-icon-wrap">
                  <Lock size={16} />
                  <input type="password" required value={form.password} onChange={(e) => setField('password', e.target.value)} placeholder="Enter new password" />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? 'Updating password...' : 'Reset Password'}
              </button>
              <button type="button" className="btn btn-ghost btn-block" onClick={() => setMode('login')}>
                Back to Sign In
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
