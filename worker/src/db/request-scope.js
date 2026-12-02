import { AsyncLocalStorage } from 'node:async_hooks';
import { MongoClient } from 'mongodb';

// Workers socket I/O belongs to its creating request. Never retain a live pool
// or in-flight connection promise in isolate-global state across fetches.
export function createMongoRequestScope(Client = MongoClient) {
  const storage = new AsyncLocalStorage();
  async function run(operation) {
    const state = { connections: new Map() };
    return storage.run(state, async () => {
      try { return await operation(); }
      finally {
        await Promise.all([...state.connections.values()].map(async entry => {
          try { await entry.client.close(); }
          catch { console.error('MongoDB request cleanup failed'); }
        }));
        state.connections.clear();
      }
    });
  }
  async function database(env) {
    if (!env.MONGODB_URI || !env.MONGODB_DB_NAME) throw new Error('Database configuration missing');
    const state = storage.getStore();
    if (!state) throw new Error('MongoDB access requires an active request scope');
    let entry = state.connections.get(env.MONGODB_URI);
    if (!entry) {
      const client = new Client(env.MONGODB_URI, {
        maxPoolSize: 5, minPoolSize: 0, serverMonitoringMode: 'poll',
        serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
      });
      entry = { client, databases: new Map() };
      state.connections.set(env.MONGODB_URI, entry);
      entry.connection = client.connect();
    }
    await entry.connection;
    if (!entry.databases.has(env.MONGODB_DB_NAME)) entry.databases.set(env.MONGODB_DB_NAME, entry.client.db(env.MONGODB_DB_NAME));
    return entry.databases.get(env.MONGODB_DB_NAME);
  }
  return { run, database };
}
export const mongoRequestScope = createMongoRequestScope();
