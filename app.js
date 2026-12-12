// TRUWA Dispensary phone app: core (start-up, login, app lock, sync status, home, shared helpers).
// Screens are in app_patient.js (Nadeem), app_store.js (Tariq/Ali) and app_view.js (views, corrections, admin).
'use strict';

var S = { user: null, token: null, data: {}, route: '', p: {}, editing: false, lastPull: null };
var A = {};      // click handlers:  data-act="name" data-arg="..."
var AI = {};     // input handlers:  data-in="name"
var SCREENS = {};
var AFTER = {};   // run after a screen is drawn
var LOCK_AFTER_MS = 8 * 3600 * 1000;

function $(s) { return document.querySelector(s); }
function $$(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
function pad2(n) { return ('0' + Math.floor(Math.abs(n))).slice(-2); }

function localIso(d) {
  d = d || new Date();
  var off = -d.getTimezoneOffset();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' +
    pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + (off >= 0 ? '+' : '-') + pad2(off / 60) + ':' + pad2(off % 60);
}
function todayYmd() { return localIso().slice(0, 10); }
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var WDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function fmtYmd(ymd) {
  var p = String(ymd || '').split('-');
  if (p.length < 3) return ymd || '';
  var d = new Date(+p[0], +p[1] - 1, +p[2], 12);
  return WDAYS[d.getDay()] + ' ' + (+p[2]) + ' ' + MONTHS[+p[1] - 1] + ' ' + p[0];
}
function fmtTime(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d)) return iso;
  return (+d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function siteName(code) {
  var s = (S.data.sites || [{ code: 'MKD', name: 'Makhandi' }, { code: 'AP', name: 'Allahabad Parhiar' }]).filter(function (x) { return x.code === code; })[0];
  return s ? s.name : code;
}
function dayLabel(dayId) { var p = String(dayId).split('_'); return siteName(p[1]) + ', ' + fmtYmd(p[0]); }
function dayStatus(dayId) {
  var d = (S.data.days || []).filter(function (x) { return x.day_id === dayId; })[0];
  return d ? d.status : 'OPEN';
}
function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }
function isOnline() { return navigator.onLine !== false; }

// --- medicines --------------------------------------------------------------
function meds() { return S.data.meds || []; }
function med(id) { return meds().filter(function (m) { return m.med_id === id; })[0] || { med_id: id, name: id, unit: '' }; }
function medWords(m) {
  return (m.name + ' ' + (m.aliases || '').replace(/\|/g, ' ') + ' ' + (m.dvago_name || '')).toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
}
/** Medicines whose name (or old spelling) has a word starting with each typed word. */
function medSearch(q, limit) {
  var words = String(q || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return meds().filter(function (m) {
    if (!m.active) return false;
    var mw = m._w || (m._w = medWords(m));
    return words.every(function (w) { return mw.some(function (x) { return x.indexOf(w) === 0; }); });
  }).sort(function (a, b) {
    var an = a.name.toUpperCase().indexOf(words[0]) === 0 ? 0 : 1, bn = b.name.toUpperCase().indexOf(words[0]) === 0 ? 0 : 1;
    return an - bn || a.sort - b.sort;
  }).slice(0, limit || 8);
}
function unitLabel(m, q) { return (m.unit || '') + (q === 1 || !m.unit ? '' : 's'); }

// --- UI helpers ---------------------------------------------------------------
var _toastT = null;
function toast(msg, ms) {
  var t = $('#toast');
  t.textContent = msg;
  t.className = 'show';
  clearTimeout(_toastT);
  _toastT = setTimeout(function () { t.className = ''; }, ms || 2500);
}
function modal(html) { var m = $('#modal'); m.innerHTML = '<div class="box">' + html + '</div>'; m.classList.remove('hidden'); }
function closeModal() { var m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; }
var _modalResolve = null;
function ask(html, buttons) {
  return new Promise(function (resolve) {
    _modalResolve = resolve;
    modal(html + buttons.map(function (b) {
      return '<button class="btn ' + (b.cls || '') + '" data-act="modalAnswer" data-arg="' + esc(b.value) + '">' + b.label + '</button>';
    }).join(''));
  });
}
A.modalAnswer = function (v) {
  var fld = $('#modal [data-modal-field]');
  var val = v === '__field' ? (fld ? fld.value : '') : v;
  closeModal();
  if (_modalResolve) { var r = _modalResolve; _modalResolve = null; r(val); }
};
function confirmBox(msg, okLabel) {
  return ask('<p>' + msg + '</p>', [{ label: okLabel || 'OK', value: 'yes' }, { label: L('cancel'), value: '', cls: 'secondary' }])
    .then(function (v) { return v === 'yes'; });
}
function askText(title, placeholder, okLabel, required) {
  return ask('<h2>' + title + '</h2><textarea data-modal-field placeholder="' + esc(placeholder || '') + '"></textarea>',
    [{ label: okLabel || L('save'), value: '__field' }, { label: L('cancel'), value: '__cancel', cls: 'secondary' }])
    .then(function (v) {
      if (v === '__cancel') return null;
      if (required && !String(v).trim()) { toast('Please write a reason'); return askText(title, placeholder, okLabel, required); }
      return String(v).trim();
    });
}
function backBtn(route) { return '<button class="btn secondary" data-act="go" data-arg="' + (route || 'home') + '">' + L('back') + '</button>'; }

// --- routing -----------------------------------------------------------------
function go(route, params) {
  S.route = route;
  S.p = params || {};
  S.editing = false;
  if (location.hash !== '#' + route) history.pushState(null, '', '#' + route);
  render();
}
A.go = function (r) { go(r); };
window.addEventListener('popstate', function () {
  var r = location.hash.replace('#', '') || 'home';
  if (!S.token) r = 'login';
  S.route = r; S.p = {}; S.editing = false;
  render();
});

function render() {
  renderTop();
  var fn = SCREENS[S.route] || SCREENS.home;
  var main = $('#main');
  Promise.resolve(fn()).then(function (html) {
    if (typeof html === 'string') { main.innerHTML = html; window.scrollTo(0, 0); }
    if (AFTER[S.route]) AFTER[S.route]();
    var f = main.querySelector('[autofocus]');
    if (f) f.focus();
  }).catch(function (e) {
    main.innerHTML = '<div class="note bad">' + esc(e && e.message || e) + '</div>' + backBtn();
  });
}

function renderTop() {
  var top = $('#top');
  if (!S.user || S.route === 'login' || S.route === 'lock') { top.innerHTML = '<div class="title">TRUWA Dispensary</div>'; return; }
  top.innerHTML = '<button data-act="go" data-arg="home" aria-label="Home">⌂</button>' +
    '<div class="title">TRUWA<div class="who">' + esc(S.user.name) + '</div></div>' +
    '<button id="syncChip" class="sync ok" data-act="go" data-arg="sync">…</button>' +
    '<button data-act="menu" aria-label="Menu">☰</button>';
  updateSync();
}

function updateSync() {
  if (!S.user) return Promise.resolve();
  return outboxStatus(S.user.user_id).then(function (st) {
    S.outbox = st;
    var chip = $('#syncChip');
    if (!chip) return;
    var old = st.oldest && (Date.now() - new Date(st.oldest).getTime() > 3600000);
    if (st.failed.length) { chip.className = 'sync bad'; chip.textContent = '⚠ ' + st.failed.length + ' problem'; }
    else if (st.pending) { chip.className = 'sync ' + (old ? 'bad' : 'wait'); chip.textContent = st.pending + ' waiting'; }
    else { chip.className = 'sync ok'; chip.textContent = '✓ All sent'; }
  });
}

// --- events ---------------------------------------------------------------------
document.addEventListener('click', function (e) {
  var t = e.target.closest('[data-act]');
  touchActive();
  if (!t) return;
  var fn = A[t.getAttribute('data-act')];
  if (!fn) return;
  e.preventDefault();
  Promise.resolve(fn(t.getAttribute('data-arg'), t, e)).catch(function (err) {
    toast((err && err.message) || String(err), 4000);
  });
});
document.addEventListener('input', function (e) {
  var t = e.target.closest('[data-in]');
  if (!t) return;
  var fn = AI[t.getAttribute('data-in')];
  if (fn) fn(t.value, t, e);
});
document.addEventListener('change', function (e) {
  var t = e.target.closest('[data-change]');
  if (!t) return;
  var fn = AI[t.getAttribute('data-change')];
  if (fn) fn(t.value, t, e);
});

// --- app lock ---------------------------------------------------------------------
var _lastTouch = 0;
function touchActive() {
  var n = Date.now();
  if (n - _lastTouch > 60000) { _lastTouch = n; kvSet('last_active', n); }
}
function sha256(s) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (b) {
    return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  });
}
function setLocalPin(pin) {
  var salt = newId('s');
  return sha256(salt + ':' + pin).then(function (h) { return kvSet('lock', { salt: salt, hash: h, fails: 0 }); });
}

SCREENS.lock = function () {
  S.pinEntry = '';
  return '<h1>' + L('unlock') + '</h1><p>' + L('locked_msg') + '</p><div class="dots" id="dots"></div>' +
    '<div class="pinpad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 'C', 0, '✓'].map(function (k) {
      return '<button data-act="pinKey" data-arg="' + k + '">' + k + '</button>';
    }).join('') + '</div><button class="btn secondary" data-act="logout">' + L('logout') + '</button>';
};
A.pinKey = function (k) {
  if (k === 'C') S.pinEntry = '';
  else if (k === '✓') return checkLock();
  else if (S.pinEntry.length < 6) S.pinEntry += k;
  $('#dots').textContent = '●'.repeat(S.pinEntry.length);
  if (S.pinEntry.length === 6) return checkLock();
};
function checkLock() {
  return kvGet('lock').then(function (lk) {
    if (!lk) return doLogout();
    return sha256(lk.salt + ':' + S.pinEntry).then(function (h) {
      if (h === lk.hash) {
        lk.fails = 0;
        return kvSet('lock', lk).then(function () { return kvSet('last_active', Date.now()); }).then(function () { go('home'); refresh(); });
      }
      lk.fails = (lk.fails || 0) + 1;
      S.pinEntry = '';
      $('#dots').textContent = '';
      if (lk.fails >= 5) { toast('Too many wrong PINs. Please log in again.'); return doLogout(); }
      toast('Wrong PIN');
      return kvSet('lock', lk);
    });
  });
}

// --- login -------------------------------------------------------------------------
SCREENS.login = function () {
  var cfg = self.TRUWA_CONFIG && self.TRUWA_CONFIG.apiUrl;
  return '<h1>' + L('login') + '</h1>' +
    (!cfg || cfg.indexOf('PASTE') === 0 ? '<div class="note bad">The server address is not set in config.js yet.</div>' : '') +
    '<label class="f" for="lu">' + L('username') + '</label><input id="lu" autocomplete="username" autocapitalize="none" autofocus>' +
    '<label class="f" for="lp">' + L('pin') + '</label><input id="lp" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password">' +
    '<button class="btn" data-act="login">' + L('login') + '</button>' +
    '<p class="muted">Logging in needs signal once. After that the app works without signal.</p>';
};
A.login = function () {
  var u = $('#lu').value.trim(), p = $('#lp').value.trim();
  if (!u || !/^\d{6}$/.test(p)) { toast('Enter your username and 6-digit PIN'); return; }
  toast('Logging in…', 10000);
  return apiCall('login', { username: u, pin: p, device: navigator.userAgent.replace(/^Mozilla\/5.0 /, '').slice(0, 110) })
    .then(function (r) {
      if (!r.ok) { toast(r.message || 'Login failed', 4000); return; }
      return kvGet('user').then(function (prev) {
        var sameUser = prev && prev.user_id === r.user.user_id;
        var wipe = sameUser ? Promise.resolve() : Promise.all(['slips', 'visits', 'patients'].map(dbClear)).then(function () {
          return Promise.all(['pull', 'opd_day', 'mr_pool', 'views'].map(function (k) { return dbDel('kv', k); }));
        });
        return wipe;
      }).then(function () {
        S.token = r.token; S.user = r.user; S.data = {};
        return Promise.all([kvSet('token', r.token), kvSet('user', r.user), setLocalPin(p), kvSet('last_active', Date.now())]);
      }).then(function () {
        toast('Welcome ' + r.user.name);
        return refresh(true);
      }).then(function () { go('home'); });
    }, function (e) { toast(e.message || 'No signal. Logging in needs signal.', 4000); });
};

function doLogout() {
  var tok = S.token;
  if (tok && isOnline()) apiCall('logout', { token: tok }).catch(function () { });
  return Promise.all([dbDel('kv', 'token'), dbDel('kv', 'lock')]).then(function () {
    S.token = null;
    go('login');
  });
}
A.logout = function () {
  var warn = S.outbox && S.outbox.pending ? '<p class="note bad">' + S.outbox.pending + ' entries are not sent yet. They stay on this phone and are sent when you log in again.</p>' : '';
  return confirmBox(warn + 'Log out of this phone?', L('logout')).then(function (ok) { if (ok) return doLogout(); });
};

A.menu = function () {
  modal('<h2>' + esc(S.user.name) + ' <span class="muted">(' + esc(S.user.username) + ')</span></h2>' +
    '<button class="btn secondary" data-act="sendNow">' + L('send_now') + '</button>' +
    '<button class="btn secondary" data-act="changePin">' + L('change_pin') + '</button>' +
    '<button class="btn secondary" data-act="logout">' + L('logout') + '</button>' +
    '<button class="btn secondary" data-act="closeModal">' + L('close') + '</button>' +
    '<p class="muted">App version 1.0.0</p>');
};
A.closeModal = function () { closeModal(); };
A.sendNow = function () { closeModal(); toast('Sending…'); return refresh(true).then(function (r) { toast(r && r.offline ? E('no_signal') : 'Done'); }); };
A.changePin = function () {
  modal('<h2>' + L('change_pin') + '</h2><label class="f">' + L('old_pin') + '</label><input id="op" type="password" inputmode="numeric" maxlength="6">' +
    '<label class="f">' + L('new_pin') + '</label><input id="np" type="password" inputmode="numeric" maxlength="6">' +
    '<button class="btn" data-act="doChangePin">' + L('save') + '</button><button class="btn secondary" data-act="closeModal">' + L('cancel') + '</button>');
};
A.doChangePin = function () {
  var o = $('#op').value, n = $('#np').value;
  if (!/^\d{6}$/.test(n)) { toast('New PIN must be 6 digits'); return; }
  return apiCall('changePin', { token: S.token, old_pin: o, new_pin: n }).then(function (r) {
    if (!r.ok) { toast(r.message); return; }
    return setLocalPin(n).then(function () { closeModal(); toast('PIN changed'); });
  }, function () { toast('Changing the PIN needs signal'); });
};

// --- sync screen ---------------------------------------------------------------
SCREENS.sync = function () {
  return Promise.all([outboxStatus(S.user.user_id), kvGet('last_sync'), kvGet('clock_warning', 0)]).then(function (v) {
    var st = v[0];
    var h = '<h1>Sending</h1>';
    h += st.pending ? '<div class="note"><b>' + st.pending + '</b> ' + L('waiting') + '<br>' + (st.oldest ? 'Oldest saved ' + fmtTime(st.oldest) : '') + '</div>'
      : '<div class="note ok">' + L('all_sent') + '</div>';
    if (v[2]) h += '<div class="note bad">This phone\'s date/time is wrong by about ' + v[2] + ' minutes. Please set the phone to automatic date and time.</div>';
    h += '<p class="muted">Last contact with server: ' + (v[1] ? fmtTime(v[1]) : 'never') + '</p>';
    h += '<button class="btn" data-act="sendNow">' + L('send_now') + '</button>';
    if (st.others) h += '<p class="muted">' + st.others + ' entries by another user are also waiting on this phone; they are sent when that person logs in.</p>';
    if (st.failed.length) {
      h += '<h2>' + L('problems') + '</h2><p class="muted">These were not accepted. Read the reason, fix the entry if needed, then remove the message.</p><div class="list">' +
        st.failed.map(function (f) {
          return '<div class="item bad"><div class="grow"><b>' + esc(describeOp(f.op)) + '</b><div class="sub">' + esc(f.error) + '</div><div class="sub">' + fmtTime(f.created) + '</div></div>' +
            '<button class="btn small secondary" data-act="dismissFailed" data-arg="' + f.seq + '">OK</button></div>';
        }).join('') + '</div>';
    }
    return h + backBtn();
  });
};
function describeOp(op) {
  if (op.type === 'saveSlip') return ({ OPENING: 'Opening stock', DELIVERY: 'Delivery', ISSUE: 'Issue', RETURN: 'Returns' }[op.slip.type] || 'Store entry') + (op.slip.day_id ? ' ' + dayLabel(op.slip.day_id) : '');
  if (op.type === 'saveVisit') return 'Visit MR ' + op.visit.mr;
  if (op.type === 'savePatient') return 'Patient MR ' + op.patient.mr + ' ' + op.patient.name;
  if (op.type === 'finishOpd') return 'OPD finished ' + dayLabel(op.day_id);
  if (op.type === 'requestCorrection') return 'Correction request';
  return op.type;
}
A.dismissFailed = function (seq) {
  return dbDel('outbox', Number(seq)).then(function () { updateSync(); render(); });
};

// --- refresh: send, then download ------------------------------------------------
var _refreshing = null;
function refresh(force) {
  if (!S.token) return Promise.resolve();
  if (_refreshing) return _refreshing;
  _refreshing = flushOutbox().then(function (res) {
    if (res.authError) return handleAuthError(res.authError).then(function () { return res; });
    if (res.offline) return res;
    return pull().then(function () { return kvSet('last_sync', new Date().toISOString()); }).then(function () {
      if (res.results.length) onSyncResults(res.results);
      return res;
    });
  }).catch(function (e) {
    return { offline: true, error: e };
  }).then(function (res) {
    _refreshing = null;
    updateSync();
    if (!S.editing && !screenHasUserInput() && ['home', 'opd', 'days', 'myRequests', 'sync', 'today'].indexOf(S.route) >= 0) render();
    return res;
  });
  return _refreshing;
}

/** True if the person is typing on this screen: a background refresh must not redraw it. */
function screenHasUserInput() {
  var a = document.activeElement;
  if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return true;
  return $$('#main input, #main textarea').some(function (i) { return i.type !== 'checkbox' && i.value; }) || !$('#modal').classList.contains('hidden');
}

function onSyncResults(results) {
  var corr = results.filter(function (r) { return r.status === 'CORRECTION_REQUESTED' || r.status === 'PENDING_APPROVAL'; });
  if (corr.length) toast(corr.length + ' change(s) arrived after the day was closed and now wait for the chairman', 5000);
}

function handleAuthError(code) {
  if (code === 'REVOKED') {
    toast('This phone was signed out by the chairman.', 5000);
    return Promise.all(['slips', 'visits', 'patients'].map(dbClear)).then(function () { return dbDel('kv', 'pull'); }).then(doLogout);
  }
  if (code === 'AUTH') { toast('Please log in again.', 4000); return doLogout(); }
  return Promise.resolve();
}

function pull() {
  var isP = S.user.role === 'PATIENT';
  return kvGet('patients_since', '').then(function (since) {
    return apiCall('pull', { token: S.token, patients_since: isP ? since : '' });
  }).then(function (r) {
    if (!r.ok) {
      if (r.error === 'AUTH' || r.error === 'REVOKED') return handleAuthError(r.error);
      throw r;
    }
    var patients = r.patients; delete r.patients;
    S.data = r;
    S.lastPull = r.server_time;
    var jobs = [kvSet('pull', r)];
    if (isP) jobs.push(mergePatients(patients, r.patients_full, r.server_time), mergeMyVisits(r.my_visits || []), ensureMrPool());
    if (S.user.role === 'STORE') jobs.push(mergeMySlips(r.my_slips || []));
    return Promise.all(jobs);
  });
}

function mergePatients(list, full, serverTime) {
  return dbAll('patients').then(function (local) {
    var serverMrs = {};
    list.forEach(function (p) { serverMrs[p.mr] = true; });
    var keep = full ? local.filter(function (p) { return p.local && !serverMrs[p.mr]; }) : [];
    var p = full ? dbClear('patients') : Promise.resolve();
    return p.then(function () { return dbPutMany('patients', list.concat(keep)); })
      .then(function () {
        var latest = list.reduce(function (m, x) { return x.t > m ? x.t : m; }, '');
        return latest ? kvSet('patients_since', latest) : null;
      });
  });
}
function mergeMyVisits(list) {
  return dbAll('visits').then(function (local) {
    var have = {};
    local.forEach(function (v) { have[v.visit_id] = true; });
    return dbPutMany('visits', list.filter(function (v) { return !have[v.visit_id]; }));
  });
}
function mergeMySlips(list) {
  return dbAll('slips').then(function (local) {
    var have = {};
    local.forEach(function (s) { have[s.slip_id] = true; });
    return dbPutMany('slips', list.filter(function (s) { return !have[s.slip_id]; }).map(function (s) { s.entered_by = S.user.username; return s; }));
  });
}

/** Save an entry on the phone and try to send it. */
function queue(op, key) {
  return enqueue(S.user.user_id, op, key).then(function () {
    updateSync();
    if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) { if (reg.sync) reg.sync.register('truwa-sync').catch(function () { }); });
    }
    setTimeout(function () { refresh(); }, 50);
  });
}

/** Online-only request with a friendly message when there is no signal. */
function online(action, body) {
  return apiCall(action, Object.assign({ token: S.token }, body || {})).then(function (r) {
    if (!r.ok && (r.error === 'AUTH' || r.error === 'REVOKED')) return handleAuthError(r.error).then(function () { throw { message: r.message }; });
    return r;
  }, function () { throw { message: 'This needs signal. Please try again when you have signal.', offline: true }; });
}

/** Cache a view's data for showing when offline. */
function cachedView(name, action, body) {
  return online(action, body).then(function (r) {
    if (r.ok) kvGet('views', {}).then(function (v) { v[name] = { at: new Date().toISOString(), r: r }; kvSet('views', v); });
    return r;
  }, function (e) {
    return kvGet('views', {}).then(function (v) {
      if (v[name]) { var r = v[name].r; r._cachedAt = v[name].at; return r; }
      throw e;
    });
  });
}

// --- home ----------------------------------------------------------------------
function tile(act, arg, labelKey, badge) {
  return '<button class="tile" data-act="' + act + '" data-arg="' + (arg || '') + '">' + (badge ? '<span class="badge">' + badge + '</span>' : '') + L(labelKey) + '</button>';
}
SCREENS.home = function () {
  var r = S.user.role;
  if (r === 'PATIENT') return SCREENS.opd();
  var h = '<h1>' + esc(S.user.name) + '</h1><div class="tiles">';
  if (r === 'STORE') {
    if (S.data.opening_allowed !== false) h += tile('go', 'opening', 'opening');
    h += tile('go', 'deliveries', 'delivery') + tile('go', 'issue', 'issue') + tile('go', 'returns', 'returns') +
      tile('go', 'stock', 'stock') + tile('go', 'meds', 'medicines') + tile('go', 'days', 'days') + tile('go', 'myRequests', 'my_requests');
  } else if (r === 'CHAIR') {
    h += tile('go', 'approvals', 'approvals', S.data.pending_count || '') + tile('go', 'days', 'days') + tile('go', 'stock', 'stock') +
      tile('go', 'log', 'changelog') + tile('go', 'meds', 'medicines') + tile('go', 'users', 'users');
  } else {
    h += tile('go', 'days', 'days') + tile('go', 'stock', 'stock') + tile('go', 'log', 'changelog') + tile('go', 'meds', 'medicines');
  }
  h += '</div>';
  if (!S.data.meds) h += '<div class="note">Waiting for the first download. Please connect to signal.</div>';
  return h;
};

// --- start-up --------------------------------------------------------------------
function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () { });
  return Promise.all([kvGet('token'), kvGet('user'), kvGet('pull', {}), kvGet('last_active', 0)]).then(function (v) {
    S.token = v[0]; S.user = v[1]; S.data = v[2] || {};
    if (!S.token || !S.user) { S.route = 'login'; render(); return; }
    if (Date.now() - (v[3] || 0) > LOCK_AFTER_MS) { S.route = 'lock'; render(); return; }
    kvSet('last_active', Date.now());
    S.route = location.hash.replace('#', '') || 'home';
    if (['login', 'lock'].indexOf(S.route) >= 0) S.route = 'home';
    render();
    refresh();
  });
}
window.addEventListener('online', function () { refresh(); });
setInterval(function () { if (S.token && S.route !== 'lock') refresh(); }, 60000);
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState !== 'visible' || !S.token) return;
  kvGet('last_active', 0).then(function (t) {
    if (Date.now() - t > LOCK_AFTER_MS && S.route !== 'lock') { S.route = 'lock'; render(); }
    else refresh();
  });
});
window.addEventListener('load', boot);
