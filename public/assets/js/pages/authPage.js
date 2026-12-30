import { icon, brandLogo } from '../icons.js';
import { escapeHtml, toast } from '../ui.js';
import {
  signup,
  verifyEmail,
  resendVerification,
  login,
  requestLoginOtp,
  verifyLoginOtp,
  forgotPassword,
  resetPassword,
} from '../auth.js';

export function mountAuthPage(container, onAuthenticated) {
  const params = new URLSearchParams(window.location.search);
  const initialVerifyOtp = params.get('verifyOtp') || params.get('verifyToken') || '';
  const initialResetOtp = params.get('resetOtp') || params.get('resetToken') || '';
  const initialVerifyEmail = params.get('verifyEmail') || '';
  const initialResetEmail = params.get('resetEmail') || '';

  let authenticatedDone = false;

  const state = {
    mode: initialResetOtp ? 'reset' : initialVerifyOtp ? 'verify' : 'login',
    loginMethod: 'password', // 'password' | 'otp'
    otpSentForLogin: false,
    showPassword: false,
    busy: false,
    notice: '',
    error: '',
    devPreview: null,
    form: {
      name: '',
      businessName: '',
      email: initialResetEmail || initialVerifyEmail || '',
      password: '',
      newPassword: '',
      otp: initialVerifyOtp || initialResetOtp || '',
    },
  };

  function setMode(nextMode) {
    state.mode = nextMode;
    state.error = '';
    state.notice = '';
    state.devPreview = null;
    state.showPassword = false;
    if (nextMode === 'login') {
      state.otpSentForLogin = false;
    }
    if (nextMode === 'signup' || nextMode === 'forgot') {
      state.form.otp = '';
    }
    render();
  }

  function showDevBanner() {
    if (!state.devPreview) return '';
    const { devToken, devLink, label } = state.devPreview;
    return `
      <div class="profit-distinction" style="margin-bottom: 14px">
        <strong>${escapeHtml(label || 'Development Mode OTP')}:</strong>
        ${devToken ? `<div style="margin-top:4px;font-family:monospace;font-size:15px;font-weight:700;letter-spacing:2px">${escapeHtml(devToken)}</div>` : ''}
        ${devLink ? `<div class="muted" style="margin-top:4px;word-break:break-all;font-size:11.5px">${escapeHtml(devLink)}</div>` : ''}
      </div>
    `;
  }

  function modeHeader() {
    switch (state.mode) {
      case 'signup':
        return {
          pill: 'New Business Workspace',
          title: 'Create your StockGo account',
          sub: 'Get your isolated MongoDB inventory & profit dashboard in seconds.',
        };
      case 'verify':
        return {
          pill: 'Email Confirmation',
          title: 'Verify your email address',
          sub: 'Enter the 6-digit verification code sent to your inbox.',
        };
      case 'forgot':
        return {
          pill: 'Account Recovery',
          title: 'Forgot your password?',
          sub: 'We will email a 6-digit OTP so you can safely set a new password.',
        };
      case 'reset':
        return {
          pill: 'Password Reset',
          title: 'Set a new password',
          sub: 'Confirm the 6-digit reset OTP from your email and choose a new password.',
        };
      default:
        return {
          pill: state.loginMethod === 'otp' ? 'Passwordless Login' : 'Secure Sign In',
          title: 'Welcome back',
          sub: state.loginMethod === 'otp'
            ? 'Sign in quickly using a one-time 6-digit email code.'
            : 'Sign in to manage your inventory, sales, and live profits.',
        };
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    state.error = '';
    state.notice = '';
    state.busy = true;
    render();

    try {
      const email = state.form.email.trim();

      if (state.mode === 'login') {
        if (!email) throw new Error('Please enter your email address.');
        if (state.loginMethod === 'password') {
          if (!state.form.password) throw new Error('Please enter your password.');
          await login({ email, password: state.form.password });
          authenticatedDone = true;
          toast('Signed in to StockGo');
          await onAuthenticated();
          return;
        } else {
          if (!state.otpSentForLogin) {
            const res = await requestLoginOtp(email);
            state.otpSentForLogin = true;
            const devCode = res.devLoginOtp || res.devToken || '';
            state.form.otp = devCode;
            state.notice = res.message || 'If your account exists, a 6-digit login OTP has been sent to your email.';
            state.devPreview = devCode ? { devToken: devCode, label: 'Dev Login OTP' } : null;
          } else {
            const otp = state.form.otp.trim();
            if (!/^\d{6}$/.test(otp)) throw new Error('Please enter the 6-digit OTP from your email.');
            await verifyLoginOtp(email, otp);
            authenticatedDone = true;
            toast('Signed in with Email OTP');
            await onAuthenticated();
            return;
          }
        }
      } else if (state.mode === 'signup') {
        if (state.form.name.trim().length < 2) throw new Error('Full name must be at least 2 characters.');
        if (state.form.businessName.trim().length < 2) throw new Error('Business name must be at least 2 characters.');
        if (!email) throw new Error('Please enter a valid email address.');
        if (state.form.password.length < 8) throw new Error('Password must be at least 8 characters.');

        const res = await signup({
          name: state.form.name.trim(),
          businessName: state.form.businessName.trim(),
          email,
          password: state.form.password,
        });
        state.mode = 'verify';
        const devCode = res.devVerificationToken || res.devToken || '';
        const devLink = res.devVerificationLink || res.devLink || '';
        state.form.otp = devCode;
        state.notice = res.message || 'Account created! Enter the 6-digit verification OTP sent to your email.';
        state.devPreview = (devCode || devLink)
          ? { devToken: devCode, devLink, label: 'Dev Email Verification OTP' }
          : null;
        toast('Account created! Check your email for the 6-digit OTP.', 'info');
      } else if (state.mode === 'verify') {
        const otp = state.form.otp.trim();
        if (!otp) throw new Error('Please enter your 6-digit verification OTP.');
        const res = await verifyEmail(otp, email);
        toast('Email verified! Signed in to StockGo.');
        if (res.user?.emailVerified) {
          authenticatedDone = true;
          await onAuthenticated();
          return;
        }
        state.mode = 'login';
        state.loginMethod = 'password';
        state.form.otp = '';
        state.devPreview = null;
        state.notice = res.message || 'Email verified successfully. You can now sign in.';
      } else if (state.mode === 'forgot') {
        if (!email) throw new Error('Please enter your account email address.');
        const res = await forgotPassword(email);
        state.mode = 'reset';
        const devCode = res.devResetToken || res.devToken || '';
        const devLink = res.devResetLink || res.devLink || '';
        state.form.otp = devCode;
        state.notice = res.message || 'If that email exists, a 6-digit reset OTP has been sent.';
        state.devPreview = (devCode || devLink)
          ? { devToken: devCode, devLink, label: 'Dev Password Reset OTP' }
          : null;
      } else if (state.mode === 'reset') {
        const otp = state.form.otp.trim();
        if (!otp) throw new Error('Please enter the 6-digit reset OTP.');
        if (state.form.newPassword.length < 8) throw new Error('New password must be at least 8 characters.');
        const res = await resetPassword(otp, state.form.newPassword, email);
        state.mode = 'login';
        state.loginMethod = 'password';
        state.form.otp = '';
        state.form.newPassword = '';
        state.devPreview = null;
        state.notice = res.message || 'Password updated. Please sign in with your new password.';
        toast('Password reset successfully!');
      }
    } catch (err) {
      state.error = err.message || 'Request failed';
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        state.mode = 'verify';
        state.form.otp = '';
        state.notice = 'Please verify your email with the 6-digit OTP before signing in.';
      }
    } finally {
      state.busy = false;
      if (!authenticatedDone) render();
    }
  }

  async function handleResendVerification() {
    const email = state.form.email.trim();
    if (!email) {
      state.error = 'Enter your email address above first so we can resend your OTP.';
      render();
      return;
    }
    state.error = '';
    state.busy = true;
    render();
    try {
      const res = await resendVerification(email);
      const devCode = res.devVerificationToken || res.devToken || '';
      const devLink = res.devVerificationLink || res.devLink || '';
      state.notice = res.message || 'A new 6-digit verification OTP has been sent.';
      state.form.otp = devCode || state.form.otp;
      state.devPreview = (devCode || devLink)
        ? { devToken: devCode, devLink, label: 'Dev Email Verification OTP' }
        : null;
      toast('Verification OTP sent');
    } catch (err) {
      state.error = err.message || 'Could not resend OTP';
    } finally {
      state.busy = false;
      render();
    }
  }

  async function handleResendLoginOtp() {
    const email = state.form.email.trim();
    if (!email) {
      state.error = 'Enter your email address first.';
      render();
      return;
    }
    state.error = '';
    state.busy = true;
    render();
    try {
      const res = await requestLoginOtp(email);
      const devCode = res.devLoginOtp || res.devToken || '';
      state.otpSentForLogin = true;
      state.form.otp = devCode;
      state.notice = res.message || 'A new 6-digit login OTP has been sent.';
      state.devPreview = devCode ? { devToken: devCode, label: 'Dev Login OTP' } : null;
      toast('Login OTP resent');
    } catch (err) {
      state.error = err.message || 'Could not send login OTP';
    } finally {
      state.busy = false;
      render();
    }
  }

  function passwordField(name, label, placeholder, value, autocomplete, hint = '') {
    const type = state.showPassword ? 'text' : 'password';
    return `
      <label class="field">
        <span>${label}</span>
        <div class="input-icon-wrap">
          ${icon('lock', 16)}
          <input type="${type}" name="${name}" placeholder="${escapeHtml(placeholder)}" required ${name !== 'password' || state.mode === 'signup' ? 'minlength="8"' : ''} value="${escapeHtml(value)}" autocomplete="${autocomplete}" />
          <button type="button" class="pw-toggle" data-toggle-pw aria-label="${state.showPassword ? 'Hide password' : 'Show password'}" title="${state.showPassword ? 'Hide password' : 'Show password'}">
            ${icon(state.showPassword ? 'eye-off' : 'eye', 16)}
          </button>
        </div>
        ${hint ? `<span class="field-hint">${escapeHtml(hint)}</span>` : ''}
      </label>
    `;
  }

  function renderFormFields() {
    if (state.mode === 'login') {
      return `
        <div class="type-toggle">
          <button type="button" class="toggle-btn ${state.loginMethod === 'password' ? 'active-in' : ''}" data-login-method="password" style="flex:1">
            ${icon('lock', 15)} Password
          </button>
          <button type="button" class="toggle-btn ${state.loginMethod === 'otp' ? 'active-in' : ''}" data-login-method="otp" style="flex:1">
            ${icon('key-round', 15)} Email OTP
          </button>
        </div>

        <label class="field">
          <span>Email address *</span>
          <div class="input-icon-wrap">
            ${icon('mail', 16)}
            <input type="email" name="email" placeholder="owner@business.com" required value="${escapeHtml(state.form.email)}" autocomplete="email" />
          </div>
        </label>

        ${state.loginMethod === 'password' ? `
          ${passwordField('password', 'Password *', 'Enter your password', state.form.password, 'current-password')}
          <div class="auth-row">
            <button type="button" class="link-btn" data-nav-mode="forgot">Forgot password?</button>
            <button type="button" class="link-btn" data-nav-mode="verify">Have a verification OTP?</button>
          </div>
          <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>
            ${state.busy ? 'Signing in...' : 'Sign In to StockGo'} ${icon('arrow-right', 16)}
          </button>
        ` : `
          ${state.otpSentForLogin ? `
            <label class="field">
              <span>6-Digit Login OTP *</span>
              <div class="input-icon-wrap">
                ${icon('key-round', 16)}
                <input type="text" name="otp" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit OTP" required value="${escapeHtml(state.form.otp)}" />
              </div>
              <span class="field-hint">Check your inbox (and Spam/Updates folder) for the 6-digit code.</span>
            </label>
            <div class="auth-row">
              <button type="button" class="link-btn" id="resend-login-otp" ${state.busy ? 'disabled' : ''}>Resend Login OTP</button>
              <button type="button" class="link-btn" id="change-login-email">Use another email</button>
            </div>
            <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? 'Verifying OTP...' : 'Verify OTP & Sign In'} ${icon('arrow-right', 16)}
            </button>
          ` : `
            <div class="profit-distinction" style="margin-bottom:0">
              We will email you a one-time 6-digit code so you can sign in cleanly without typing your password.
            </div>
            <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? 'Sending OTP...' : 'Send 6-Digit Login OTP'} ${icon('arrow-right', 16)}
            </button>
          `}
        `}
      `;
    }

    if (state.mode === 'signup') {
      return `
        <div class="form-grid">
          <label class="field">
            <span>Your Full Name *</span>
            <div class="input-icon-wrap">
              ${icon('user', 16)}
              <input type="text" name="name" placeholder="e.g. Muskan Ansari" required value="${escapeHtml(state.form.name)}" />
            </div>
          </label>
          <label class="field">
            <span>Business Name *</span>
            <div class="input-icon-wrap">
              ${icon('building', 16)}
              <input type="text" name="businessName" placeholder="e.g. Ansari Traders" required value="${escapeHtml(state.form.businessName)}" />
            </div>
          </label>
        </div>
        <label class="field">
          <span>Business Email *</span>
          <div class="input-icon-wrap">
            ${icon('mail', 16)}
            <input type="email" name="email" placeholder="owner@business.com" required value="${escapeHtml(state.form.email)}" autocomplete="email" />
          </div>
        </label>
        ${passwordField('password', 'Password *', 'Create a strong password', state.form.password, 'new-password', 'Must be at least 8 characters. We will email a 6-digit OTP to verify your account.')}
        <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Creating Account...' : 'Create Business Account'} ${icon('arrow-right', 16)}
        </button>
      `;
    }

    if (state.mode === 'verify') {
      return `
        <label class="field">
          <span>Account Email *</span>
          <div class="input-icon-wrap">
            ${icon('mail', 16)}
            <input type="email" name="email" placeholder="owner@business.com" required value="${escapeHtml(state.form.email)}" />
          </div>
        </label>
        <label class="field">
          <span>6-Digit Verification OTP *</span>
          <div class="input-icon-wrap">
            ${icon('key-round', 16)}
            <input type="text" name="otp" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit OTP" required value="${escapeHtml(state.form.otp)}" />
          </div>
        </label>
        <div class="auth-row">
          <button type="button" class="link-btn" id="resend-verify-btn" ${state.busy ? 'disabled' : ''}>Resend Verification OTP</button>
          <button type="button" class="link-btn" data-nav-mode="login">Back to Sign In</button>
        </div>
        <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Verifying...' : 'Verify & Activate Account'} ${icon('check-circle', 16)}
        </button>
      `;
    }

    if (state.mode === 'forgot') {
      return `
        <label class="field">
          <span>Registered Email Address *</span>
          <div class="input-icon-wrap">
            ${icon('mail', 16)}
            <input type="email" name="email" placeholder="owner@business.com" required value="${escapeHtml(state.form.email)}" />
          </div>
        </label>
        <div class="auth-row">
          <button type="button" class="link-btn" data-nav-mode="reset">Already have a reset OTP?</button>
          <button type="button" class="link-btn" data-nav-mode="login">Back to Sign In</button>
        </div>
        <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>
          ${state.busy ? 'Sending...' : 'Send Reset OTP'} ${icon('arrow-right', 16)}
        </button>
      `;
    }

    // reset mode
    return `
      <label class="field">
        <span>Account Email *</span>
        <div class="input-icon-wrap">
          ${icon('mail', 16)}
          <input type="email" name="email" placeholder="owner@business.com" required value="${escapeHtml(state.form.email)}" />
        </div>
      </label>
      <label class="field">
        <span>6-Digit Reset OTP *</span>
        <div class="input-icon-wrap">
          ${icon('key-round', 16)}
          <input type="text" name="otp" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit OTP" required value="${escapeHtml(state.form.otp)}" />
        </div>
      </label>
      ${passwordField('newPassword', 'New Password *', 'Minimum 8 characters', state.form.newPassword, 'new-password')}
      <div class="auth-row">
        <button type="button" class="link-btn" data-nav-mode="forgot">Request new OTP</button>
        <button type="button" class="link-btn" data-nav-mode="login">Back to Sign In</button>
      </div>
      <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>
        ${state.busy ? 'Updating...' : 'Reset Password'} ${icon('check-circle', 16)}
      </button>
    `;
  }

  function render() {
    if (authenticatedDone) return;
    const hdr = modeHeader();

    container.innerHTML = `
      <div class="auth-shell">
        <div class="auth-single">
          <div class="auth-top-brand">
            ${brandLogo(48)}
            <div class="auth-top-copy">
              <div class="brand-name">StockGo</div>
              <p class="auth-tagline">Simple, reliable inventory, sales &amp; profit tracking for your business.</p>
            </div>
          </div>

          <div class="card auth-card">
            <div class="auth-tabs">
              <button type="button" class="auth-tab ${state.mode === 'login' ? 'active' : ''}" data-nav-mode="login">Sign In</button>
              <button type="button" class="auth-tab ${state.mode === 'signup' ? 'active' : ''}" data-nav-mode="signup">Create Account</button>
              <button type="button" class="auth-tab ${state.mode === 'verify' ? 'active' : ''}" data-nav-mode="verify">Verify Email</button>
            </div>

            <div class="auth-header">
              <span class="auth-pill">${icon('shield-check', 12)} ${escapeHtml(hdr.pill)}</span>
              <h2>${escapeHtml(hdr.title)}</h2>
              <p>${escapeHtml(hdr.sub)}</p>
            </div>

            ${state.error ? `<div class="alert-banner" style="margin-bottom:14px">${icon('alert-circle', 16)}<span>${escapeHtml(state.error)}</span></div>` : ''}
            ${state.notice ? `<div class="profit-distinction" style="margin-bottom:14px">${escapeHtml(state.notice)}</div>` : ''}
            ${showDevBanner()}

            <form class="auth-form" id="auth-form">
              ${renderFormFields()}
            </form>

            <div class="auth-switch-foot">
              ${state.mode === 'signup'
                ? 'Already have a StockGo account? <button type="button" class="link-btn" data-nav-mode="login">Sign In instead</button>'
                : state.mode === 'login'
                  ? 'New to StockGo? <button type="button" class="link-btn" data-nav-mode="signup">Create your business account</button>'
                  : 'Ready to sign in? <button type="button" class="link-btn" data-nav-mode="login">Back to Sign In</button>'}
            </div>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-nav-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.getAttribute('data-nav-mode')));
    });

    container.querySelectorAll('[data-login-method]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.loginMethod = btn.getAttribute('data-login-method');
        state.otpSentForLogin = false;
        state.error = '';
        state.notice = '';
        state.devPreview = null;
        render();
      });
    });

    container.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.showPassword = !state.showPassword;
        render();
      });
    });

    const formEl = container.querySelector('#auth-form');
    formEl.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        state.form[e.target.name] = e.target.value;
      });
    });
    formEl.addEventListener('submit', handleSubmit);

    const resendVerifyBtn = container.querySelector('#resend-verify-btn');
    if (resendVerifyBtn) resendVerifyBtn.addEventListener('click', handleResendVerification);

    const resendLoginOtpBtn = container.querySelector('#resend-login-otp');
    if (resendLoginOtpBtn) resendLoginOtpBtn.addEventListener('click', handleResendLoginOtp);

    const changeEmailBtn = container.querySelector('#change-login-email');
    if (changeEmailBtn) {
      changeEmailBtn.addEventListener('click', () => {
        state.otpSentForLogin = false;
        state.form.otp = '';
        state.notice = '';
        state.devPreview = null;
        render();
      });
    }
  }

  render();
}
