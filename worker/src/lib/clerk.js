import { createClerkClient, verifyToken } from '@clerk/backend';
import { HTTPException } from 'hono/http-exception';
import { allowedOrigins } from './config.js';

export function clerkOptions(env) {
  const issuer = env.CLERK_ISSUER_URL;
  if (!issuer || !issuer.startsWith('https://') || new URL(issuer).origin !== issuer || !env.CLERK_SECRET_KEY || !env.CLERK_PUBLISHABLE_KEY || !allowedOrigins(env).length) {
    throw new Error('Clerk configuration missing or invalid');
  }
  return {
    secretKey: env.CLERK_SECRET_KEY, publishableKey: env.CLERK_PUBLISHABLE_KEY,
    ...(env.CLERK_JWT_KEY ? { jwtKey: env.CLERK_JWT_KEY.replace(/\\n/g, '\n') } : {}),
    issuer, authorizedParties: allowedOrigins(env), clockSkewInMs: 5000,
  };
}
export async function verifyClerkSession(token, env) {
  const options = clerkOptions(env);
  let data;
  try { data = await verifyToken(token, options); }
  catch (error) {
    // Clerk's public SDK throws on invalid tokens; never turn outages into login success.
    if (/jwk.*(failed|remote)|jwks.*(failed|remote)/i.test(error.reason || '')) throw new Error('Clerk verification service unavailable');
    throw new HTTPException(401, { message: 'Invalid or expired Clerk session' });
  }
  if (!data || !/^user_[A-Za-z0-9]+$/.test(data.sub || '') || !/^sess_[A-Za-z0-9]+$/.test(data.sid || '') ||
      !Number.isFinite(data.exp) || !Number.isFinite(data.iat) || data.iss !== options.issuer ||
      !options.authorizedParties.includes(data.azp) || data.sts === 'pending') {
    throw new HTTPException(401, { message: 'Invalid Clerk session' });
  }
  return data;
}
export async function fetchClerkUser(id, env) {
  const user = await createClerkClient(clerkOptions(env)).users.getUser(id);
  if (user.id !== id || user.banned || user.locked) throw new HTTPException(403, { message: 'Account unavailable' });
  return user;
}

// Never trust token role/email or client-controlled unsafeMetadata for linking.
export async function resolveClerkUser(users, claims, env, fetchUser = fetchClerkUser) {
  const linked = await users.findOne({ clerkUserId: claims.sub });
  if (linked) return linked; // Re-read role/isActive on every request.
  const identity = await fetchUser(claims.sub, env);
  const primary = identity.emailAddresses?.find(email => email.id === identity.primaryEmailAddressId && email.verification?.status === 'verified');
  const email = primary?.emailAddress?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HTTPException(403, { message: 'Verify your primary email in Clerk before continuing' });
  const collation = { locale: 'en', strength: 2 };
  const existing = await users.findOne({ email }, { collation });
  if (existing?.clerkUserId && existing.clerkUserId !== claims.sub) throw new HTTPException(409, { message: 'Email is linked to a different account. Contact support.' });
  try {
    if (existing) {
      // Conditional claim prevents two different Clerk identities taking one record.
      const user = await users.findOneAndUpdate({ _id: existing._id, $or: [{ clerkUserId: { $exists: false } }, { clerkUserId: null }] },
        { $set: { clerkUserId: claims.sub, updatedAt: new Date() } }, { returnDocument: 'after' });
      if (user) return user; // Keep _id, role, suspension and all domain references.
    } else {
      const user = {
        clerkUserId: claims.sub, email,
        name: [identity.firstName, identity.lastName].filter(Boolean).join(' ').trim().slice(0, 100) || 'CareSlot user',
        // publicMetadata is writable only through trusted Clerk administration.
        role: identity.publicMetadata?.careSlotRole === 'doctor' ? 'doctor' : 'patient',
        phone: '', city: '', isActive: true, createdAt: new Date(),
      };
      user._id = (await users.insertOne(user)).insertedId;
      return user;
    }
  } catch (error) { if (error.code !== 11000) throw error; }
  const winner = await users.findOne({ clerkUserId: claims.sub });
  if (winner) return winner;
  throw new HTTPException(409, { message: 'Account linking changed concurrently. Please retry or contact support.' });
}
