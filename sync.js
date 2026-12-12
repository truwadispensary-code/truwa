// Sending saved entries to the server. Shared by the app and the service worker.
// Each entry keeps its own id, so sending twice never counts twice on the server.
var SYNC_BATCH = 15;
var CHUNK = 90000;
var _flushing = null;

function apiUrl() { return (self.TRUWA_CONFIG && self.TRUWA_CONFIG.apiUrl) || ''; }

function newId(prefix) {
  var a = new Uint8Array(8);
  (self.crypto || crypto).getRandomValues(a);
  return prefix + '-' + Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
}

/** POST to the Apps Script web app. Plain text body avoids a CORS preflight. */
function apiCall(action, body, timeoutMs) {
  var payload = Object.assign({ action: action }, body || {});
  var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 30000) : null;
  return fetch(apiUrl(), {
    method: 'POST', redirect: 'follow', body: JSON.stringify(payload),
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl ? ctrl.signal : undefined
  }).then(function (r) {
    if (!r.ok) throw { offline: true, message: 'Server not reachable (' + r.status + ')' };
    return r.json();
  }, function () {
    throw { offline: true, message: 'No signal' };
  }).finally(function () { if (timer) clearTimeout(timer); });
}

/** Put an entry in the outbox. An unsent entry for the same record is replaced. */
function enqueue(userId, op, key) {
  op.id = newId('op');
  return dbTx('outbox', 'readwrite', function (st) {
    return new Promise(function (resolve) {
      if (!key) { st.add({ id: op.id, user_id: userId, key: '', op: op, created: new Date().toISOString(), status: 'pending' }); resolve(); return; }
      var r = st.index('key').getAll(key);
      r.onsuccess = function () {
        var pend = r.result.filter(function (x) { return x.status === 'pending' && x.user_id === userId; });
        if (pend.length) {
          var x = pend[pend.length - 1];
          x.op = op; x.created = new Date().toISOString();
          st.put(x);
        } else {
          st.add({ id: op.id, user_id: userId, key: key, op: op, created: new Date().toISOString(), status: 'pending' });
        }
        resolve();
      };
    });
  });
}

function outboxStatus(userId) {
  return dbAll('outbox').then(function (all) {
    var mine = all.filter(function (x) { return x.user_id === userId; });
    var pend = mine.filter(function (x) { return x.status === 'pending'; });
    return {
      pending: pend.length,
      failed: mine.filter(function (x) { return x.status === 'failed'; }),
      oldest: pend.length ? pend.map(function (x) { return x.created; }).sort()[0] : null,
      others: all.filter(function (x) { return x.user_id !== userId && x.status === 'pending'; }).length
    };
  });
}

/** Send everything waiting. Resolves {sent, failed, offline, authError}. */
function flushOutbox() {
  if (_flushing) return _flushing;
  _flushing = (function () {
    var result = { sent: 0, failed: 0, offline: false, authError: null, results: [] };
    return Promise.all([kvGet('token'), kvGet('user')]).then(function (v) {
      var token = v[0], user = v[1];
      if (!token || !user || !apiUrl()) return result;
      function round() {
        return dbAll('outbox').then(function (all) {
          var batch = all.filter(function (x) { return x.status === 'pending' && x.user_id === user.user_id; })
            .sort(function (a, b) { return a.seq - b.seq; }).slice(0, SYNC_BATCH);
          if (!batch.length) return result;
          var sentIds = batch.map(function (x) { return x.op.id; });
          return apiCall('sync', { token: token, sent_at: new Date().toISOString(), ops: batch.map(function (x) { return x.op; }) })
            .then(function (res) {
              if (!res.ok) { result.authError = res.error; throw { stop: true }; }
              if (res.clock_warning) kvSet('clock_warning', res.clock_warning);
              else kvSet('clock_warning', 0);
              var retry = false;
              return dbTx('outbox', 'readwrite', function (st) {
                res.results.forEach(function (r) {
                  var item = batch.filter(function (x) { return x.op.id === r.id; })[0];
                  if (!item) return;
                  result.results.push(r);
                  if (r.retry) { retry = true; return; }
                  if (r.ok) result.sent++; else result.failed++;
                  // Only remove the entry if it was not changed on the phone while being sent.
                  var g = st.get(item.seq);
                  g.onsuccess = function () {
                    var cur = g.result;
                    if (!cur || cur.op.id !== r.id) return;
                    if (r.ok) st.delete(cur.seq);
                    else { cur.status = 'failed'; cur.error = r.message || r.error; st.put(cur); }
                  };
                });
              }).then(function () {
                // entries replaced while this batch was in flight keep their new content
                if (retry || res.results.length < sentIds.length) return result;
                return round();
              });
            });
        });
      }
      return round();
    }).then(function () { return result; }, function (e) {
      if (e && e.offline) result.offline = true;
      return result;
    }).then(function (r) {
      return flushUploads().then(function () { return r; }, function () { return r; });
    });
  })().finally(function () { _flushing = null; });
  return _flushing;
}

/** Challan photos are sent in pieces after the entries. */
function flushUploads() {
  return Promise.all([kvGet('token'), dbAll('uploads')]).then(function (v) {
    var token = v[0], ups = v[1];
    if (!token) return;
    return ups.reduce(function (p, up) {
      return p.then(function () {
        var total = Math.ceil(up.data.length / CHUNK);
        var idx = [];
        for (var i = 0; i < total; i++) if ((up.done || []).indexOf(i) < 0) idx.push(i);
        return idx.reduce(function (q, i) {
          return q.then(function () {
            return apiCall('upload', { token: token, upload_id: up.upload_id, index: i, total: total, mime: up.mime, name: up.name,
              data: up.data.slice(i * CHUNK, (i + 1) * CHUNK) }, 60000).then(function (r) {
              if (!r.ok) throw r;
              if (r.done) return dbDel('uploads', up.upload_id).then(function () { up.finished = true; });
              up.done = (up.done || []).concat([i]);
              return dbPut('uploads', up);
            });
          });
        }, Promise.resolve());
      });
    }, Promise.resolve());
  });
}
