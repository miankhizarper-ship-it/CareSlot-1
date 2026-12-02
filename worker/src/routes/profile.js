import { Hono } from 'hono';
import { getUsers } from '../db/mongo.js';
import { requireAuth } from '../middleware/auth.js';
import { safeUser } from '../lib/user.js';
import { parseBody, userProfileSchema } from '../lib/validation.js';

export function createProfileRoutes({ authenticate = requireAuth, usersFor = getUsers } = {}) {
  const routes = new Hono();
  routes.use('*', authenticate);
  routes.get('/', c => c.json({ success: true, data: { user: safeUser(c.get('user')) } }));
  routes.put('/', async c => {
    const parsed = await parseBody(c, userProfileSchema);
    if (parsed.error) return c.json({ success: false, error: parsed.error }, 400);
    const users = await usersFor(c.env);
    // Identity and role always come from authentication, never from the form.
    const user = await users.findOneAndUpdate({ _id: c.get('user')._id, isActive: { $ne: false } }, {
      $set: { ...parsed.data, updatedAt: new Date() },
    }, { returnDocument: 'after' });
    if (!user) return c.json({ success: false, error: 'Account unavailable' }, 401);
    return c.json({ success: true, data: { user: safeUser(user) } });
  });
  return routes;
}
export const profileRoutes = createProfileRoutes();
