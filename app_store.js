// Store screens (Tariq and Ali): opening stock, deliveries, daily issue, returns and close day, medicines list.
'use strict';

function slipEditable(s) {
  if (!s || s.status === 'VOID') return false;
  if (s.entered_by && s.entered_by !== S.user.username) return false;
  if (s.type === 'ISSUE' || s.type === 'RETURN') return dayStatus(s.day_id) !== 'CLOSED';
  return String(s.device_time || '').slice(0, 10) === todayYmd();
}
function mySlips(type) {
  return dbAll('slips').then(function (all) {
    return all.filter(function (s) { return s.type === type && s.status !== 'VOID' && (!s.entered_by || s.entered_by === S.user.username); })
      .sort(function (a, b) { return a.device_time < b.device_time ? 1 : -1; });
  });
}
function saveSlipLocal(slip, msg) {
  slip.device_time = slip.device_time || localIso();
  slip.entered_by = S.user.username;
  slip.status = slip.status || 'ACTIVE';
  var send = { slip_id: slip.slip_id, type: slip.type, day_id: slip.day_id || '', challan_no: slip.challan_no || '', note: slip.note || '',
    photo_upload_id: slip.photo_upload_id || '', device_time: slip.device_time, void: slip.status === 'VOID',
    lines: (slip.lines || []).map(function (l) {
      return { line_id: l.line_id, med_id: l.med_id, qty: num(l.qty), boxes: l.boxes === '' || l.boxes === undefined ? '' : num(l.boxes),
        batch: l.batch || '', expiry: l.expiry || '', override: !!l.override, override_reason: l.override_reason || '' };
    }) };
  return dbPut('slips', slip).then(function () { return queue({ type: 'saveSlip', slip: send }, 'slip:' + slip.slip_id); })
    .then(function () { toast('✓ ' + (msg || E('saved'))); });
}
/** Store balance at the last download, adding back this slip's own lines that were already counted. */
function available(medId, slip) {
  var b = (S.data.balances || {})[medId];
  if (b === undefined) b = 0;
  var synced = (S.data.my_slips || []).filter(function (s) { return s.slip_id === slip.slip_id; })[0];
  if (synced && synced.type === 'ISSUE') synced.lines.forEach(function (l) { if (l.med_id === medId) b += num(l.qty); });
  return b;
}
function medPicker(inputName, resultsId) {
  return '<input id="' + inputName + '" data-in="' + inputName + '" placeholder="' + esc(E('add_medicine')) + '" autocomplete="off" autocapitalize="characters">' +
    '<div id="' + resultsId + '" class="list results hidden"></div>';
}
function showMedResults(q, resultsId, act) {
  var box = $('#' + resultsId);
  if (!String(q).trim()) { box.classList.add('hidden'); return; }
  var hits = medSearch(q, 8);
  box.classList.remove('hidden');
  box.innerHTML = hits.length ? hits.map(function (m) {
    return '<button class="item" data-act="' + act + '" data-arg="' + m.med_id + '"><div class="grow"><b>' + esc(m.name) + '</b><div class="sub">' +
      esc(m.unit || '') + (m.units_per_box ? ' · ' + m.units_per_box + ' per box' : '') + '</div></div></button>';
  }).join('') : '<div class="item muted">No medicine found</div>';
}

// --- opening stock -----------------------------------------------------------------
SCREENS.opening = function () {
  S.editing = true;
  S.form = S.form && S.form.type === 'OPENING' ? S.form : { type: 'OPENING', values: {}, filter: '' };
  return mySlips('OPENING').then(function (slips) {
    var saved = {};
    slips.forEach(function (s) { s.lines.forEach(function (l) { saved[l.med_id] = (saved[l.med_id] || 0) + num(l.qty); }); });
    S.form.saved = saved;
    return '<h1>' + L('opening') + '</h1><div class="note">Count every medicine in the main store and write the number of <b>units</b> ' +
      '(tablets, bottles, vials…). You can save part of the list and continue later. Leave blank what you have not counted yet.</div>' +
      '<input data-in="ofilter" placeholder="' + esc(E('type_letters')) + '" autocapitalize="characters">' +
      '<table class="t" id="otable"></table>' +
      '<div class="sticky-bottom"><button class="btn" data-act="saveOpening">' + L('save') + '</button></div>' + backBtn();
  });
};
AFTER.opening = function () { drawOpening(); };
function drawOpening() {
  var f = S.form.filter;
  var list = f ? medSearch(f, 200) : meds().filter(function (m) { return m.active; });
  $('#otable').className = 't compact';
  $('#otable').innerHTML = '<tr><th>Medicine</th><th>Saved</th><th>Counted</th></tr>' + list.map(function (m) {
    return '<tr><td>' + esc(m.name) + '<div class="muted">' + esc(m.unit) + '</div></td><td>' + (S.form.saved[m.med_id] !== undefined ? S.form.saved[m.med_id] : '') + '</td>' +
      '<td><input inputmode="numeric" pattern="[0-9]*" data-in="oqty" data-med="' + m.med_id + '" value="' + esc(S.form.values[m.med_id] === undefined ? '' : S.form.values[m.med_id]) + '"></td></tr>';
  }).join('');
}
AI.ofilter = function (v) { S.form.filter = v; drawOpening(); };
AI.oqty = function (v, el) { var id = el.getAttribute('data-med'); if (v === '') delete S.form.values[id]; else S.form.values[id] = Math.max(0, Math.floor(num(v))); };
A.saveOpening = function () {
  var ids = Object.keys(S.form.values);
  if (!ids.length) return toast('Nothing written yet');
  var again = ids.filter(function (id) { return S.form.saved[id] !== undefined; });
  var p = again.length ? confirmBox(again.length + ' medicines were already counted. The new numbers will be <b>added</b> to the saved ones. Continue?', 'Add') : Promise.resolve(true);
  return p.then(function (ok) {
    if (!ok) return;
    var slip = { slip_id: newId('SL'), type: 'OPENING', lines: ids.map(function (id) { return { line_id: newId('LN'), med_id: id, qty: S.form.values[id] }; }) };
    return saveSlipLocal(slip, ids.length + ' medicines saved').then(function () { S.form = null; go('opening'); });
  });
};

// --- deliveries -------------------------------------------------------------------
SCREENS.deliveries = function () {
  return mySlips('DELIVERY').then(function (slips) {
    return '<h1>' + L('delivery') + '</h1><button class="btn" data-act="newDelivery">＋ New delivery</button>' +
      (slips.length ? '<h2>My deliveries</h2><div class="list">' + slips.map(function (s) {
        var units = s.lines.reduce(function (a, l) { return a + num(l.qty); }, 0);
        return '<button class="item" data-act="openDelivery" data-arg="' + s.slip_id + '"><div class="grow"><b>Challan ' + esc(s.challan_no) + '</b>' +
          '<div class="sub">' + fmtTime(s.device_time) + ' · ' + s.lines.length + ' medicines · ' + units + ' units</div></div>' +
          (slipEditable(s) ? '<span class="tag ok">can change today</span>' : '<span class="tag grey">locked</span>') + '</button>';
      }).join('') + '</div>' : '') + backBtn();
  });
};
A.newDelivery = function () {
  S.form = { slip_id: newId('SL'), type: 'DELIVERY', challan_no: '', lines: [], photo_upload_id: '', isNew: true };
  go('delivery');
};
A.openDelivery = function (id) {
  return dbGet('slips', id).then(function (s) {
    S.form = JSON.parse(JSON.stringify(s));
    S.form.readOnly = !slipEditable(s);
    go('delivery');
  });
};
SCREENS.delivery = function () {
  S.editing = true;
  var f = S.form;
  var ro = f.readOnly;
  return '<h1>' + L('delivery') + '</h1>' + (ro ? '<div class="note">This delivery is locked. To change it, use OPD days → Request correction, or ask the chairman.</div>' : '') +
    '<label class="f">' + L('challan_no') + '</label><input id="dc" data-in="dChallan" value="' + esc(f.challan_no) + '"' + (ro ? ' disabled' : '') + '>' +
    '<label class="f">' + L('challan_photo') + '</label>' +
    (ro ? '' : '<input type="file" accept="image/*" capture="environment" data-change="dPhoto">') +
    '<div id="dphoto">' + (f.photo_upload_id ? '<span class="tag ok">Photo attached</span>' : '<span class="tag warn">No photo yet</span>') + '</div>' +
    '<label class="f">Medicines received</label>' + (ro ? '' : medPicker('dsearch', 'dresults')) +
    '<div id="dlines"></div>' +
    '<h2>' + L('compare_demand') + '</h2><div id="dcompare"></div>' +
    (ro ? '' : '<div class="sticky-bottom"><button class="btn" data-act="saveDelivery">' + L('save') + '</button></div>') +
    (!ro && !f.isNew ? '<button class="btn danger" data-act="voidSlip">' + L('cancel_entry') + '</button>' : '') + backBtn('deliveries');
};
AFTER.delivery = function () { drawDeliveryLines(); };
AI.dChallan = function (v) { S.form.challan_no = v.trim(); };
AI.dsearch = function (q) { showMedResults(q, 'dresults', 'dAdd'); };
A.dAdd = function (id) {
  S.form.lines.push({ line_id: newId('LN'), med_id: id, boxes: '', qty: '', batch: '', expiry: '' });
  $('#dsearch').value = ''; $('#dresults').classList.add('hidden');
  drawDeliveryLines();
  var inputs = $$('#dlines input[data-f="boxes"]');
  if (inputs.length) inputs[inputs.length - 1].focus();
};
function drawDeliveryLines() {
  var f = S.form, ro = f.readOnly;
  $('#dlines').innerHTML = f.lines.length ? '<div class="list">' + f.lines.map(function (l, i) {
    var m = med(l.med_id), upb = num(m.units_per_box);
    return '<div class="item" style="display:block"><div style="display:flex;gap:8px"><b class="grow">' + esc(m.name) + '</b>' +
      (ro ? '' : '<button class="x" data-act="dRemove" data-arg="' + i + '">×</button>') + '</div>' +
      '<div class="row3"><div><label class="muted">' + esc(E('boxes')) + '</label><input data-in="dLine" data-i="' + i + '" data-f="boxes" inputmode="numeric" value="' + esc(l.boxes) + '"' + (ro ? ' disabled' : '') + '></div>' +
      '<div><label class="muted">' + esc(E('units')) + (upb ? ' (' + upb + '/box)' : ' (pack size unknown)') + '</label><input data-in="dLine" data-i="' + i + '" data-f="qty" inputmode="numeric" value="' + esc(l.qty) + '"' + (ro ? ' disabled' : '') + '></div>' +
      '<div><label class="muted">' + esc(E('expiry')) + '</label><input type="month" data-in="dLine" data-i="' + i + '" data-f="expiry" value="' + esc(l.expiry) + '"' + (ro ? ' disabled' : '') + '></div></div>' +
      '<label class="muted">' + esc(E('batch')) + '</label><input data-in="dLine" data-i="' + i + '" data-f="batch" value="' + esc(l.batch) + '"' + (ro ? ' disabled' : '') + '></div>';
  }).join('') + '</div>' : '<p class="muted">No medicines added yet.</p>';
  drawCompare();
}
AI.dLine = function (v, el) {
  var l = S.form.lines[+el.getAttribute('data-i')], fld = el.getAttribute('data-f');
  l[fld] = fld === 'batch' || fld === 'expiry' ? v.trim() : v.replace(/\D/g, '');
  if (fld === 'boxes') {
    var upb = num(med(l.med_id).units_per_box);
    if (upb && l.boxes !== '') {
      l.qty = String(num(l.boxes) * upb);
      var q = $('#dlines input[data-i="' + el.getAttribute('data-i') + '"][data-f="qty"]');
      if (q) q.value = l.qty;
    }
  }
  drawCompare();
};
A.dRemove = function (i) { S.form.lines.splice(+i, 1); drawDeliveryLines(); };
function drawCompare() {
  var dem = (S.data.demand && S.data.demand.lines) || {};
  var got = {};
  S.form.lines.forEach(function (l) { got[l.med_id] = (got[l.med_id] || 0) + num(l.qty); });
  var ids = Object.keys(dem).concat(Object.keys(got)).filter(function (x, i, a) { return a.indexOf(x) === i; });
  var rows = ids.map(function (id) { var m = med(id); return { m: m, want: dem[id] || 0, got: got[id] || 0 }; })
    .filter(function (r) { return r.want || r.got; })
    .sort(function (a, b) { return (b.m.must_full - a.m.must_full) || ((a.got - a.want) - (b.got - b.want)); });
  var short = rows.filter(function (r) { return r.got < r.want; });
  $('#dcompare').innerHTML = '<p class="muted">Demand list: ' + esc(S.data.demand ? S.data.demand.demand_id : 'none') + '. ' +
    short.length + ' items received less than demanded.</p><table class="t"><tr><th>Medicine</th><th>Demanded</th><th>Received</th><th>Short</th></tr>' +
    rows.map(function (r) {
      var sh = r.want - r.got;
      return '<tr class="' + (sh > 0 && (r.m.must_full || r.got === 0) ? 'bad' : '') + '"><td>' + esc(r.m.name) + (r.m.must_full ? ' <span class="tag bad">must supply</span>' : '') +
        '</td><td>' + r.want + '</td><td>' + r.got + '</td><td>' + (sh > 0 ? sh : '') + '</td></tr>';
    }).join('') + '</table>';
}
AI.dPhoto = function (v, el) {
  var file = el.files && el.files[0];
  if (!file) return;
  toast('Preparing photo…');
  return compressImage(file, 1600, 0.7).then(function (b64) {
    var id = S.form.photo_upload_id || newId('UP');
    S.form.photo_upload_id = id;
    return dbPut('uploads', { upload_id: id, data: b64, mime: 'image/jpeg', name: 'challan-' + (S.form.challan_no || id) + '.jpg', user_id: S.user.user_id, done: [] })
      .then(function () {
        $('#dphoto').innerHTML = '<span class="tag ok">Photo attached (' + Math.round(b64.length * 0.75 / 1024) + ' KB)</span><img class="challan" src="data:image/jpeg;base64,' + b64 + '">';
      });
  });
};
function compressImage(file, maxSide, quality) {
  return new Promise(function (resolve, reject) {
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      var sc = Math.min(1, maxSide / Math.max(img.width, img.height));
      var c = document.createElement('canvas');
      c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality).split(',')[1]);
    };
    img.onerror = function () { reject(new Error('Could not read the photo')); };
    img.src = url;
  });
}
A.saveDelivery = function () {
  var f = S.form;
  if (!f.challan_no) return toast('Write the challan number');
  if (!f.lines.length) return toast('Add the medicines received');
  var bad = f.lines.filter(function (l) { return !(num(l.qty) > 0); });
  if (bad.length) return toast('Write the units for ' + med(bad[0].med_id).name);
  var p = f.photo_upload_id ? Promise.resolve(true) : confirmBox('No challan photo. Save anyway? (You can add the photo later today.)', 'Save');
  return p.then(function (ok) {
    if (!ok) return;
    delete f.isNew; delete f.readOnly;
    return saveSlipLocal(f, 'Delivery saved').then(function () { go('deliveries'); });
  });
};
A.voidSlip = function () {
  return askText('Why cancel this entry?', '', E('cancel_entry'), true).then(function (reason) {
    if (reason === null) return;
    S.form.status = 'VOID';
    return saveSlipLocal(S.form, 'Cancelled').then(function () { go('home'); });
  });
};

// --- issue today's medicines -----------------------------------------------------------
SCREENS.issue = function () {
  S.editing = true;
  return kvGet('issue_site', 'MKD').then(function (site) {
    var dayId = todayYmd() + '_' + site;
    var head = '<h1>' + L('issue') + '</h1><div class="choice">' + (S.data.sites || []).map(function (s) {
      return '<button class="' + (s.code === site ? 'on' : '') + '" data-act="issueSite" data-arg="' + s.code + '">' + esc(s.name) + '</button>';
    }).join('') + '</div><p><b>' + esc(dayLabel(dayId)) + '</b></p>';
    if (dayStatus(dayId) === 'CLOSED') return head + '<div class="note">This OPD day is already closed.</div>' + backBtn();
    return mySlips('ISSUE').then(function (slips) {
      var mine = slips.filter(function (s) { return s.day_id === dayId; })[0];
      if (S.form && S.form.type === 'ISSUE' && S.form.day_id === dayId) return head + issueBody();
      if (mine) { S.form = JSON.parse(JSON.stringify(mine)); S.form.mineExisting = true; return head + issueBody(); }
      S.form = { slip_id: newId('SL'), type: 'ISSUE', day_id: dayId, lines: [], others: null };
      return online('dayDetail', { day_id: dayId }).then(function (r) {
        var others = r.ok ? r.slips.filter(function (s) { return s.type === 'ISSUE' && s.status === 'ACTIVE' && s.entered_by !== S.user.username; }) : [];
        S.form.others = others;
        if (!others.length) prefillIssue(site);
        return head + issueBody();
      }, function () { prefillIssue(site); S.form.offlineWarn = true; return head + issueBody(); });
    });
  });
};
function prefillIssue(site) {
  var lu = S.data.last_use && S.data.last_use[site];
  S.form.prefilledFrom = lu ? lu.day_id : '';
  S.form.lines = lu ? Object.keys(lu.use).map(function (id) { return { line_id: newId('LN'), med_id: id, qty: lu.use[id] }; })
    .sort(function (a, b) { return med(a.med_id).sort - med(b.med_id).sort; }) : [];
}
function issueBody() {
  var f = S.form;
  var h = '';
  if (f.mineExisting) h += '<div class="note ok">You already issued for this day. Change the numbers and save again.</div>';
  else if (f.others && f.others.length) h += '<div class="note">Already issued today by ' + esc(f.others.map(function (s) { return s.entered_by + ' (' + s.lines.length + ' medicines)'; }).join(', ')) +
    '. Add only <b>extra</b> medicines here.</div>';
  else if (f.prefilledFrom) h += '<div class="note ok">Filled in from what was used on ' + esc(dayLabel(f.prefilledFrom)) + '. Change the numbers as needed.</div>';
  if (f.offlineWarn) h += '<div class="note">No signal: if someone else already issued today, do not issue twice.</div>';
  return h + medPicker('isearch', 'iresults') + '<div id="ilines"></div>' +
    '<div class="sticky-bottom"><button class="btn" data-act="saveIssue">' + L('save') + '</button></div>' +
    (f.mineExisting ? '<button class="btn danger" data-act="voidSlip">' + L('cancel_entry') + '</button>' : '') + backBtn();
}
AFTER.issue = function () { if ($('#ilines')) drawIssueLines(); };
A.issueSite = function (site) { S.form = null; return kvSet('issue_site', site).then(function () { go('issue'); }); };
AI.isearch = function (q) { showMedResults(q, 'iresults', 'iAdd'); };
A.iAdd = function (id) {
  if (!S.form.lines.some(function (l) { return l.med_id === id; })) S.form.lines.push({ line_id: newId('LN'), med_id: id, qty: '' });
  $('#isearch').value = ''; $('#iresults').classList.add('hidden');
  drawIssueLines();
  var el = $('#ilines input[data-med="' + id + '"]'); if (el) el.focus();
};
function drawIssueLines() {
  var f = S.form;
  $('#ilines').innerHTML = '<table class="t compact"><tr><th>Medicine</th><th>' + esc(E('balance')) + '</th><th>' + esc(E('issued')) + '</th><th></th></tr>' +
    f.lines.map(function (l, i) {
      var m = med(l.med_id), av = available(l.med_id, f);
      var over = num(l.qty) > av;
      return '<tr class="' + (over ? 'bad' : '') + '" id="irow' + i + '"><td>' + esc(m.name) + '<div class="muted">' + esc(m.unit) + (over ? ' · more than in store' : '') + '</div></td><td>' + av + '</td>' +
        '<td><input inputmode="numeric" pattern="[0-9]*" data-in="iQty" data-i="' + i + '" data-med="' + l.med_id + '" value="' + esc(l.qty) + '"></td>' +
        '<td><button class="x" data-act="iRemove" data-arg="' + i + '">×</button></td></tr>';
    }).join('') + '</table>' + (f.lines.length ? '' : '<p class="muted">Add the medicines to send to the OPD.</p>');
}
AI.iQty = function (v, el) {
  var i = +el.getAttribute('data-i'), l = S.form.lines[i];
  l.qty = v.replace(/\D/g, '');
  var over = num(l.qty) > available(l.med_id, S.form);
  var row = $('#irow' + i);
  row.className = over ? 'bad' : '';
};
A.iRemove = function (i) { S.form.lines.splice(+i, 1); drawIssueLines(); };
A.saveIssue = function () {
  var f = S.form;
  f.lines = f.lines.filter(function (l) { return num(l.qty) > 0; });
  if (!f.lines.length) return toast('Nothing to issue');
  var over = f.lines.filter(function (l) { return num(l.qty) > available(l.med_id, f); });
  var p = over.length ? askText('Not enough in store for: ' + over.map(function (l) { return esc(med(l.med_id).name); }).join(', ') +
    '. If you are sure, write why (this is reported in the alert).', 'e.g. found unopened box', 'Issue anyway', true) : Promise.resolve('');
  return p.then(function (reason) {
    if (reason === null) return;
    f.lines.forEach(function (l) {
      var o = num(l.qty) > available(l.med_id, f);
      l.override = o; l.override_reason = o ? reason : '';
    });
    var slip = { slip_id: f.slip_id, type: 'ISSUE', day_id: f.day_id, lines: f.lines, device_time: f.device_time };
    return saveSlipLocal(slip, 'Issued ' + f.lines.length + ' medicines').then(function () { S.form = null; go('home'); });
  });
};

// --- returns and close day -----------------------------------------------------------
function openDayIds() {
  return mySlips('ISSUE').then(function (slips) {
    var ids = (S.data.days || []).filter(function (d) { return d.status !== 'CLOSED'; }).map(function (d) { return d.day_id; });
    slips.forEach(function (s) { if (ids.indexOf(s.day_id) < 0 && dayStatus(s.day_id) !== 'CLOSED') ids.push(s.day_id); });
    return ids.sort().reverse();
  });
}
SCREENS.returns = function () {
  if (S.p.day_id) return returnsDay(S.p.day_id);
  return openDayIds().then(function (ids) {
    if (ids.length === 1) { S.p.day_id = ids[0]; return returnsDay(ids[0]); }
    return '<h1>' + L('returns') + '</h1>' + (ids.length ? '<p>Which OPD day?</p>' + ids.map(function (id) {
      return '<button class="btn secondary" data-act="returnsDay" data-arg="' + id + '">' + esc(dayLabel(id)) + '</button>';
    }).join('') : '<div class="note">No open OPD day. Issue medicines first.</div>') + backBtn();
  });
};
A.returnsDay = function (id) { go('returns', { day_id: id }); };
function returnsDay(dayId) {
  S.editing = true;
  return Promise.all([mySlips('RETURN'), mySlips('ISSUE'), online('dayDetail', { day_id: dayId, fresh: true }).catch(function () { return null; })]).then(function (v) {
    var myRet = v[0].filter(function (s) { return s.day_id === dayId; })[0];
    var myIss = v[1].filter(function (s) { return s.day_id === dayId; });
    var det = v[2] && v[2].ok ? v[2] : null;
    S.form = S.form && S.form.type === 'RETURN' && S.form.day_id === dayId ? S.form :
      (myRet ? JSON.parse(JSON.stringify(myRet)) : { slip_id: newId('SL'), type: 'RETURN', day_id: dayId, lines: [] });
    var rows = {};
    function row(id) { return rows[id] || (rows[id] = { med_id: id, issued: 0, given: null, others: 0 }); }
    if (det) {
      det.summary.meds.forEach(function (r) { var x = row(r.med_id); x.issued = r.issued; x.given = r.dispensed; });
      det.slips.forEach(function (s) {
        if (s.type === 'RETURN' && s.status === 'ACTIVE' && s.slip_id !== S.form.slip_id) s.lines.forEach(function (l) { row(l.med_id).others += num(l.qty); });
      });
      // my unsent issue changes are not on the server yet
      myIss.forEach(function (s) {
        var srv = det.slips.filter(function (x) { return x.slip_id === s.slip_id; })[0];
        if (!srv) s.lines.forEach(function (l) { row(l.med_id).issued += num(l.qty); });
      });
    } else {
      myIss.forEach(function (s) { s.lines.forEach(function (l) { row(l.med_id).issued += num(l.qty); }); });
    }
    S.form.lines.forEach(function (l) { row(l.med_id); });
    S.retRows = Object.keys(rows).map(function (k) { return rows[k]; }).sort(function (a, b) { return med(a.med_id).sort - med(b.med_id).sort; });
    S.retDet = det;
    var closed = det && det.day.status === 'CLOSED';
    var check = det ? det.check : null;
    return '<h1>' + L('returns') + '</h1><p><b>' + esc(dayLabel(dayId)) + '</b></p>' +
      (det ? '' : '<div class="note">No signal: "Given" is not known yet. You can still enter returns; closing the day needs signal.</div>') +
      (check ? '<div class="note ' + (check.ok ? 'ok' : '') + '">' + esc(E('patients')) + ': <b>' + (det.summary.patients) + '</b>. ' + esc(check.message) + '</div>' : '') +
      (closed ? '<div class="note bad">This day is already closed.</div>' : '') +
      '<p class="muted">Write what Saleem brought back. Difference = issued − given − returned. It should be 0.</p>' +
      '<table class="t compact" id="rtable"></table>' +
      (closed ? backBtn() : '<div class="sticky-bottom"><div class="row2"><button class="btn secondary" data-act="saveReturns">' + L('save') + '</button>' +
        '<button class="btn" data-act="closeDay">' + L('close_day') + '</button></div></div>' + backBtn());
  });
}
AFTER.returns = function () { if ($('#rtable')) drawReturns(); };
function myRetQty(id) {
  var l = S.form.lines.filter(function (x) { return x.med_id === id; })[0];
  return l ? l.qty : '';
}
function drawReturns() {
  $('#rtable').innerHTML = '<tr><th>Medicine</th><th>' + esc(E('issued')) + '</th><th>' + esc(E('given')) + '</th><th>Back</th><th>Diff</th></tr>' +
    S.retRows.map(function (r) {
      var m = med(r.med_id);
      var mine = myRetQty(r.med_id);
      var ret = num(mine) + r.others;
      var diff = r.given === null ? '' : (m.consumable ? '' : r.issued - r.given - ret);
      return '<tr id="rr' + r.med_id + '" class="' + (diff !== '' && diff !== 0 ? 'bad' : '') + '"><td>' + esc(m.name) + (m.consumable ? '<div class="muted">supply: used ' + (r.issued - ret) + '</div>' : '') +
        (r.others ? '<div class="muted">+' + r.others + ' returned by others</div>' : '') + '</td><td>' + r.issued + '</td><td>' + (r.given === null ? '—' : r.given) + '</td>' +
        '<td><input inputmode="numeric" pattern="[0-9]*" data-in="rQty" data-med="' + r.med_id + '" value="' + esc(mine) + '"></td><td class="d">' + diff + '</td></tr>';
    }).join('');
}
AI.rQty = function (v, el) {
  var id = el.getAttribute('data-med');
  var q = v.replace(/\D/g, '');
  var l = S.form.lines.filter(function (x) { return x.med_id === id; })[0];
  if (!l) { l = { line_id: newId('LN'), med_id: id, qty: q }; S.form.lines.push(l); } else l.qty = q;
  var r = S.retRows.filter(function (x) { return x.med_id === id; })[0];
  var m = med(id);
  var tr = $('#rr' + id);
  if (r.given !== null && !m.consumable) {
    var diff = r.issued - r.given - num(q) - r.others;
    tr.querySelector('.d').textContent = diff;
    tr.className = diff !== 0 ? 'bad' : '';
  }
};
A.saveReturns = function () {
  var f = S.form;
  f.lines = f.lines.filter(function (l) { return l.qty !== '' && num(l.qty) >= 0; }).map(function (l) { l.qty = num(l.qty); return l; }).filter(function (l) { return l.qty > 0; });
  // An empty returns entry means "nothing came back"; it is never cancelled, so it can be filled in again later.
  return saveSlipLocal({ slip_id: f.slip_id, type: 'RETURN', day_id: f.day_id, lines: f.lines, device_time: f.device_time }, 'Returns saved')
    .then(function () { return dbGet('slips', f.slip_id); }).then(function (s) { S.form.device_time = s.device_time; });
};
A.closeDay = function () {
  var dayId = S.form.day_id;
  return A.saveReturns().then(function () {
    toast('Sending…', 8000);
    return refresh(true);
  }).then(function () {
    return outboxStatus(S.user.user_id);
  }).then(function (st) {
    if (st.pending) { toast('Some entries are not sent yet. Closing the day needs signal. Try again when you have signal.', 6000); return; }
    return doClose(dayId, '');
  });
};
function doClose(dayId, reason) {
  return online('closeDay', { day_id: dayId, override_reason: reason }).then(function (r) {
    if (!r.ok && r.error === 'NEEDS_OVERRIDE') {
      return askText('Not ready to close', r.message + ' Ask Nadeem to tap "OPD finished" with signal. To close anyway, write why:', 'Close anyway', true)
        .then(function (why) { if (why !== null) return doClose(dayId, why); });
    }
    if (!r.ok) { toast(r.message, 5000); return; }
    S.closed = r;
    return refresh(true).then(function () { go('closed'); });
  });
}
SCREENS.closed = function () {
  var r = S.closed;
  if (!r) return SCREENS.home();
  var s = r.summary;
  var wa = r.alert && r.alert.whatsapp_text ? 'https://wa.me/?text=' + encodeURIComponent(r.alert.whatsapp_text) : '';
  return '<h1>Day closed ✓</h1><p><b>' + esc(dayLabel(r.day.day_id)) + '</b></p>' +
    '<p><span class="big-number">' + s.patients + '</span> ' + esc(E('patients')) + ' (men ' + s.male + ', women ' + s.female + ')</p>' +
    (s.mismatches.length ? '<div class="note bad"><b>Not balanced:</b><br>' + s.mismatches.map(function (m) { return esc(m.name) + ': ' + (m.diff > 0 ? m.diff + ' missing' : (-m.diff) + ' extra given'); }).join('<br>') + '</div>'
      : '<div class="note ok">All medicines balance.</div>') +
    (r.alert ? (r.alert.status === 'SENT' ? '<div class="note ok">Alert emailed to ' + esc(r.alert.to.join(', ')) + '</div>' :
      '<div class="note bad">Email not sent: ' + esc(r.alert.status) + '</div><button class="btn secondary" data-act="resendAlert" data-arg="' + r.day.day_id + '">Send email again</button>') : '') +
    (wa ? '<a class="btn" style="background:#25D366" href="' + esc(wa) + '" target="_blank" rel="noopener">' + L('share_whatsapp') + '</a>' : '') + backBtn();
};
A.resendAlert = function (dayId) {
  return online('resendAlert', { day_id: dayId }).then(function (r) { toast(r.ok ? 'Email: ' + r.alert.status : r.message, 5000); });
};

// --- medicines list -------------------------------------------------------------
SCREENS.meds = function () {
  var canEdit = S.user.role === 'STORE' || S.user.role === 'CHAIR';
  return '<h1>' + L('medicines') + '</h1><input data-in="mfilter" placeholder="' + esc(E('type_letters')) + '" autocapitalize="characters" autofocus>' +
    '<div id="mlist" class="list"></div>' + (canEdit ? '<button class="btn secondary" data-act="medEdit" data-arg="">＋ Add medicine</button>' : '') + backBtn();
};
AFTER.meds = function () { drawMeds(''); };
AI.mfilter = function (v) { drawMeds(v); };
function drawMeds(q) {
  var list = q ? medSearch(q, 200).concat(meds().filter(function (m) { return !m.active && m.name.toUpperCase().indexOf(q.toUpperCase()) >= 0; })) : meds();
  $('#mlist').innerHTML = list.map(function (m) {
    var missing = m.units_per_box === '' || m.units_per_box === null;
    return '<button class="item" data-act="medEdit" data-arg="' + m.med_id + '"><div class="grow"><b>' + esc(m.name) + '</b>' + (m.active ? '' : ' <span class="tag grey">not used</span>') +
      '<div class="sub">' + esc(m.form || '') + ' · ' + esc(m.unit || '') + ' · ' + (missing ? '<span class="tag warn">pack size?</span>' : m.units_per_box + '/box') +
      ' · 3-day: ' + esc(m.std_3day_qty) + ' · min: ' + esc(m.min_stock) + (m.must_full ? ' <span class="tag bad">must supply</span>' : '') +
      (m.consumable ? ' <span class="tag grey">supply</span>' : '') + '</div></div></button>';
  }).join('');
}
var MED_FIELDS = [['name', 'Name'], ['form', 'Form (tablet, syrup…)'], ['unit', 'Dispensing unit (tablet, bottle, vial, tube…)'], ['units_per_box', 'Units per box', 1],
  ['price_per_unit', 'Dvago price per unit (Rs)', 1], ['std_3day_qty', 'Standard 3-day quantity', 1], ['min_stock', 'Minimum stock (units)', 1],
  ['dvago_name', 'Dvago name'], ['aliases', 'Other spellings (separate with |)'], ['note', 'Note']];
A.medEdit = function (id) {
  S.medForm = id ? JSON.parse(JSON.stringify(med(id))) : { med_id: '', name: '', form: '', unit: '', active: true };
  go('med');
};
SCREENS.med = function () {
  var m = S.medForm, canEdit = S.user.role === 'STORE' || S.user.role === 'CHAIR';
  S.editing = true;
  return '<h1>' + esc(m.name || 'New medicine') + '</h1>' + (m.note ? '<div class="note">' + esc(m.note) + '</div>' : '') +
    MED_FIELDS.map(function (f) {
      return '<label class="f">' + f[1] + '</label><input id="mf_' + f[0] + '" value="' + esc(m[f[0]] === undefined ? '' : m[f[0]]) + '"' + (f[2] ? ' inputmode="decimal"' : '') + (canEdit ? '' : ' disabled') + '>';
    }).join('') +
    [['must_full', 'Must supply in full'], ['consumable', 'Supply used at OPD (syringe, swab…), not given per patient'], ['insulin', 'Needs a sugar reading (insulin)'], ['active', 'In use']].map(function (f) {
      return '<label class="f check"><input type="checkbox" id="mf_' + f[0] + '"' + (m[f[0]] ? ' checked' : '') + (canEdit ? '' : ' disabled') + '><span>' + f[1] + '</span></label>';
    }).join('') +
    (canEdit ? '<button class="btn" data-act="medSave">' + L('save') + '</button>' : '') + backBtn('meds');
};
A.medSave = function () {
  var m = S.medForm;
  MED_FIELDS.forEach(function (f) { m[f[0]] = $('#mf_' + f[0]).value.trim(); });
  ['must_full', 'consumable', 'insulin', 'active'].forEach(function (k) { m[k] = $('#mf_' + k).checked; });
  return online('saveMedicine', { med: m }).then(function (r) {
    if (!r.ok) { toast(r.message, 4000); return; }
    var list = meds().filter(function (x) { return x.med_id !== r.med.med_id; }).concat([r.med]).sort(function (a, b) { return a.sort - b.sort; });
    S.data.meds = list;
    return kvSet('pull', S.data).then(function () { toast('Saved'); go('meds'); });
  });
};
