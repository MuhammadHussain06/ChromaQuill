// IndexedDB wrapper. Stores: projects, scenes, songs (audio blobs), images (background blobs), days (writing stats).
// Named after the app's first name; kept so writing saved before the rename still loads.
const NAME = 'colourpencil';
const VERSION = 2;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = e => {
      const db = req.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('projects', { keyPath: 'id' });
        db.createObjectStore('scenes', { keyPath: 'id' }).createIndex('project', 'projectId');
        db.createObjectStore('songs', { keyPath: 'id' }).createIndex('project', 'projectId');
        db.createObjectStore('images', { keyPath: 'id' });
      }
      // Words written per day, keyed by local date (YYYY-MM-DD).
      if (e.oldVersion < 2) db.createObjectStore('days', { keyPath: 'date' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function run(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  }));
}

export const get = (store, id) => run(store, 'readonly', s => s.get(id));
export const all = store => run(store, 'readonly', s => s.getAll());
export const put = (store, val) => run(store, 'readwrite', s => s.put(val));
export const del = (store, id) => run(store, 'readwrite', s => s.delete(id));
export const byProject = (store, projectId) =>
  run(store, 'readonly', s => s.index('project').getAll(projectId));

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
