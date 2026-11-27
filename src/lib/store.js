// Tiny IndexedDB wrapper. Everything (tests, photos, marks) stays in this browser.
const DB_NAME = "redbiro";
const DB_VERSION = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("tests")) db.createObjectStore("tests", { keyPath: "id" });
        if (!db.objectStoreNames.contains("scripts")) {
          const s = db.createObjectStore("scripts", { keyPath: "id" });
          s.createIndex("testId", "testId");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

function reqP(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export const store = {
  async allTests() {
    const list = await tx("tests", "readonly", (s) => reqP(s.getAll()));
    return (list || []).sort((a, b) => b.createdAt - a.createdAt);
  },
  putTest(t) { return tx("tests", "readwrite", (s) => { s.put(t); }); },
  async deleteTest(id) {
    const scripts = await this.scriptsFor(id);
    await tx("scripts", "readwrite", (s) => { for (const x of scripts) s.delete(x.id); });
    return tx("tests", "readwrite", (s) => { s.delete(id); });
  },
  scriptsFor(testId) {
    return tx("scripts", "readonly", (s) => reqP(s.index("testId").getAll(testId)))
      .then((l) => (l || []).sort((a, b) => a.order - b.order));
  },
  putScript(x) { return tx("scripts", "readwrite", (s) => { s.put(x); }); },
  deleteScript(id) { return tx("scripts", "readwrite", (s) => { s.delete(id); }); },
};

export function uid(prefix = "") {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
