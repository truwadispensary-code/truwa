// Storage on the phone (IndexedDB). Used by the app and by the service worker.
// Entries are written here first, so nothing is lost when there is no signal.
var DB_NAME = 'truwa';
var DB_VERSION = 1;
var _dbp = null;

function dbOpen() {
  if (_dbp) return _dbp;
  _dbp = new Promise(function (resolve, reject) {
    var req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = function () {
      var db = req.result;
      db.createObjectStore('kv', { keyPath: 'k' });
      var ob = db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
      ob.createIndex('key', 'key', { unique: false });
      db.createObjectStore('uploads', { keyPath: 'upload_id' });
      db.createObjectStore('slips', { keyPath: 'slip_id' });
      db.createObjectStore('visits', { keyPath: 'visit_id' });
      db.createObjectStore('patients', { keyPath: 'mr' });
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
  return _dbp;
}

function dbTx(store, mode, fn) {
  return dbOpen().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(store, mode);
      var st = tx.objectStore(store);
      var out;
      Promise.resolve(fn(st, tx)).then(function (v) { out = v; });
      tx.oncomplete = function () { resolve(out); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error); };
    });
  });
}

function reqP(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }

function dbGet(store, key) { return dbTx(store, 'readonly', function (st) { return reqP(st.get(key)); }); }
function dbPut(store, val) { return dbTx(store, 'readwrite', function (st) { return reqP(st.put(val)); }); }
function dbDel(store, key) { return dbTx(store, 'readwrite', function (st) { return reqP(st.delete(key)); }); }
function dbAll(store) { return dbTx(store, 'readonly', function (st) { return reqP(st.getAll()); }); }
function dbClear(store) { return dbTx(store, 'readwrite', function (st) { return reqP(st.clear()); }); }
function dbPutMany(store, vals) {
  return dbTx(store, 'readwrite', function (st) { vals.forEach(function (v) { st.put(v); }); });
}

function kvGet(k, dflt) { return dbGet('kv', k).then(function (r) { return r ? r.v : dflt; }); }
function kvSet(k, v) { return dbPut('kv', { k: k, v: v }); }
