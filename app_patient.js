// Patient entry (Nadeem): find or add patient -> complaint -> medicines -> save.
'use strict';

var NAME_CANON = { MOHAMMAD: 'MUHAMMAD', MOHAMMED: 'MUHAMMAD', MUHAMMED: 'MUHAMMAD', MOHD: 'MUHAMMAD', MOHAMAD: 'MUHAMMAD',
  MUHAMAD: 'MUHAMMAD', M: 'MUHAMMAD', MD: 'MUHAMMAD', GULAM: 'GHULAM', GHULLAM: 'GHULAM', ALLAH: 'ALLAH', ALAH: 'ALLAH' };
function nameTokens(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean).map(function (w) { return NAME_CANON[w] || w; });
}
function ageFromBirth(bym) {
  if (!bym) return null;
  var p = bym.split('-'), now = new Date();
  var months = (now.getFullYear() - +p[0]) * 12 + (now.getMonth() + 1 - +p[1]);
  if (months < 0) months = 0;
  return months < 24 ? { value: months, unit: 'M' } : { value: Math.floor(months / 12), unit: 'Y' };
}
function birthFromAge(value, unit) {
  var d = new Date();
  var months = unit === 'M' ? num(value) : Math.round(num(value) * 12);
  d.setDate(15);
  d.setMonth(d.getMonth() - months);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
}
function ageText(v, u) { return v === '' || v === undefined || v === null ? '' : v + (u === 'M' ? ' months' : ' years'); }
var REL = ['S/O', 'D/O', 'W/O'];

// --- OPD day -----------------------------------------------------------------------
function currentDay() {
  return kvGet('opd_day').then(function (d) { return d && d.date === todayYmd() ? d : null; });
}

SCREENS.opd = function () {
  return currentDay().then(function (d) {
    if (!d) {
      return '<h1>' + L('start_opd') + '</h1><p>' + fmtYmd(todayYmd()) + '</p><label class="f">' + L('site') + '</label>' +
        (S.data.sites || [{ code: 'MKD', name: 'Makhandi' }, { code: 'AP', name: 'Allahabad Parhiar' }]).map(function (s) {
          return '<button class="btn' + (s.code === 'MKD' ? '' : ' secondary') + '" data-act="startOpd" data-arg="' + s.code + '">' + esc(s.name) + '</button>';
        }).join('');
    }
    S.day = d;
    return dbAll('visits').then(function (vs) {
      var today = vs.filter(function (v) { return v.day_id === d.day_id && v.status !== 'VOID'; });
      var closed = dayStatus(d.day_id) === 'CLOSED';
      return '<h1>' + esc(dayLabel(d.day_id)) + '</h1>' +
        '<p><span class="big-number">' + today.length + '</span> ' + L('patients') + '</p>' +
        (closed ? '<div class="note bad">This day has been closed by the store. New entries will need the chairman\'s approval.</div>' : '') +
        '<label class="f" for="pq">' + L('find_patient') + '</label>' +
        '<input id="pq" data-in="psearch" autocomplete="off" autocapitalize="characters" autofocus>' +
        '<div id="presults" class="list results hidden"></div>' +
        '<button class="btn" data-act="newPatient">＋ ' + L('new_patient') + '</button>' +
        '<div class="row2"><button class="btn secondary" data-act="go" data-arg="today">' + L('todays_patients') + '</button>' +
        '<button class="btn secondary" data-act="finishOpd">' + L('opd_finished') + '</button></div>' +
        '<button class="btn small secondary" data-act="changeSite">' + esc(E('site')) + ': ' + esc(siteName(d.day_id.split('_')[1])) + ' ✎</button>' +
        '<button class="btn small secondary" data-act="go" data-arg="days">' + L('days') + '</button>';
    });
  });
};
A.startOpd = function (site) {
  var d = { date: todayYmd(), day_id: todayYmd() + '_' + site };
  return kvSet('opd_day', d).then(function () { go('opd'); });
};
A.changeSite = function () { return dbDel('kv', 'opd_day').then(function () { go('opd'); }); };

var _searchT = null;
AI.psearch = function (q) {
  clearTimeout(_searchT);
  _searchT = setTimeout(function () { patientSearch(q); }, 120);
};
function patientSearch(q) {
  var box = $('#presults');
  if (!box) return;
  var qt = String(q || '').trim();
  if (qt.length < 2) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  return dbAll('patients').then(function (all) {
    var digits = qt.replace(/\D/g, '');
    var words = nameTokens(qt);
    var hits = all.filter(function (p) {
      if (digits.length >= 3 && (String(p.phone || '').indexOf(digits) >= 0 || String(p.mr).indexOf(digits) >= 0)) return true;
      if (!words.length) return false;
      var toks = p._t || nameTokens(p.name + ' ' + p.guardian);
      return words.every(function (w) { return toks.some(function (t) { return t.indexOf(w) === 0; }); });
    });
    hits.sort(function (a, b) {
      var an = nameTokens(a.name)[0] === words[0] ? 0 : 1, bn = nameTokens(b.name)[0] === words[0] ? 0 : 1;
      return an - bn || String(b.t || '').localeCompare(String(a.t || ''));
    });
    hits = hits.slice(0, 15);
    box.classList.remove('hidden');
    box.innerHTML = hits.length ? hits.map(function (p) {
      var a = ageFromBirth(p.birth_ym);
      return '<button class="item" data-act="pickPatient" data-arg="' + esc(p.mr) + '"><div class="grow"><b>' + esc(p.name) + '</b> ' +
        esc(p.relation || '') + ' ' + esc(p.guardian || '') + '<div class="sub"><span class="mr">MR ' + esc(p.mr) + '</span> · ' +
        (p.gender === 'F' ? 'F' : 'M') + (a ? ' · ' + ageText(a.value, a.unit) : '') + (p.village ? ' · ' + esc(p.village) : '') + (p.phone ? ' · ' + esc(p.phone) : '') +
        '</div></div></button>';
    }).join('') : '<div class="item muted">No match. Tap "New patient".</div>';
  });
}

// --- patient form ------------------------------------------------------------------
A.newPatient = function () {
  var q = ($('#pq') && $('#pq').value || '').toUpperCase();
  S.v = { isNew: true, patient: { mr: '', name: /\d/.test(q) ? '' : q.trim(), relation: 'S/O', guardian: '', gender: '', age_value: '', age_unit: 'Y', village: '', phone: '' } };
  go('patientForm');
};
A.pickPatient = function (mr) {
  return dbGet('patients', mr).then(function (p) {
    var a = ageFromBirth(p.birth_ym) || { value: '', unit: 'Y' };
    S.v = { isNew: false, patient: Object.assign({}, p, { age_value: a.value, age_unit: a.unit }), original: p };
    return startVisit();
  });
};
SCREENS.patientForm = function () {
  S.editing = true;
  var p = S.v.patient;
  return dbAll('patients').then(function (all) {
    var counts = {};
    all.forEach(function (x) { if (x.village) counts[x.village] = (counts[x.village] || 0) + 1; });
    var villages = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 8);
    return '<h1>' + (S.v.isNew ? L('new_patient') : L('edit')) + '</h1>' +
      '<label class="f">' + L('name') + '</label><input id="pf_name" value="' + esc(p.name) + '" autocapitalize="characters" autofocus>' +
      '<div class="choice" style="margin-top:10px">' + REL.map(function (r) {
        return '<button class="' + (p.relation === r ? 'on' : '') + '" data-act="pfRel" data-arg="' + r + '">' + r + '</button>';
      }).join('') + '</div>' +
      '<label class="f">' + L('guardian') + '</label><input id="pf_guardian" value="' + esc(p.guardian) + '" autocapitalize="characters">' +
      '<label class="f">' + L('gender') + '</label><div class="choice">' +
      '<button class="' + (p.gender === 'M' ? 'on' : '') + '" data-act="pfGender" data-arg="M">' + L('male') + '</button>' +
      '<button class="' + (p.gender === 'F' ? 'on' : '') + '" data-act="pfGender" data-arg="F">' + L('female') + '</button></div>' +
      '<label class="f">' + L('age') + '</label><div class="row2"><input id="pf_age" inputmode="numeric" pattern="[0-9]*" value="' + esc(p.age_value) + '">' +
      '<div class="choice"><button class="' + (p.age_unit !== 'M' ? 'on' : '') + '" data-act="pfUnit" data-arg="Y">' + L('years') + '</button>' +
      '<button class="' + (p.age_unit === 'M' ? 'on' : '') + '" data-act="pfUnit" data-arg="M">' + L('months') + '</button></div></div>' +
      '<label class="f">' + L('village') + '</label><input id="pf_village" value="' + esc(p.village) + '" autocapitalize="characters">' +
      (villages.length ? '<div>' + villages.map(function (v) { return '<button class="btn small secondary" data-act="pfVillage" data-arg="' + esc(v) + '">' + esc(v) + '</button>'; }).join('') + '</div>' : '') +
      '<label class="f">' + L('phone') + '</label><input id="pf_phone" inputmode="tel" value="' + esc(p.phone) + '">' +
      '<div class="sticky-bottom"><button class="btn" data-act="pfNext">' + L('next') + ' →</button></div>' + backBtn('opd');
  });
};
function readPatientForm() {
  var p = S.v.patient;
  p.name = $('#pf_name').value.trim().toUpperCase();
  p.guardian = $('#pf_guardian').value.trim().toUpperCase();
  p.age_value = $('#pf_age').value.trim();
  p.village = $('#pf_village').value.trim().toUpperCase();
  p.phone = $('#pf_phone').value.replace(/[^0-9+]/g, '');
}
function setOn(btn) { $$('[data-act="' + btn.getAttribute('data-act') + '"]').forEach(function (b) { b.classList.toggle('on', b === btn); }); }
A.pfRel = function (r, b) { S.v.patient.relation = r; setOn(b); };
A.pfGender = function (g, b) {
  S.v.patient.gender = g; setOn(b);
  if (g === 'F' && S.v.patient.relation === 'S/O') { S.v.patient.relation = 'D/O'; setOn($('[data-act="pfRel"][data-arg="D/O"]')); }
  if (g === 'M' && S.v.patient.relation !== 'S/O') { S.v.patient.relation = 'S/O'; setOn($('[data-act="pfRel"][data-arg="S/O"]')); }
};
A.pfUnit = function (u, b) { S.v.patient.age_unit = u; setOn(b); };
A.pfVillage = function (v) { $('#pf_village').value = v; };
A.pfNext = function () {
  readPatientForm();
  var p = S.v.patient;
  if (!p.name) return toast('Write the patient name');
  if (!p.gender) return toast('Choose male or female');
  if (p.age_value === '' || !(num(p.age_value) >= 0)) return toast('Write the age');
  if (p.age_unit === 'Y' && num(p.age_value) > 120) return toast('Age looks wrong');
  if (p.age_unit === 'M' && num(p.age_value) > 36) return toast('For more than 36 months use years');
  if (S.v.backToVisit) {
    S.v.backToVisit = false;
    S.v.visit.age_value = num(p.age_value); S.v.visit.age_unit = p.age_unit; S.v.visit.gender = p.gender;
    go('visit');
    return;
  }
  if (!S.v.isNew) return startVisit();
  // same name and father/husband already registered?
  return dbAll('patients').then(function (all) {
    var n = nameTokens(p.name).join(' '), g = nameTokens(p.guardian).join(' ');
    var same = all.filter(function (x) { return nameTokens(x.name).join(' ') === n && (!g || nameTokens(x.guardian).join(' ') === g); });
    if (!same.length) return takeMr().then(function (mr) { p.mr = mr; return startVisit(); });
    return ask('<h2>Already registered?</h2><div class="list">' + same.slice(0, 5).map(function (x) {
      var a = ageFromBirth(x.birth_ym);
      return '<button class="item" data-act="modalAnswer" data-arg="' + esc(x.mr) + '"><div class="grow"><b>' + esc(x.name) + '</b> ' + esc(x.relation) + ' ' + esc(x.guardian) +
        '<div class="sub">MR ' + esc(x.mr) + (a ? ' · ' + ageText(a.value, a.unit) : '') + ' · ' + esc(x.village || '') + '</div></div></button>';
    }).join('') + '</div><p>Tap the patient if it is the same person.</p>', [{ label: 'No, this is a new patient', value: 'new', cls: 'secondary' }])
      .then(function (ans) {
        if (ans === 'new') return takeMr().then(function (mr) { p.mr = mr; return startVisit(); });
        return A.pickPatient(ans);
      });
  });
};

// --- MR numbers ----------------------------------------------------------------------
function ensureMrPool() {
  return kvGet('mr_pool', []).then(function (pool) {
    var yymm = todayYmd().slice(2, 4) + todayYmd().slice(5, 7);
    pool = pool.filter(function (n) { return String(n).slice(0, 4) === yymm; });
    if (pool.length >= 15) return kvSet('mr_pool', pool);
    return online('reserveMr', { count: 40 }).then(function (r) {
      if (!r.ok) return kvSet('mr_pool', pool);
      for (var n = r.from; n <= r.to; n++) pool.push(n);
      return kvSet('mr_pool', pool);
    }, function () { return kvSet('mr_pool', pool); });
  });
}
function takeMr() {
  return kvGet('mr_pool', []).then(function (pool) {
    var yymm = todayYmd().slice(2, 4) + todayYmd().slice(5, 7);
    var fresh = pool.filter(function (n) { return String(n).slice(0, 4) === yymm; });
    var mr = fresh.shift() || pool.shift();
    if (mr) return kvSet('mr_pool', fresh.length ? fresh : pool).then(function () { ensureMrPool(); return String(mr); });
    // No reserved numbers and no signal: use this month's emergency range 9000-9999.
    return kvGet('mr_fallback', 0).then(function (k) {
      k = (k || 0) + 1;
      return kvSet('mr_fallback', k).then(function () { return String(Number(yymm) * 10000 + 9000 + (k % 1000)); });
    });
  });
}

// --- visit form -----------------------------------------------------------------------
function startVisit(existing) {
  if (existing) {
    S.v.visit = JSON.parse(JSON.stringify(existing));
  } else {
    var p = S.v.patient;
    S.v.visit = { visit_id: newId('V'), day_id: S.day.day_id, mr: p.mr, age_value: num(p.age_value), age_unit: p.age_unit || 'Y',
      gender: p.gender, complaint: '', complaint_note: '', sugar: '', sugar_type: 'RANDOM', lines: [] };
  }
  return dbAll('visits').then(function (vs) {
    S.v.dayVisits = vs.filter(function (v) { return v.day_id === S.v.visit.day_id && v.status !== 'VOID' && v.visit_id !== S.v.visit.visit_id; });
    S.v.last = vs.filter(function (v) { return v.mr === S.v.visit.mr && v.status !== 'VOID' && v.visit_id !== S.v.visit.visit_id && v.lines && v.lines.length; })
      .sort(function (a, b) { return a.device_time < b.device_time ? 1 : -1; })[0] || null;
    go('visit');
  });
}

SCREENS.visit = function () {
  S.editing = true;
  var v = S.v.visit, p = S.v.patient;
  var cs = (S.data.complaints || []).length ? S.data.complaints : Object.keys(COMPLAINT_SD).map(function (c) { return { code: c, label: c }; });
  return '<div class="list"><div class="item"><div class="grow"><b>' + esc(p.name) + '</b> ' + esc(p.relation || '') + ' ' + esc(p.guardian || '') +
    '<div class="sub"><span class="mr">MR ' + esc(v.mr) + '</span> · ' + (v.gender === 'F' ? 'Female' : 'Male') + ' · ' + ageText(v.age_value, v.age_unit) +
    (p.village ? ' · ' + esc(p.village) : '') + '</div></div><button class="btn small secondary" data-act="editPatient">✎</button></div></div>' +
    (S.v.existing ? '<div class="note">Changing a saved visit.</div>' : '') +
    '<label class="f">' + L('complaint') + '</label><div class="complaints">' + cs.map(function (c) {
      return '<button class="' + (v.complaint === c.code ? 'on' : '') + '" data-act="pickComplaint" data-arg="' + c.code + '"><span class="en">' + esc(c.label) +
        '</span><span class="sd" lang="sd" dir="rtl">' + esc(COMPLAINT_SD[c.code] || '') + '</span></button>';
    }).join('') + '</div>' +
    '<div id="noteBox" class="' + (v.complaint === 'OTHER' ? '' : 'hidden') + '"><label class="f">' + L('note') + '</label><input id="cnote" data-in="cnote" value="' + esc(v.complaint_note) + '"></div>' +
    '<label class="f">' + L('medicines_given') + '</label>' +
    (S.v.last && !v.lines.length ? '<button class="btn small secondary" data-act="sameAsLast">↺ ' + esc(E('same_as_last')) + ': ' + esc(S.v.last.lines.map(function (l) { return med(l.med_id).name; }).join(', ').slice(0, 60)) + '</button>' : '') +
    '<input id="ms" data-in="msearch" placeholder="' + esc(E('add_medicine')) + '" autocomplete="off" autocapitalize="characters">' +
    '<div id="mresults" class="list results hidden"></div>' +
    '<div id="lines"></div>' +
    '<div id="sugarBox"></div>' +
    '<div class="sticky-bottom"><button class="btn" data-act="saveVisit">✓ ' + L('save') + '</button></div>' +
    (S.v.existing ? '<button class="btn danger" data-act="voidVisit">' + L('cancel_entry') + '</button>' : '') +
    '<button class="btn secondary" data-act="leaveVisit">' + L('back') + '</button>';
};
AFTER.visit = function () { drawLines(); };

A.editPatient = function () {
  var v = S.v.visit;
  S.v.patient.age_value = v.age_value; S.v.patient.age_unit = v.age_unit;
  S.v.backToVisit = true;
  go('patientForm');
};
A.pickComplaint = function (c, b) {
  S.v.visit.complaint = c; setOn(b);
  $('#noteBox').classList.toggle('hidden', c !== 'OTHER');
  if (c === 'OTHER') $('#cnote').focus(); else { var ms = $('#ms'); if (ms && !S.v.visit.lines.length) ms.focus(); }
};
AI.cnote = function (v) { S.v.visit.complaint_note = v; };
AI.msearch = function (q) {
  var box = $('#mresults');
  var hits = medSearch(q, 8);
  if (!String(q).trim()) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  box.innerHTML = hits.length ? hits.map(function (m) {
    return '<button class="item" data-act="addLine" data-arg="' + m.med_id + '"><div class="grow"><b>' + esc(m.name) + '</b><div class="sub">' + esc(m.form || '') + ' · ' + esc(m.unit || '') + '</div></div></button>';
  }).join('') : '<div class="item muted">No medicine found</div>';
};
A.addLine = function (id) {
  var m = med(id);
  var existing = S.v.visit.lines.filter(function (l) { return l.med_id === id; })[0];
  if (!existing) S.v.visit.lines.push({ line_id: newId('VL'), med_id: id, qty: num(m.std_3day_qty) || 1, override: false });
  $('#ms').value = '';
  $('#mresults').classList.add('hidden');
  drawLines();
  $('#ms').focus();
};
A.sameAsLast = function () {
  S.v.visit.lines = S.v.last.lines.map(function (l) { return { line_id: newId('VL'), med_id: l.med_id, qty: l.qty, override: false }; });
  drawLines();
};
A.qtyStep = function (arg) {
  var a = arg.split('|');
  var l = S.v.visit.lines[+a[0]];
  l.qty = Math.max(1, num(l.qty) + Number(a[1]));
  drawLines();
};
AI.qtyIn = function (val, el) {
  var l = S.v.visit.lines[+el.getAttribute('data-i')];
  l.qty = Math.max(0, Math.floor(num(val)));
  drawWarnings();
};
A.removeLine = function (i) { S.v.visit.lines.splice(+i, 1); drawLines(); };
A.overrideLine = function (i, el) { S.v.visit.lines[+i].override = !S.v.visit.lines[+i].override; drawLines(); };
AI.sugar = function (v) { S.v.visit.sugar = v; };
A.sugarType = function (t, b) { S.v.visit.sugar_type = t; setOn(b); };

function leftToday(medId) {
  var iss = S.data.day_issues && S.data.day_issues[S.v.visit.day_id];
  if (!iss || iss[medId] === undefined) return null;
  var used = 0;
  S.v.dayVisits.forEach(function (v) { (v.lines || []).forEach(function (l) { if (l.med_id === medId) used += num(l.qty); }); });
  return iss[medId] - used;
}
function lineWarn(l) {
  var m = med(l.med_id), w = [];
  if (num(m.std_3day_qty) && num(l.qty) > num(m.std_3day_qty)) w.push({ cls: 'warn', text: E('over3') + ' (' + m.std_3day_qty + ')' });
  var left = leftToday(l.med_id);
  if (left !== null && num(l.qty) > left) w.push({ cls: 'bad', text: E('not_enough') + ': ' + Math.max(left, 0) + ' left', needOverride: true });
  return w;
}
function drawLines() {
  var box = $('#lines');
  if (!box) return;
  var v = S.v.visit;
  box.innerHTML = v.lines.length ? '<div class="list">' + v.lines.map(function (l, i) {
    var m = med(l.med_id);
    return '<div class="item" id="line' + i + '"><div class="grow"><b>' + esc(m.name) + '</b><div class="sub">' + esc(m.unit || '') + '</div><div class="warns"></div></div>' +
      '<div class="qty"><button data-act="qtyStep" data-arg="' + i + '|-1">−</button><input data-in="qtyIn" data-i="' + i + '" inputmode="numeric" pattern="[0-9]*" value="' + l.qty + '">' +
      '<button data-act="qtyStep" data-arg="' + i + '|1">+</button></div><button class="x" data-act="removeLine" data-arg="' + i + '" aria-label="Remove">×</button></div>';
  }).join('') + '</div>' : '<p class="muted">No medicines yet.</p>';
  drawWarnings();
  var insulin = v.lines.some(function (l) { return med(l.med_id).insulin; });
  var sb = $('#sugarBox');
  sb.innerHTML = insulin ? '<label class="f">' + L('sugar_reading') + '</label><div class="row2"><input id="sugar" data-in="sugar" inputmode="numeric" pattern="[0-9]*" value="' + esc(v.sugar) + '">' +
    '<div class="choice"><button class="' + (v.sugar_type !== 'FASTING' ? 'on' : '') + '" data-act="sugarType" data-arg="RANDOM">' + L('random') + '</button>' +
    '<button class="' + (v.sugar_type === 'FASTING' ? 'on' : '') + '" data-act="sugarType" data-arg="FASTING">' + L('fasting') + '</button></div></div>' : '';
}
function drawWarnings() {
  S.v.visit.lines.forEach(function (l, i) {
    var el = $('#line' + i);
    if (!el) return;
    var w = lineWarn(l);
    el.className = 'item' + (w.some(function (x) { return x.cls === 'bad'; }) ? ' bad' : (w.length ? ' warn' : ''));
    el.querySelector('.warns').innerHTML = w.map(function (x) { return '<span class="tag ' + x.cls + '">' + esc(x.text) + '</span>'; }).join('') +
      (w.some(function (x) { return x.needOverride; }) ? '<label style="display:block;margin-top:4px"><input type="checkbox" style="width:auto;min-height:0" data-act="overrideLine" data-arg="' + i + '"' + (l.override ? ' checked' : '') + '> ' + esc(E('give_anyway')) + '</label>' : '');
  });
}

A.saveVisit = function () {
  var v = S.v.visit, p = S.v.patient;
  if (!v.complaint) return toast('Choose the main complaint');
  if (v.complaint === 'OTHER' && !String(v.complaint_note).trim()) return toast('Write a short note for "Other"');
  v.lines = v.lines.filter(function (l) { return num(l.qty) > 0; });
  var insulin = v.lines.some(function (l) { return med(l.med_id).insulin; });
  if (insulin && !(num(v.sugar) > 0)) return toast('Insulin needs a sugar reading');
  if (!insulin) v.sugar = '';
  var blocked = v.lines.filter(function (l) { return lineWarn(l).some(function (w) { return w.needOverride; }) && !l.override; });
  if (blocked.length) return toast('More than issued today: tick "Give anyway" or lower the quantity', 4000);
  v.lines.forEach(function (l) { l.override = !!l.override && lineWarn(l).some(function (w) { return w.needOverride; }); });
  v.device_time = v.device_time || localIso();
  v.status = 'ACTIVE';
  var jobs = [];
  var pat = { mr: v.mr, name: p.name, relation: p.relation, guardian: p.guardian, gender: v.gender,
    birth_ym: birthFromAge(v.age_value, v.age_unit), phone: p.phone || '', village: p.village || '', first_day_id: v.day_id };
  var orig = S.v.original;
  var changed = S.v.isNew || !orig || ['name', 'relation', 'guardian', 'gender', 'phone', 'village'].some(function (k) { return String(orig[k] || '') !== String(pat[k] || ''); }) ||
    (orig.birth_ym && Math.abs(monthsBetween(orig.birth_ym, pat.birth_ym)) > 11);
  if (!S.v.isNew && orig && !changed) pat.birth_ym = orig.birth_ym;
  if (changed) {
    if (!S.v.isNew && orig) { pat.first_day_id = orig.first_day_id || ''; if (Math.abs(monthsBetween(orig.birth_ym, pat.birth_ym)) <= 11) pat.birth_ym = orig.birth_ym; }
    var local = Object.assign({}, pat, { local: true, t: localIso() });
    pat.device_time = localIso();
    jobs.push(dbPut('patients', local), queue({ type: 'savePatient', patient: pat }, 'pat:' + pat.mr));
  }
  var send = { visit_id: v.visit_id, day_id: v.day_id, mr: v.mr, age_value: num(v.age_value), age_unit: v.age_unit, gender: v.gender,
    complaint: v.complaint, complaint_note: v.complaint === 'OTHER' ? v.complaint_note : '', sugar: v.sugar === '' ? '' : num(v.sugar),
    sugar_type: v.sugar === '' ? '' : v.sugar_type, device_time: v.device_time,
    lines: v.lines.map(function (l) { return { line_id: l.line_id, med_id: l.med_id, qty: num(l.qty), override: !!l.override }; }) };
  if (S.v.existing) send.edit_reason = 'changed by ' + S.user.username;
  var rec = Object.assign({}, send, { status: 'ACTIVE', name: p.name, relation: p.relation, guardian: p.guardian });
  jobs.push(dbPut('visits', rec));
  return Promise.all(jobs).then(function () { return queue({ type: 'saveVisit', visit: send }, 'visit:' + v.visit_id); }).then(function () {
    toast('✓ ' + E('saved') + ': MR ' + v.mr, 2500);
    S.v = null;
    go('opd');
  });
};
function monthsBetween(a, b) {
  if (!a || !b) return 0;
  var x = a.split('-'), y = b.split('-');
  return (+y[0] - +x[0]) * 12 + (+y[1] - +x[1]);
}
A.leaveVisit = function () {
  if (!S.v || (!S.v.visit.lines.length && !S.v.visit.complaint)) { go('opd'); return; }
  return confirmBox('Leave without saving this patient?', 'Leave').then(function (ok) { if (ok) go('opd'); });
};
A.voidVisit = function () {
  return askText('Why cancel this visit?', 'e.g. entered twice', E('cancel_entry'), true).then(function (reason) {
    if (reason === null) return;
    var v = S.v.visit;
    return dbPut('visits', Object.assign({}, v, { status: 'VOID' })).then(function () {
      return queue({ type: 'saveVisit', visit: { visit_id: v.visit_id, day_id: v.day_id, void: true, edit_reason: reason } }, 'visit:' + v.visit_id);
    }).then(function () { toast('Visit cancelled'); go('today'); });
  });
};

// --- today's patients and OPD finished -------------------------------------------------
SCREENS.today = function () {
  return currentDay().then(function (d) {
    if (!d) return SCREENS.opd();
    return dbAll('visits').then(function (vs) {
      var list = vs.filter(function (v) { return v.day_id === d.day_id; }).sort(function (a, b) { return a.device_time < b.device_time ? 1 : -1; });
      var active = list.filter(function (v) { return v.status !== 'VOID'; });
      var closed = dayStatus(d.day_id) === 'CLOSED';
      return '<h1>' + L('todays_patients') + ' (' + active.length + ')</h1>' +
        (closed ? '<div class="note">This day is closed. To change a visit, open it from OPD days and tap Request correction.</div>' : '') +
        '<div class="list">' + (list.map(function (v) {
          var cl = (S.data.complaints || []).filter(function (c) { return c.code === v.complaint; })[0];
          return '<button class="item' + (v.status === 'VOID' ? ' muted' : '') + '" data-act="openVisit" data-arg="' + v.visit_id + '"' + (closed || v.status === 'VOID' ? ' disabled' : '') + '>' +
            '<div class="grow"><b>' + esc(v.name || '') + '</b> <span class="mr">MR ' + esc(v.mr) + '</span>' + (v.status === 'VOID' ? ' <span class="tag grey">cancelled</span>' : '') +
            '<div class="sub">' + esc(cl ? cl.label : v.complaint) + ' · ' + (v.lines || []).map(function (l) { return esc(med(l.med_id).name) + ' ×' + l.qty; }).join(', ') + '</div></div></button>';
        }).join('') || '<div class="item muted">No patients yet</div>') + '</div>' + backBtn('opd');
    });
  });
};
A.openVisit = function (id) {
  return Promise.all([dbGet('visits', id)]).then(function (r) {
    var v = r[0];
    return dbGet('patients', v.mr).then(function (p) {
      p = p || { mr: v.mr, name: v.name, relation: v.relation, guardian: v.guardian, gender: v.gender };
      S.v = { isNew: false, existing: true, patient: Object.assign({}, p, { age_value: v.age_value, age_unit: v.age_unit }), original: p };
      return currentDay().then(function (d) { S.day = d; return startVisit(v); });
    });
  });
};
A.finishOpd = function () {
  return currentDay().then(function (d) {
    return dbAll('visits').then(function (vs) {
      var n = vs.filter(function (v) { return v.day_id === d.day_id && v.status !== 'VOID'; }).length;
      return confirmBox('<b>' + n + '</b> patients today at ' + esc(dayLabel(d.day_id)) + '.<br>Tap OK when the last patient has been entered. The store can then close the day.', 'OK: ' + E('opd_finished'))
        .then(function (ok) {
          if (!ok) return;
          return queue({ type: 'finishOpd', day_id: d.day_id, count: n, device_time: localIso() }, 'finish:' + d.day_id).then(function () {
            return refresh(true);
          }).then(function (r) {
            return outboxStatus(S.user.user_id).then(function (st) {
              toast(st.pending ? n + ' patients saved. ' + st.pending + ' still waiting for signal; they will be sent automatically.' : n + ' patients: all sent ✓', 6000);
            });
          });
        });
    });
  });
};
