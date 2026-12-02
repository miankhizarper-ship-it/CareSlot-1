import { ObjectId } from 'mongodb';
import { getUsers } from '../db/mongo.js';
import { verifyToken, assertAuthConfig } from '../lib/auth.js';
export function createRequireAuth({ usersFor = getUsers } = {}) {
return async function authenticate(c, next) {
  const authorization = c.req.header('Authorization') || '';
  const match = authorization.match(/^Bearer ([^\s]+)$/i);
  if (!match) return c.json({ success: false, error: 'Authentication required' }, 401);
  assertAuthConfig(c.env);
  let claims;
  try { claims = await verifyToken(match[1], c.env); }
  catch { return c.json({ success: false, error: 'Invalid or expired token' }, 401); }
  if (typeof claims.sub !== 'string' || !/^[a-f\d]{24}$/i.test(claims.sub)) return c.json({ success: false, error: 'Invalid token subject' }, 401);
  const users = await usersFor(c.env);
  const user = await users.findOne({ _id: new ObjectId(claims.sub) });
  if (!user || user.isActive === false || !['patient', 'doctor', 'admin'].includes(user.role)) return c.json({ success: false, error: 'Account unavailable' }, 401);
  c.set('user', user);
  await next();
};
}
export const requireAuth = createRequireAuth();
export const requireRole = (...roles) => async (c, next) => {
  if (!roles.includes(c.get('user')?.role)) return c.json({ success: false, error: 'Access denied' }, 403);
  await next();
};
