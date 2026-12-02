import { indexDefinitions, ensureAppointmentSchema, seedSpecialties } from './schema.js';
import { mongoRequestScope } from './request-scope.js';

export const getDatabase = (env) => mongoRequestScope.database(env);

const indexes = new WeakMap();
export function ensureIndexes(db) {
  if (!indexes.has(db)) {
    const promise = (async () => {
      await ensureAppointmentSchema(db);
      for (const [collection, keys, options] of indexDefinitions) {
        await db.collection(collection).createIndex(keys, options);
      }
      await seedSpecialties(db);
    })().catch((error) => { indexes.delete(db); throw error; });
    indexes.set(db, promise);
  }
  return indexes.get(db);
}
export async function getUsers(env) {
  const db = await getDatabase(env);
  await ensureIndexes(db);
  return db.collection('users');
}

export async function getReadyDatabase(env) {
  const db = await getDatabase(env);
  await ensureIndexes(db);
  return db;
}
