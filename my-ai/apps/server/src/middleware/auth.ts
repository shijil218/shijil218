import type { NextFunction, Request, Response } from 'express';
import type { Authenticator, StoreFactory, UserStore } from '../store/types.js';
import type { AuthUser } from '../types.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
    store?: UserStore;
    token?: string;
  }
}

export function requireAuth(authenticate: Authenticator, storeFor: StoreFactory) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization ?? '';
    const match = /^Bearer (.+)$/.exec(header);
    if (!match) return res.status(401).json({ error: 'Missing bearer token' });
    try {
      const user = await authenticate(match[1]!);
      if (!user) return res.status(401).json({ error: 'Invalid or expired token' });
      req.user = user;
      req.token = match[1]!;
      req.store = storeFor(match[1]!, user.id);
      next();
    } catch (err) {
      next(err);
    }
  };
}
