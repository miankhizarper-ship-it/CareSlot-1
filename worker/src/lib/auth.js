import { SignJWT, jwtVerify } from 'jose';
const iterations = 100000; // Workers Web Crypto PBKDF2 iteration ceiling.
const encoder = new TextEncoder();
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const unhex = (value) => Uint8Array.from(value.match(/../g), (byte) => parseInt(byte, 16));
async function derive(password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256));
}
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${iterations}$${hex(salt)}$${hex(await derive(password, salt, iterations))}`;
}
export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 4) return false;
  const [algorithm, rounds, salt, expected] = parts;
  if (algorithm !== 'pbkdf2-sha256' || Number(rounds) !== iterations || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(expected)) return false;
  const actual = await derive(password, unhex(salt), Number(rounds));
  const target = unhex(expected);
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ target[i];
  return difference === 0;
}
function secret(env) {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32 || env.JWT_SECRET.startsWith('REPLACE_')) throw new Error('JWT configuration missing');
  return encoder.encode(env.JWT_SECRET);
}
export function assertAuthConfig(env) { secret(env); }
export async function signToken(user, env) {
  return new SignJWT({ role: user.role }).setProtectedHeader({ alg: 'HS256' })
    .setSubject(user._id.toString()).setIssuer('careslot-api').setAudience('careslot')
    .setIssuedAt().setExpirationTime('1h').sign(secret(env));
}
export async function verifyToken(token, env) {
  const { payload } = await jwtVerify(token, secret(env), { algorithms: ['HS256'], issuer: 'careslot-api', audience: 'careslot', requiredClaims: ['sub', 'exp', 'iat'] });
  return payload;
}
export function safeUser(user) {
  return { id: user._id.toString(), name: user.name, email: user.email, role: user.role, phone: user.phone ?? '', city: user.city ?? '', createdAt: user.createdAt };
}

// Unknown email and incorrect password both incur one PBKDF2 derivation.
export async function credentialsValid(user, password) {
  const dummyHash = 'pbkdf2-sha256$100000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';
  const valid = await verifyPassword(password, user?.passwordHash || dummyHash);
  return !!user && valid && user.isActive !== false && ['patient', 'doctor', 'admin'].includes(user.role);
}
