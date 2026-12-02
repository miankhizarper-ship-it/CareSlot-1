import { indexDefinitions, ensureAppointmentSchema, seedSpecialties } from './schema.js';
import { MongoClient } from 'mongodb';
let cached;

export async function getDatabase(env) {
  if (!env.MONGODB_URI || !env.MONGODB_DB_NAME) throw new Error('Database configuration missing');
  if (!cached || cached.uri !== env.MONGODB_URI) {
    const client = new MongoClient(env.MONGODB_URI, {
      maxPoolSize: 5, minPoolSize: 0, maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
    });
    const entry = { uri: env.MONGODB_URI, client, databases: new Map() };
    entry.connection = client.connect().catch(async (error) => {
      if (cached === entry) cached = undefined;
      await client.close().catch(() => {});
      throw error;
    });
    cached = entry;
  }
  const entry = cached;
  await entry.connection;
  if (!entry.databases.has(env.MONGODB_DB_NAME)) entry.databases.set(env.MONGODB_DB_NAME, entry.client.db(env.MONGODB_DB_NAME));
  return entry.databases.get(env.MONGODB_DB_NAME);
}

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
