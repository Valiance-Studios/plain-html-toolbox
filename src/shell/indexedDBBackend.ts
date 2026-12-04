import type {StorageBackend} from './toolStore';

const DATABASE_NAME = 'toolbox';
const DATABASE_VERSION = 1;
const RECORDS = 'records';

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
}

function completion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener('complete', () => resolve());
    transaction.addEventListener('error', () => reject(transaction.error));
    transaction.addEventListener('abort', () => reject(transaction.error));
  });
}

/**
 * Tools' data in one IndexedDB database, `toolbox`, with a single object store whose keys are `[scope, key]`
 * arrays. It's asynchronous, so saving never blocks typing, and it holds far more than `localStorage`.
 *
 * The connection opens on first use. A failed open isn't kept, so the next use tries again.
 */
export function createIndexedDBBackend(factory: () => IDBFactory = () => window.indexedDB): StorageBackend {
  let connection: Promise<IDBDatabase> | null = null;

  const connect = (): Promise<IDBDatabase> => {
    if (connection) {
      return connection;
    }

    const request = factory().open(DATABASE_NAME, DATABASE_VERSION);
    request.addEventListener('upgradeneeded', () => {
      request.result.createObjectStore(RECORDS);
    });

    connection = settle(request).then((database) => {
      // Another tab is upgrading the database: step aside, and reconnect on next use.
      database.addEventListener('versionchange', () => {
        database.close();
        connection = null;
      });
      return database;
    });
    connection.catch(() => {
      connection = null;
    });

    return connection;
  };

  const records = async (mode: IDBTransactionMode): Promise<IDBObjectStore> =>
    (await connect()).transaction(RECORDS, mode).objectStore(RECORDS);

  return {
    async get(scope, key) {
      return settle((await records('readonly')).get([scope, key]));
    },
    async set(scope, key, value) {
      const store = await records('readwrite');
      store.put(value, [scope, key]);

      // The transaction completing, not the request succeeding, means the write is stored.
      await completion(store.transaction);
    },
    async delete(scope, key) {
      const store = await records('readwrite');
      store.delete([scope, key]);
      await completion(store.transaction);
    },
  };
}
