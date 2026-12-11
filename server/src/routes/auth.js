import express from 'express';
import { prisma } from '../config/prisma.js';
import { env } from '../config/env.js';
import {
  hashPassword,
  verifyPassword,
  generateOtpCode,
  sha256,
  signSessionJwt,
} from '../utils/crypto.js';
import { sendAuthEmail } from '../utils/mailer.js';
import { logAudit } from '../utils/audit.js';
import {
  signupSchema,
  loginSchema,
  requestLoginOtpSchema,
  verifyLoginOtpSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
} from '../utils/validators.js';
import { requireAuth, SESSION_COOKIE } from '../middleware/auth.js';

const router = express.Router();

const DEFAULT_CATEGORIES = [
  'Groceries', 'Beverages', 'Dairy', 'Snacks', 'Household',
  'Personal Care', 'Stationery', 'Bakery', 'Frozen Foods', 'Spices',
];

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: env.sessionTtlHours * 3600 * 1000,
    path: '/',
  };
}

function sanitizeUser(user, business) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    emailVerified: user.emailVerified,
    businessId: user.businessId,
    business: business
      ? {
          id: business.id,
          name: business.name,
          ownerName: business.ownerName,
          currency: business.currency,
          lowStockGlobal: business.lowStockGlobal,
        }
      : undefined,
  };
}

async function createSessionForUser(user, req, res) {
  const token = signSessionJwt({ userId: user.id, businessId: user.businessId, role: user.role });
  const tokenHash = sha256(token);
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 3600 * 1000);

  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash,
      userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
      ipAddress: String(req.ip || '').slice(0, 64),
      expiresAt,
    },
  });

  res.cookie(SESSION_COOKIE, token, cookieOptions());
  return token;
}

// POST /api/auth/signup
router.post('/signup', async (req, res, next) => {
  try {
    const input = signupSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await hashPassword(input.password);
    const otpCode = generateOtpCode();
    const verificationTokenHash = sha256(otpCode);
    const verificationExpires = new Date(Date.now() + 15 * 60 * 1000);

    const created = await prisma.$transaction(async (tx) => {
      const business = await tx.business.create({
        data: {
          name: input.businessName,
          ownerName: input.name,
          currency: input.currency || '$',
          lowStockGlobal: 10,
        },
      });

      await tx.category.createMany({
        data: DEFAULT_CATEGORIES.map((name) => ({ businessId: business.id, name })),
      });

      const user = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash,
          role: 'OWNER',
          emailVerified: false,
          verificationTokenHash,
          verificationExpires,
          businessId: business.id,
        },
      });

      return { user, business };
    });

    await logAudit({
      businessId: created.business.id,
      userId: created.user.id,
      action: 'SIGNUP',
      entity: 'User',
      entityId: created.user.id,
      details: `Owner ${created.user.email} registered business "${created.business.name}"`,
    });

    const verifyLink = `${env.appUrl}/?verifyEmail=${encodeURIComponent(created.user.email)}&verifyOtp=${otpCode}`;
    const mailResult = await sendAuthEmail({
      to: created.user.email,
      subject: 'Your Stock. Go Verification OTP',
      text: `Welcome to Stock. Go! Your 6-digit verification OTP is: ${otpCode} (valid for 15 minutes). Or open: ${verifyLink}`,
      html: `<p>Welcome to <strong>Stock. Go</strong>!</p><p>Your 6-digit verification OTP is:</p><h2 style="letter-spacing:4px;color:#0d4f84">${otpCode}</h2><p>This code expires in 15 minutes. Or click <a href="${verifyLink}">Verify Email</a>.</p>`,
      devToken: otpCode,
      devLink: verifyLink,
    });

    res.status(201).json({
      message: mailResult.delivered
        ? 'Account created. A 6-digit OTP has been sent to your email.'
        : 'Account created. SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
      user: sanitizeUser(created.user, created.business),
      emailDelivery: mailResult.delivered ? 'sent' : 'dev_preview',
      ...(mailResult.devToken ? { devVerificationToken: mailResult.devToken, devVerificationLink: mailResult.devLink } : {}),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-email
router.post('/verify-email', async (req, res, next) => {
  try {
    const { email, otp, token } = verifyEmailSchema.parse(req.body);
    const code = otp || token;
    const tokenHash = sha256(code);

    const user = await prisma.user.findFirst({
      where: {
        ...(email ? { email } : {}),
        emailVerified: false,
        verificationTokenHash: tokenHash,
        verificationExpires: { gt: new Date() },
      },
      include: { business: true },
    });

    if (!user) {
      return res.status(400).json({ error: 'Verification OTP is invalid or has expired.' });
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerifiedAt: new Date(),
        verificationTokenHash: null,
        verificationExpires: null,
      },
      include: { business: true },
    });

    const sessionToken = await createSessionForUser(updated, req, res);

    await logAudit({
      businessId: updated.businessId,
      userId: updated.id,
      action: 'VERIFY_EMAIL',
      entity: 'User',
      entityId: updated.id,
      details: 'Email verified',
    });

    res.json({
      message: 'Email verified successfully. Welcome to Stock. Go!',
      token: sessionToken,
      user: sanitizeUser(updated, updated.business),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/resend-verification
router.post('/resend-verification', async (req, res, next) => {
  try {
    const { email } = resendVerificationSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || user.emailVerified) {
      return res.json({
        message: 'If an unverified account exists for this email, a 6-digit OTP has been sent. (Check for email typos if you do not receive it.)',
      });
    }

    const otpCode = generateOtpCode();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        verificationTokenHash: sha256(otpCode),
        verificationExpires: new Date(Date.now() + 15 * 60 * 1000),
      },
    });

    const verifyLink = `${env.appUrl}/?verifyEmail=${encodeURIComponent(user.email)}&verifyOtp=${otpCode}`;
    const mailResult = await sendAuthEmail({
      to: user.email,
      subject: 'Your Stock. Go Verification OTP',
      text: `Your 6-digit verification OTP is: ${otpCode} (valid for 15 minutes). Or open: ${verifyLink}`,
      html: `<p>Your 6-digit verification OTP is:</p><h2 style="letter-spacing:4px;color:#0d4f84">${otpCode}</h2><p>Or click <a href="${verifyLink}">Verify Email</a>.</p>`,
      devToken: otpCode,
      devLink: verifyLink,
    });

    res.json({
      message: mailResult.delivered
        ? 'A new 6-digit OTP has been sent to your email.'
        : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
      emailDelivery: mailResult.delivered ? 'sent' : 'dev_preview',
      ...(mailResult.devToken ? { devVerificationToken: mailResult.devToken, devVerificationLink: mailResult.devLink } : {}),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email },
      include: { business: true },
    });

    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (!user.emailVerified) {
      return res.status(403).json({
        error: 'Please verify your email address before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      });
    }

    const token = await createSessionForUser(user, req, res);

    await logAudit({
      businessId: user.businessId,
      userId: user.id,
      action: 'LOGIN',
      entity: 'Session',
      details: `${user.email} signed in`,
    });

    res.json({
      message: 'Signed in successfully.',
      token,
      user: sanitizeUser(user, user.business),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login-otp/request
router.post('/login-otp/request', async (req, res, next) => {
  try {
    const { email } = requestLoginOtpSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.json({
        message: 'If a verified account exists for this email, a 6-digit login OTP has been sent.',
      });
    }

    if (!user.emailVerified) {
      return res.status(403).json({
        error: 'Please verify your email address first before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      });
    }

    const otpCode = generateOtpCode();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        loginOtpHash: sha256(otpCode),
        loginOtpExpires: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
        loginOtpAttempts: 0,
      },
    });

    const mailResult = await sendAuthEmail({
      to: user.email,
      subject: 'Your Stock. Go Login OTP',
      text: `Your 6-digit login OTP is: ${otpCode} (valid for 10 minutes). Do not share this code with anyone.`,
      html: `<p>Use this 6-digit OTP to sign in to <strong>Stock. Go</strong> without your password:</p><h2 style="letter-spacing:4px;color:#0d4f84">${otpCode}</h2><p>This code expires in 10 minutes.</p>`,
      devToken: otpCode,
    });

    await logAudit({
      businessId: user.businessId,
      userId: user.id,
      action: 'LOGIN_OTP_REQUEST',
      entity: 'User',
      entityId: user.id,
      details: 'Passwordless login OTP requested',
    });

    res.json({
      message: mailResult.delivered
        ? 'A 6-digit login OTP has been sent to your email.'
        : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit login OTP shown below.',
      emailDelivery: mailResult.delivered ? 'sent' : 'dev_preview',
      ...(mailResult.devToken ? { devLoginOtp: mailResult.devToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login-otp/verify
router.post('/login-otp/verify', async (req, res, next) => {
  try {
    const { email, otp } = verifyLoginOtpSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email },
      include: { business: true },
    });

    if (!user || !user.loginOtpHash || !user.loginOtpExpires || user.loginOtpExpires <= new Date()) {
      return res.status(400).json({ error: 'Login OTP is invalid or has expired. Request a new code.' });
    }

    if (!user.emailVerified) {
      return res.status(403).json({
        error: 'Please verify your email address first.',
        code: 'EMAIL_NOT_VERIFIED',
        email: user.email,
      });
    }

    if (sha256(otp) !== user.loginOtpHash) {
      const attempts = (user.loginOtpAttempts || 0) + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: attempts >= 5
          ? { loginOtpHash: null, loginOtpExpires: null, loginOtpAttempts: 0 }
          : { loginOtpAttempts: attempts },
      });
      return res.status(401).json({
        error: attempts >= 5
          ? 'Too many incorrect OTP attempts. Please request a new login OTP.'
          : 'Incorrect 6-digit OTP. Please try again.',
      });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { loginOtpHash: null, loginOtpExpires: null, loginOtpAttempts: 0 },
    });

    const token = await createSessionForUser(user, req, res);

    await logAudit({
      businessId: user.businessId,
      userId: user.id,
      action: 'LOGIN_OTP',
      entity: 'Session',
      details: `${user.email} signed in with Email OTP`,
    });

    res.json({
      message: 'Signed in with Email OTP.',
      token,
      user: sanitizeUser(user, user.business),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await prisma.session.update({
      where: { id: req.sessionId },
      data: { revokedAt: new Date() },
    });
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ message: 'Logged out successfully.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout-all
router.post('/logout-all', requireAuth, async (req, res, next) => {
  try {
    await prisma.session.updateMany({
      where: { userId: req.user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ message: 'All active sessions have been signed out.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return res.json({
        message: 'If an account exists with this email, a password reset link has been sent.',
      });
    }

    const otpCode = generateOtpCode();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetTokenHash: sha256(otpCode),
        resetExpires: new Date(Date.now() + 15 * 60 * 1000), // 15 minutes
      },
    });

    const resetLink = `${env.appUrl}/?resetEmail=${encodeURIComponent(user.email)}&resetOtp=${otpCode}`;
    const mailResult = await sendAuthEmail({
      to: user.email,
      subject: 'Your Stock. Go Password Reset OTP',
      text: `Your 6-digit password reset OTP is: ${otpCode} (valid 15 minutes) or open ${resetLink}`,
      html: `<p>Your 6-digit password reset OTP is:</p><h2 style="letter-spacing:4px;color:#0d4f84">${otpCode}</h2><p>Or click <a href="${resetLink}">Reset Password</a>.</p>`,
      devToken: otpCode,
      devLink: resetLink,
    });

    await logAudit({
      businessId: user.businessId,
      userId: user.id,
      action: 'FORGOT_PASSWORD',
      entity: 'User',
      entityId: user.id,
      details: 'Password reset requested',
    });

    res.json({
      message: mailResult.delivered
        ? 'A 6-digit password reset OTP has been sent to your email.'
        : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
      emailDelivery: mailResult.delivered ? 'sent' : 'dev_preview',
      ...(mailResult.devToken ? { devResetToken: mailResult.devToken, devResetLink: mailResult.devLink } : {}),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res, next) => {
  try {
    const { email, otp, token, password } = resetPasswordSchema.parse(req.body);
    const code = otp || token;
    const tokenHash = sha256(code);

    const user = await prisma.user.findFirst({
      where: {
        ...(email ? { email } : {}),
        resetTokenHash: tokenHash,
        resetExpires: { gt: new Date() },
      },
    });

    if (!user) {
      return res.status(400).json({ error: 'Password reset OTP is invalid or has expired.' });
    }

    const passwordHash = await hashPassword(password);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          resetTokenHash: null,
          resetExpires: null,
        },
      }),
      // Revoke all existing sessions on password reset
      prisma.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await logAudit({
      businessId: user.businessId,
      userId: user.id,
      action: 'RESET_PASSWORD',
      entity: 'User',
      entityId: user.id,
      details: 'Password reset completed and sessions revoked',
    });

    res.json({ message: 'Password updated successfully. Please sign in with your new password.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const sessions = await prisma.session.findMany({
      where: { userId: req.user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      user: sanitizeUser(req.user, req.business),
      activeSessionsCount: sessions.length,
      sessions,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/change-password
router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const passwordHash = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    await logAudit({
      businessId: user.businessId,
      userId: user.id,
      action: 'CHANGE_PASSWORD',
      entity: 'User',
      entityId: user.id,
      details: 'Password changed from settings',
    });

    res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;
