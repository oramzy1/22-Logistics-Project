import { NextFunction, Request, Response } from 'express';
import { verifyAuthToken } from '../lib/jwt';
import { getAdminAccess, type Permission } from '../lib/adminAccess';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    role: string;
  };
}

export const authenticate = (req: AuthRequest, res: Response, next: NextFunction) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ message: 'Authentication required' });
  }

  try {
    req.user = verifyAuthToken(token);
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
};

export const authorize = (roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    next();
  };
};

export const requireAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.user || req.user.role !== 'ADMIN') {
    return res.status(403).json({ message: 'Admin access required' });
  }
  next();
};

// ── Admin roles (lib/adminAccess.ts) ──
// Also re-checks the account on each request, so a deactivated admin loses
// access straight away instead of when the token expires.
const adminGate = (allowed: (perms: Permission[]) => boolean) =>
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || req.user.role !== 'ADMIN') return res.status(403).json({ message: 'Admin access required' });
    try {
      const access = await getAdminAccess(req.user.id);
      if (!access) return res.status(401).json({ message: 'This admin account is no longer active' });
      if (!allowed(access.permissions))
        return res.status(403).json({ code: 'NO_PERMISSION', message: "Your admin role doesn't include this. Ask an admin who manages the team." });
      next();
    } catch (e) {
      console.error('adminGate error:', e instanceof Error ? e.message : e);
      res.status(500).json({ message: 'Server error' });
    }
  };

/** Any active admin. */
export const requireActiveAdmin = adminGate(() => true);

/** An active admin holding at least one of these permissions. */
export const requirePermission = (...any: Permission[]) => adminGate((perms) => any.some((p) => perms.includes(p)));

/** For routes customers also use: only checks admins. */
export const requirePermissionIfAdmin = (...any: Permission[]) => {
  const gate = requirePermission(...any);
  return (req: AuthRequest, res: Response, next: NextFunction) =>
    req.user?.role === 'ADMIN' ? gate(req, res, next) : next();
};
