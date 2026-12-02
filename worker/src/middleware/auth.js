import { getUsers } from '../db/mongo.js';
import { verifyClerkSession, resolveClerkUser, fetchClerkUser } from '../lib/clerk.js';

export function createRequireAuth({ usersFor = getUsers, verify = verifyClerkSession, fetchUser = fetchClerkUser } = {}) {
  return async function authenticate(c, next) {
    const match = (c.req.header('Authorization') || '').match(/^Bearer ([^\s]+)$/i);
    if (!match) return c.json({ success: false, error: 'Authentication required' }, 401);
    const claims = await verify(match[1], c.env);
    const users = await usersFor(c.env);
    const user = await resolveClerkUser(users, claims, c.env, fetchUser);
    if (!user || user.isActive === false || !['patient', 'doctor', 'admin'].includes(user.role)) {
      return c.json({ success: false, error: 'Account unavailable' }, 403);
    }
    c.set('user', user);
    await next();
  };
}
export const requireAuth = createRequireAuth();
export const requireRole = (...roles) => async (c, next) => {
  if (!roles.includes(c.get('user')?.role)) return c.json({ success: false, error: 'Access denied' }, 403);
  await next();
};
