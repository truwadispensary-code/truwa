// Views for everyone (OPD days, stock, change log), correction requests, approvals and users.
'use strict';

function statusTag(st) {
  var c = { OPEN: 'warn', FINISHED: 'warn', CLOSED: 'ok', PENDING: 'warn', APPROVED: 'ok', REJECTED: 'bad', ACTIVE: 'ok', SUPERSEDED: 'grey', VOID: 'grey',
    PENDING_LATE: 'warn', VOID_BY_CORRECTION: 'grey' }[st] || 'grey';
  return '<span class="tag ' + c + '">' + esc(String(st).toLowerCase().replace(/_/g, ' ')) + '</span>';
}
function canRequest() { return S.user.role === 'STORE' || S.user.role === 'PATIENT'; }
function isChair() { return S.user.role === 'CHAIR'; }
function complaintLabel(c) { var x = (S.data.complaints || []).filter(function (y) { return y.code === c; })[0]; return x ? x.label : c; }

// --- OPD days ------------------------------------------------------------------------
SCREENS.days = function () {
  return cachedView('days', 'days', { limit: 120 }).then(function (r) {
    return '<h1>' + L('days') + '</h1>' + (r._cachedAt ? '<p class="muted">No signal: showing data from ' + fmtTime(r._cachedAt) + '</p>' : '') +
      '<div class="list">' + (r.days.map(function (d) {
        return '<button class="item" data-act="openDay" data-arg="' + d.day_id + '"><div class="grow"><b>' + esc(dayLabel(d.day_id)) + '</b><div class="sub">' +
          (d.closed_by ? 'closed by ' + esc(d.closed_by) + ' ' + fmtTime(d.closed_at) : '') + (d.close_override_reason ? ' · closed early' : '') + '</div></div>' + statusTag(d.status) + '</button>';
      }).join('') || '<div class="item muted">No OPD days yet</div>') + '</div>' + backBtn();
  });
};
A.openDay = function (id) { go('day', { day_id: id }); };
SCREENS.day = function () {
  var id = S.p.day_id;
  return cachedView('day:' + id, 'dayDetail', { day_id: id, fresh: true }).then(function (r) {
    if (!r.ok) throw r;
    var s = r.summary, d = r.day;
    var h = '<h1>' + esc(dayLabel(id)) + '</h1>' + statusTag(d.status) + (r._cachedAt ? ' <span class="muted">(saved ' + fmtTime(r._cachedAt) + ')</span>' : '') +
      '<p><span class="big-number">' + s.patients + '</span> ' + esc(E('patients')) + ' · men/boys ' + s.male + ' · women/girls ' + s.female + ' · under 13: ' + s.under13 + '</p>';
    if (d.close_override_reason) h += '<div class="note">Closed before all entries arrived: ' + esc(d.close_override_reason) + '</div>';
    if (d.status !== 'CLOSED') h += '<div class="note">' + esc(r.check.message) + '</div>';
    if (s.pending_late) h += '<div class="note">' + s.pending_late + ' late patient entries wait for approval.</div>';
    if (s.complaints.length) h += '<p class="muted">' + s.complaints.map(function (c) { return esc(c.label) + ' ' + c.count; }).join(' · ') + '</p>';
    h += '<h2>Medicines</h2><table class="t compact"><tr><th>Medicine</th><th>' + esc(E('issued')) + '</th><th>' + esc(E('given')) + '</th><th>' + esc(E('returned')) + '</th><th>' + esc(E('difference')) + '</th></tr>' +
      s.meds.map(function (m) {
        return '<tr class="' + (!m.consumable && m.diff !== 0 ? 'bad' : '') + '"><td>' + esc(m.name) + (m.consumable ? ' <span class="tag grey">supply</span>' : '') + '</td><td>' + m.issued + '</td><td>' +
          (m.consumable ? '' : m.dispensed) + '</td><td>' + m.returned + '</td><td>' + (m.consumable ? 'used ' + (m.issued - m.returned) : m.diff) + '</td></tr>';
      }).join('') + '</table>';
    h += '<h2>Store entries</h2><div class="list">' + (r.slips.map(function (sl) {
      return '<div class="item" style="display:block"><div style="display:flex;gap:8px;align-items:center"><b class="grow">' + ({ ISSUE: 'Issue', RETURN: 'Returns' }[sl.type] || sl.type) +
        ' by ' + esc(sl.entered_by) + ' · ' + fmtTime(sl.device_time) + '</b>' + statusTag(sl.status) + '</div><div class="sub">' +
        sl.lines.filter(function (l) { return l.status !== 'VOID'; }).map(function (l) { return esc(med(l.med_id).name) + ' ' + l.qty + (String(l.flags).indexOf('NEG') >= 0 ? ' ⚠' : ''); }).join(', ') + '</div>' +
        (sl.status === 'ACTIVE' && (canRequest() || isChair()) ? '<button class="btn small secondary" data-act="corrStart" data-arg="SLIP|' + sl.slip_id + '">' + (isChair() ? L('make_correction') : L('request_correction')) + '</button>' : '') + '</div>';
    }).join('') || '<div class="item muted">None</div>') + '</div>';
    h += '<button class="btn secondary" data-act="openDayVisits" data-arg="' + id + '">' + L('view_patients') + '</button>';
    if (d.status === 'CLOSED' && d.alert_status && d.alert_status !== 'SENT' && (S.user.role === 'STORE' || isChair())) {
      h += '<div class="note bad">Alert email: ' + esc(d.alert_status) + '</div><button class="btn secondary" data-act="resendAlert" data-arg="' + id + '">Send email again</button>';
    }
    if (S.user.role === 'STORE' && d.status !== 'CLOSED') h += '<button class="btn" data-act="returnsDay" data-arg="' + id + '">' + L('returns') + '</button>';
    return h + backBtn('days');
  });
};

SCREENS.dayVisits = function () {
  var id = S.p.day_id;
  return cachedView('visits:' + id, 'dayVisits', { day_id: id }).then(function (r) {
    S.dayVisitList = r.visits;
    return '<h1>' + L('view_patients') + '</h1><p>' + esc(dayLabel(id)) + ' · ' + r.visits.filter(function (v) { return v.status === 'ACTIVE'; }).length + '</p>' +
      '<input data-in="vfilter" placeholder="Name or MR" autocapitalize="characters"><div id="vlist" class="list"></div>' +
      '<button class="btn secondary" data-act="openDay" data-arg="' + id + '">' + L('back') + '</button>';
  });
};
A.openDayVisits = function (id) { go('dayVisits', { day_id: id }); };
AFTER.dayVisits = function () { drawVisitList(''); };
AI.vfilter = function (q) { drawVisitList(q); };
function drawVisitList(q) {
  q = String(q || '').toUpperCase();
  var list = S.dayVisitList.filter(function (v) { return !q || String(v.mr).indexOf(q) >= 0 || (v.name + ' ' + v.guardian).toUpperCase().indexOf(q) >= 0; });
  $('#vlist').innerHTML = list.map(function (v) {
    var flags = String(v.flags || '');
    return '<div class="item" style="display:block"><div style="display:flex;gap:8px"><div class="grow"><b>' + esc(v.name) + '</b> ' + esc(v.relation) + ' ' + esc(v.guardian) +
      ' <span class="mr">MR ' + esc(v.mr) + '</span></div>' + (v.status !== 'ACTIVE' ? statusTag(v.status) : '') + '</div>' +
      '<div class="sub">' + (v.gender === 'F' ? 'F' : 'M') + ' · ' + esc(v.age_value) + (v.age_unit === 'M' ? ' m' : ' y') + ' · ' + esc(v.village) + ' · ' + esc(complaintLabel(v.complaint)) +
      (v.complaint_note ? ' (' + esc(v.complaint_note) + ')' : '') + (v.sugar ? ' · sugar ' + esc(v.sugar) : '') + ' · by ' + esc(v.entered_by) + ' ' + fmtTime(v.device_time) + '</div>' +
      '<div class="sub">' + v.lines.map(function (l) { return esc(med(l.med_id).name) + ' ×' + l.qty + (l.over3 ? ' ⚠' : ''); }).join(', ') + '</div>' +
      (flags ? '<div>' + flags.split(',').filter(function (f) { return f && f.indexOf('CORRECTION') < 0; }).map(function (f) { return '<span class="tag warn">' + esc(f) + '</span>'; }).join('') + '</div>' : '') +
      (v.status === 'ACTIVE' && (canRequest() || isChair()) ? '<button class="btn small secondary" data-act="corrStart" data-arg="VISIT|' + v.visit_id + '">' + (isChair() ? L('make_correction') : L('request_correction')) + '</button>' +
        '<button class="btn small secondary" data-act="corrStart" data-arg="PATIENT_MR|' + v.mr + '">Patient details</button>' : '') + '</div>';
  }).join('') || '<div class="item muted">None</div>';
}

// --- correction form --------------------------------------------------------------
A.corrStart = function (arg) {
  var p = arg.split('|');
  var type = p[0], id = p[1];
  var load = type === 'PATIENT_MR' ? online('patient', { mr: id }).then(function (r) {
    var cur = r.versions.filter(function (x) { return x.status === 'ACTIVE'; })[0];
    if (!cur) throw { message: 'Patient not found' };
    type = 'PATIENT';
    return online('entity', { target_type: 'PATIENT', target_id: cur.row_id });
  }) : online('entity', { target_type: type, target_id: id });
  return load.then(function (r) {
    if (!r.ok) { toast(r.message); return; }
    S.corr = { target_type: r.target_type, target_id: r.target_id, state: JSON.parse(JSON.stringify(r.state)), orig: r.state, entered_by: r.entered_by, back: S.route, backP: S.p, void: false };
    go('correction');
  });
};
SCREENS.correction = function () {
  S.editing = true;
  var c = S.corr, st = c.state;
  var h = '<h1>' + (isChair() ? L('make_correction') : L('request_correction')) + '</h1><p class="muted">Entered by ' + esc(c.entered_by) + '. The original stays in the record; ' +
    (isChair() ? 'your correction is added as a new linked entry and logged.' : 'the chairman will approve or reject your request.') + '</p>';
  if (c.target_type === 'SLIP') {
    if (st.type === 'DELIVERY') h += '<label class="f">' + L('challan_no') + '</label><input data-in="cField" data-f="challan_no" value="' + esc(st.challan_no) + '">';
    h += '<label class="f">Quantities (' + esc(st.type) + ')</label><div id="clines"></div>' + medPicker('csearch', 'cresults');
  } else if (c.target_type === 'VISIT') {
    h += '<label class="f">' + L('complaint') + '</label><select data-change="cField" data-f="complaint">' + (S.data.complaints || []).map(function (x) {
      return '<option value="' + x.code + '"' + (x.code === st.complaint ? ' selected' : '') + '>' + esc(x.label) + '</option>';
    }).join('') + '</select>' +
      '<label class="f">MR</label><input data-in="cField" data-f="mr" inputmode="numeric" value="' + esc(st.mr) + '">' +
      '<div class="row2"><div><label class="f">' + L('age') + '</label><input data-in="cField" data-f="age_value" inputmode="numeric" value="' + esc(st.age_value) + '"></div>' +
      '<div><label class="f">Y / M</label><select data-change="cField" data-f="age_unit"><option value="Y"' + (st.age_unit !== 'M' ? ' selected' : '') + '>years</option><option value="M"' + (st.age_unit === 'M' ? ' selected' : '') + '>months</option></select></div></div>' +
      '<label class="f">' + L('sugar_reading') + '</label><input data-in="cField" data-f="sugar" inputmode="numeric" value="' + esc(st.sugar) + '">' +
      '<label class="f">' + L('medicines_given') + '</label><div id="clines"></div>' + medPicker('csearch', 'cresults');
  } else {
    [['name', 'name'], ['guardian', 'guardian'], ['village', 'village'], ['phone', 'phone']].forEach(function (f) {
      h += '<label class="f">' + L(f[1]) + '</label><input data-in="cField" data-f="' + f[0] + '" value="' + esc(st[f[0]]) + '">';
    });
    h += '<label class="f">' + L('gender') + '</label><select data-change="cField" data-f="gender"><option value="M"' + (st.gender === 'M' ? ' selected' : '') + '>Male</option><option value="F"' + (st.gender === 'F' ? ' selected' : '') + '>Female</option></select>' +
      '<label class="f">Relation</label><select data-change="cField" data-f="relation">' + ['S/O', 'D/O', 'W/O'].map(function (r) { return '<option' + (st.relation === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select>';
  }
  if (c.target_type !== 'PATIENT') h += '<label class="f check"><input type="checkbox" data-act="cVoid"' + (c.void ? ' checked' : '') + '><span>' + L('cancel_entry') + '</span></label>';
  h += '<label class="f">' + L('reason') + ' *</label><textarea id="creason"></textarea>' +
    '<button class="btn" data-act="corrSend">' + (isChair() ? L('make_correction') : L('request_correction')) + '</button>' +
    '<button class="btn secondary" data-act="corrBack">' + L('back') + '</button>';
  return h;
};
AFTER.correction = function () { drawCorrLines(); };
function drawCorrLines() {
  var box = $('#clines');
  if (!box) return;
  var st = S.corr.state;
  box.innerHTML = '<table class="t"><tr><th>Medicine</th><th>Was</th><th>Should be</th><th></th></tr>' + st.lines.map(function (l, i) {
    var o = S.corr.orig.lines.filter(function (x) { return x.line_id === l.line_id; })[0];
    return '<tr><td>' + esc(med(l.med_id).name) + '</td><td>' + (o ? o.qty : '–') + '</td><td><input inputmode="numeric" data-in="cQty" data-i="' + i + '" value="' + esc(l.qty) + '"></td>' +
      '<td><button class="x" data-act="cRemove" data-arg="' + i + '">×</button></td></tr>';
  }).join('') + '</table>';
}
AI.cField = function (v, el) { S.corr.state[el.getAttribute('data-f')] = v; };
AI.cQty = function (v, el) { S.corr.state.lines[+el.getAttribute('data-i')].qty = num(v.replace(/\D/g, '')); };
A.cRemove = function (i) { S.corr.state.lines.splice(+i, 1); drawCorrLines(); };
AI.csearch = function (q) { showMedResults(q, 'cresults', 'cAdd'); };
A.cAdd = function (id) {
  S.corr.state.lines.push({ line_id: newId('LN'), med_id: id, qty: 0 });
  $('#csearch').value = ''; $('#cresults').classList.add('hidden');
  drawCorrLines();
};
A.cVoid = function () { S.corr.void = !S.corr.void; render(); };
A.corrBack = function () { go(S.corr.back, S.corr.backP); };
A.corrSend = function () {
  var c = S.corr;
  var reason = $('#creason').value.trim();
  if (!reason) return toast('Please write the reason');
  var proposed = c.void ? { void: true } : JSON.parse(JSON.stringify(c.state));
  if (!c.void && JSON.stringify(c.state) === JSON.stringify(c.orig)) return toast('Nothing was changed: write the corrected value');
  if (!c.void && proposed.lines) proposed.lines = proposed.lines.filter(function (l) { return num(l.qty) > 0 || c.state.type === 'OPENING'; });
  if (!c.void && c.target_type === 'VISIT') { proposed.age_value = num(proposed.age_value); proposed.sugar = proposed.sugar === '' ? '' : num(proposed.sugar); }
  if (isChair()) {
    return online('chairCorrect', { target_type: c.target_type, target_id: c.target_id, proposed: proposed, reason: reason }).then(function (r) {
      if (!r.ok) { toast(r.message, 5000); return; }
      toast('Correction made: ' + r.correction.summary, 4000);
      go(c.back, c.backP);
    });
  }
  return queue({ type: 'requestCorrection', correction: { corr_id: newId('C'), target_type: c.target_type, target_id: c.target_id, proposed: proposed, reason: reason } })
    .then(function () { toast('Request sent to the chairman', 3000); go(c.back, c.backP); });
};

SCREENS.myRequests = function () {
  var list = S.data.my_corrections || [];
  return '<h1>' + L('my_requests') + '</h1><div class="list">' + (list.map(corrItem).join('') || '<div class="item muted">None</div>') + '</div>' + backBtn();
};
function corrItem(c, withButtons) {
  var kind = { REQUEST: 'Request', LATE_EDIT: 'Changed after closing', LATE_ENTRY: 'Arrived after closing', CHAIR: 'Chairman correction' }[c.kind] || c.kind;
  return '<div class="item" style="display:block"><div style="display:flex;gap:8px"><b class="grow">' + esc(kind) + (c.day_id ? ' · ' + esc(dayLabel(c.day_id)) : '') + '</b>' + statusTag(c.status) + '</div>' +
    '<div>' + esc(c.summary) + (c.value !== '' && c.value !== undefined && c.value !== 0 ? ' <b>(Rs ' + c.value + ')</b>' : '') + '</div>' +
    '<div class="sub">Reason: ' + esc(c.reason) + ' · by ' + esc(c.requested_by) + ' ' + fmtTime(c.requested_at) + '</div>' +
    (c.decided_by ? '<div class="sub">' + esc(c.status.toLowerCase()) + ' by ' + esc(c.decided_by) + ' ' + fmtTime(c.decided_at) + (c.decision_note ? ': ' + esc(c.decision_note) : '') + '</div>' : '') +
    (withButtons ? '<div class="row2"><button class="btn" data-act="approve" data-arg="' + c.corr_id + '">' + L('approve') + '</button><button class="btn danger" data-act="reject" data-arg="' + c.corr_id + '">' + L('reject') + '</button></div>' : '') +
    (c.day_id ? '<button class="btn small secondary" data-act="openDay" data-arg="' + c.day_id + '">Open day</button>' : '') + '</div>';
}

// --- approvals (chairman) ---------------------------------------------------------
SCREENS.approvals = function () {
  return online('corrections', {}).then(function (r) {
    var pend = r.corrections.filter(function (c) { return c.status === 'PENDING'; });
    var done = r.corrections.filter(function (c) { return c.status !== 'PENDING'; }).slice(0, 30);
    return '<h1>' + L('approvals') + '</h1>' + (pend.length ? '<div class="list">' + pend.map(function (c) { return corrItem(c, true); }).join('') + '</div>' : '<div class="note ok">Nothing waiting.</div>') +
      '<h2>Recently decided</h2><div class="list">' + (done.map(function (c) { return corrItem(c, false); }).join('') || '<div class="item muted">None</div>') + '</div>' + backBtn();
  });
};
A.approve = function (id) {
  return askText('Approve this correction?', 'Note (optional)', L('approve'), false).then(function (note) {
    if (note === null) return;
    return online('decide', { corr_id: id, approve: true, note: note }).then(function (r) { toast(r.ok ? 'Approved' : r.message, 4000); render(); });
  });
};
A.reject = function (id) {
  return askText('Reject: why?', '', L('reject'), true).then(function (note) {
    if (note === null) return;
    return online('decide', { corr_id: id, approve: false, note: note }).then(function (r) { toast(r.ok ? 'Rejected' : r.message, 4000); render(); });
  });
};

// --- stock ---------------------------------------------------------------------
SCREENS.stock = function () {
  return cachedView('stock', 'stock', {}).then(function (r) {
    S.stockList = r.stock;
    var low = r.stock.filter(function (s) { return s.low || s.negative; }).length;
    return '<h1>' + L('stock') + '</h1><p class="muted">Main store balance' + (r._cachedAt ? ' (no signal: saved ' + fmtTime(r._cachedAt) + ')' : ' now') + '. ' + low + ' below minimum.</p>' +
      '<div class="choice"><button class="on" data-act="stockMode" data-arg="all">All</button><button data-act="stockMode" data-arg="low">Low</button></div>' +
      '<input data-in="sfilter" placeholder="' + esc(E('type_letters')) + '" autocapitalize="characters" style="margin-top:8px"><table class="t" id="stable"></table>' + backBtn();
  });
};
AFTER.stock = function () { S.stockMode = 'all'; S.stockQ = ''; drawStock(); };
A.stockMode = function (m, b) { S.stockMode = m; setOn(b); drawStock(); };
AI.sfilter = function (q) { S.stockQ = q; drawStock(); };
function drawStock() {
  var ids = S.stockQ ? medSearch(S.stockQ, 300).map(function (m) { return m.med_id; }) : null;
  var list = S.stockList.filter(function (s) { return (s.active || s.balance) && (!ids || ids.indexOf(s.med_id) >= 0) && (S.stockMode !== 'low' || s.low || s.negative); });
  $('#stable').innerHTML = '<tr><th>Medicine</th><th>' + esc(E('balance')) + '</th><th>Min</th></tr>' + list.map(function (s) {
    return '<tr class="' + (s.low || s.negative ? 'bad' : '') + '"><td>' + esc(s.name) + (s.must_full ? ' <span class="tag bad">must</span>' : '') + '<div class="muted">' + esc(s.unit) + '</div></td><td><b>' + s.balance + '</b></td><td>' + esc(s.min_stock) + '</td></tr>';
  }).join('');
}

// --- change log ------------------------------------------------------------------
SCREENS.log = function () {
  S.logOff = S.logOff || 0;
  return online('changeLog', { offset: S.logOff, limit: 50, q: S.logQ || '' }).then(function (r) {
    return '<h1>' + L('changelog') + '</h1><input id="lq" value="' + esc(S.logQ || '') + '" placeholder="Search: name, MR, action"><button class="btn small secondary" data-act="logSearch">' + L('search') + '</button>' +
      '<p class="muted">' + r.total + ' entries</p><div class="list">' + r.entries.map(function (e) {
        return '<div class="item" style="display:block"><b>' + esc(e.action) + '</b> · ' + esc(e.entity) + ' ' + esc(e.entity_id) + '<div class="sub">' + esc(e.user) + ' · ' + fmtTime(e.time) + (e.note ? ' · ' + esc(e.note) : '') + '</div>' +
          (e.before || e.after ? '<details><summary class="muted">details</summary><pre style="white-space:pre-wrap;font-size:12px">' + esc(e.before ? 'before: ' + e.before + '\n' : '') + esc(e.after ? 'after: ' + e.after : '') + '</pre></details>' : '') + '</div>';
      }).join('') + '</div><div class="row2"><button class="btn secondary" data-act="logPage" data-arg="-1"' + (S.logOff ? '' : ' disabled') + '>Newer</button>' +
      '<button class="btn secondary" data-act="logPage" data-arg="1"' + (S.logOff + 50 < r.total ? '' : ' disabled') + '>Older</button></div>' + backBtn();
  });
};
A.logSearch = function () { S.logQ = $('#lq').value.trim(); S.logOff = 0; render(); };
A.logPage = function (d) { S.logOff = Math.max(0, S.logOff + 50 * Number(d)); render(); };

// --- users (chairman) ---------------------------------------------------------------
var ROLE_NAMES = { STORE: 'Store (Tariq, Ali)', PATIENT: 'Patient entry (Nadeem)', CHAIR: 'Chairman (approves)', VIEW: 'View only' };
SCREENS.users = function () {
  return online('users', {}).then(function (r) {
    S.userList = r.users;
    return '<h1>' + L('users') + '</h1><div class="list">' + r.users.map(function (u) {
      return '<button class="item" data-act="userEdit" data-arg="' + u.user_id + '"><div class="grow"><b>' + esc(u.name) + '</b> (' + esc(u.username) + ')' +
        '<div class="sub">' + esc(ROLE_NAMES[u.role]) + ' · ' + (u.email ? esc(u.email) : 'no email') + (u.alerts ? ' · gets alerts' : '') + ' · ' + u.phones.length + ' phone(s)</div></div>' +
        (u.active ? '' : '<span class="tag grey">removed</span>') + '</button>';
    }).join('') + '</div><button class="btn" data-act="userEdit" data-arg="">＋ ' + L('add_user') + '</button>' + backBtn();
  });
};
A.userEdit = function (id) {
  S.uForm = id ? JSON.parse(JSON.stringify(S.userList.filter(function (u) { return u.user_id === id; })[0])) : { username: '', name: '', role: 'STORE', email: '', alerts: true, active: true, phones: [] };
  go('user');
};
SCREENS.user = function () {
  S.editing = true;
  var u = S.uForm;
  return '<h1>' + (u.user_id ? esc(u.name) : L('add_user')) + '</h1>' +
    '<label class="f">Username (for logging in, no spaces)</label><input id="uf_username" autocapitalize="none" value="' + esc(u.username) + '">' +
    '<label class="f">Full name</label><input id="uf_name" value="' + esc(u.name) + '">' +
    '<label class="f">Role</label><select id="uf_role">' + Object.keys(ROLE_NAMES).map(function (r) { return '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + ROLE_NAMES[r] + '</option>'; }).join('') + '</select>' +
    '<label class="f">Email (for alerts)</label><input id="uf_email" type="email" value="' + esc(u.email) + '">' +
    '<label class="f check"><input type="checkbox" id="uf_alerts"' + (u.alerts ? ' checked' : '') + '><span>Receives the alert emails (liaison member)</span></label>' +
    (u.user_id ? '<label class="f check"><input type="checkbox" id="uf_active"' + (u.active ? ' checked' : '') + '><span>Active (untick to remove this person: their phones are signed out at once)</span></label>' : '') +
    '<button class="btn" data-act="userSave">' + L('save') + '</button>' +
    (u.user_id ? '<button class="btn secondary" data-act="userPin">' + L('reset_pin') + '</button>' +
      (u.phones.length ? '<h2>Phones signed in</h2><div class="list">' + u.phones.map(function (p) {
        return '<div class="item"><div class="grow">' + esc(p.device.slice(0, 60)) + '<div class="sub">last seen ' + fmtTime(p.last_seen) + '</div></div><button class="btn small danger" data-act="signOutPhone" data-arg="' + p.session_id + '">' + L('sign_out_phone') + '</button></div>';
      }).join('') + '</div>' : '') : '') + backBtn('users');
};
A.userSave = function () {
  var u = S.uForm;
  var rec = { user_id: u.user_id, username: $('#uf_username').value.trim().toLowerCase(), name: $('#uf_name').value.trim(), role: $('#uf_role').value,
    email: $('#uf_email').value.trim(), alerts: $('#uf_alerts').checked, active: u.user_id ? $('#uf_active').checked : true };
  return online('saveUser', { user: rec }).then(function (r) {
    if (!r.ok) { toast(r.message, 4000); return; }
    if (r.pin) return showPin(r.user, r.pin);
    toast('Saved'); go('users');
  });
};
function showPin(u, pin) {
  return ask('<h2>PIN for ' + esc(u.name) + '</h2><p>Username: <b>' + esc(u.username) + '</b></p><p class="big-number" style="letter-spacing:6px">' + esc(pin) + '</p>' +
    '<p>Give this PIN to ' + esc(u.name) + ' privately. It is shown only now. They can change it from the menu after logging in.</p>', [{ label: 'Done', value: 'ok' }])
    .then(function () { go('users'); });
}
A.userPin = function () {
  var u = S.uForm;
  return confirmBox('Make a new PIN for ' + esc(u.name) + '? Their old PIN stops working and their phones are signed out.', L('reset_pin')).then(function (ok) {
    if (!ok) return;
    return online('resetPin', { user_id: u.user_id }).then(function (r) { if (r.ok) return showPin(u, r.pin); toast(r.message); });
  });
};
A.signOutPhone = function (sid) {
  return online('signOutPhone', { session_id: sid }).then(function (r) { toast(r.ok ? 'Phone signed out' : r.message); go('users'); });
};
