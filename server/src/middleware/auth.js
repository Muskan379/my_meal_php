import { prisma } from '../config/prisma.js';
import { sha256, verifySessionJwt } from '../utils/crypto.js';

export const SESSION_COOKIE = 'stockgo_session';

export function extractToken(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  if (req.cookies && req.cookies[SESSION_COOKIE]) {
    return req.cookies[SESSION_COOKIE];
  }
  return null;
}

export async function requireAuth(req, res, next) {
  try {
    const rawToken = extractToken(req);
    if (!rawToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    let decoded;
    try {
      decoded = verifySessionJwt(rawToken);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }

    const tokenHash = sha256(rawToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            business: true,
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      return res.status(401).json({ error: 'Session expired or logged out' });
    }

    if (!session.user || session.user.id !== decoded.userId) {
      return res.status(401).json({ error: 'Invalid session identity' });
    }

    req.sessionId = session.id;
    req.rawToken = rawToken;
    req.user = {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      role: session.user.role,
      emailVerified: session.user.emailVerified,
      businessId: session.user.businessId,
    };
    req.business = session.user.business;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireVerified(req, res, next) {
  if (!req.user?.emailVerified) {
    return res.status(403).json({
      error: 'Please verify your email address before accessing business data.',
      code: 'EMAIL_NOT_VERIFIED',
    });
  }
  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'You do not have permission to perform this action.',
        code: 'FORBIDDEN_ROLE',
      });
    }
    next();
  };
}
