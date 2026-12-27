// Private orders page: lists paid website orders and sends "ready" / "on its way" / "delivered" emails.
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var listEl = $('[data-orders]'), dayEl = $('[data-day]'), errEl = $('[data-admin-error]'), statsEl = $('[data-stats]');
  var all = [], settings = {};

  function prettyDay(iso) { return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }); }
  function telHref(p) { return 'tel:' + String(p).replace(/[^\d+]/g, ''); }
  function prettyPhone(p) { var d = String(p).replace(/\D/g, ''); if (d.length === 11 && d[0] === '1') d = d.slice(1); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : String(p); }

  function load() {
    errEl.hidden = true;
    listEl.innerHTML = '<p class="muted">Loading orders…</p>';
    fetch('/api/admin/orders', { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not load orders.'); return j; }); })
      .then(function (j) {
        all = j.orders || []; settings = j.settings || {};
        var pw = $('[data-pickup-window]'), dw = $('[data-delivery-window]');
        if (!pw.value) pw.value = settings.pickupWindow || '';
        if (!dw.value) dw.value = settings.deliveryWindow || '';
        var days = Array.from(new Set(all.map(function (o) { return o.date; }))).sort().reverse();
        var keep = dayEl.value;
        dayEl.innerHTML = days.length ? days.map(function (d) { return '<option value="' + d + '">' + prettyDay(d) + '</option>'; }).join('') : '<option value="">No orders yet</option>';
        if (keep && days.indexOf(keep) !== -1) dayEl.value = keep;
        if (typeof applyWindows === 'function') applyWindows();
        var warn = $('[data-settings-warning]');
        warn.hidden = !!settings.pickupAddress;
        warn.textContent = 'The pickup address is not set yet, so "Ready for pickup" emails are turned off. Send Claude the pickup address and time window.';
        render();
        if (typeof skipCounts === 'function') skipCounts();
      })
      .catch(function (e) { errEl.textContent = e.message; errEl.hidden = false; listEl.innerHTML = ''; });
  }

  function render() {
    var day = dayEl.value;
    var list = all.filter(function (o) { return o.date === day; }).sort(function (a, b) { return a.mode === b.mode ? (a.name || '').localeCompare(b.name || '') : a.mode === 'pickup' ? -1 : 1; });
    var count = function (m) { return list.filter(function (o) { return !m || o.mode === m; }).length; };
    var bowls = {};
    list.forEach(function (o) { o.items.forEach(function (i) { bowls[i.name] = (bowls[i.name] || 0) + i.qty; }); });
    statsEl.innerHTML = list.length
      ? '<div class="note"><strong>' + count() + ' orders</strong> · ' + count('pickup') + ' pickup · ' + count('delivery') + ' delivery · ' + list.filter(function (o) { return o.notified; }).length + ' notified' +
        (count('delivery') ? ' · ' + list.filter(function (o) { return o.delivered; }).length + ' delivered' : '') + '</div>' +
        '<div class="note"><strong>To prepare:</strong> ' + Object.keys(bowls).sort().map(function (k) { return bowls[k] + ' × ' + esc(k); }).join(' · ') + '</div>'
      : '';
    if (!list.length) { listEl.innerHTML = '<p class="muted">No paid website orders for this day.</p>'; return; }
    listEl.innerHTML = list.map(function (o) {
      var isPickup = o.mode === 'pickup';
      var canSend = o.email && (!isPickup || settings.pickupAddress);
      var done = isPickup ? o.notified : o.delivered;
      return '<article class="card admin-order' + (done ? ' done' : '') + '">' +
        '<div class="admin-top"><div><h3>' + esc(o.name || 'Customer') + '</h3>' +
        '<span class="pill ' + (isPickup ? '' : 'pill-new') + '">' + (isPickup ? 'Pickup' : 'Delivery') + '</span>' +
        (o.delivered ? ' <span class="pill pill-done">Delivered ✓</span>' : o.notified ? ' <span class="pill pill-done">Notified ✓</span>' : '') +
        (o.outsideArea ? ' <span class="pill pill-warn">Outside delivery area (' + esc(o.zip) + ')</span>' : '') + '</div>' +
        '<span class="price">$' + o.total.toFixed(2) + '</span></div>' +
        '<ul class="admin-items">' + o.items.map(function (i) { return '<li>' + i.qty + ' × ' + esc(i.name) + '</li>'; }).join('') + '</ul>' +
        (o.note ? '<p class="admin-note"><strong>Customer note:</strong> ' + esc(o.note) + '</p>' : '') +
        (o.address ? '<p><a href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(o.address) + '" target="_blank" rel="noopener">' + esc(o.address) + '</a></p>' : '') +
        '<p class="admin-contact">' + (o.phone ? '<a href="' + telHref(o.phone) + '">' + esc(prettyPhone(o.phone)) + '</a>' : '<span class="muted">No phone</span>') + ' · ' +
        (o.email ? esc(o.email) : '<span class="muted">No email</span>') + '</p>' +
        '<div class="btn-row"><button class="btn ' + (o.notified ? 'btn-outline' : 'btn-primary') + '" type="button" data-send="' + esc(o.id) + '"' + (canSend ? '' : ' disabled') + '>' +
        (o.notified ? (isPickup ? 'Send again' : 'On its way again') : isPickup ? 'Ready for pickup' : 'On its way') + '</button>' +
        (isPickup ? '' : '<button class="btn ' + (o.notified && !o.delivered ? 'btn-primary' : 'btn-outline') + '" type="button" data-send="' + esc(o.id) + '" data-kind="delivered"' + (o.email ? '' : ' disabled') + '>' +
          (o.delivered ? 'Delivered again' : 'Delivered') + '</button>') + '</div>' +
        '<p class="form-status" data-status="' + esc(o.id) + '" hidden></p></article>';
    }).join('');
  }

  dayEl.addEventListener('change', render);
  $('[data-refresh]').addEventListener('click', load);
  listEl.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-send]');
    if (!btn) return;
    var id = btn.getAttribute('data-send');
    var kind = btn.getAttribute('data-kind') || '';
    var label = btn.textContent;
    var o = all.filter(function (x) { return x.id === id; })[0];
    var st = $('[data-status="' + id + '"]');
    var already = kind === 'delivered' ? o.delivered : o.notified;
    if (already && st.getAttribute('data-confirm') !== kind + '1') {
      st.className = 'form-status err'; st.hidden = false; st.setAttribute('data-confirm', kind + '1');
      st.textContent = (kind === 'delivered' ? 'Already marked delivered. Tap "Delivered again"' : 'Already notified. Tap "' + label + '"') + ' once more to send another email.';
      return;
    }
    btn.disabled = true; btn.textContent = 'Sending…';
    fetch('/api/admin/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: id, kind: kind, note: $('[data-note]').value, pickupWindow: $('[data-pickup-window]').value, deliveryWindow: $('[data-delivery-window]').value }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not send.'); return j; }); })
      .then(function (j) {
        o.notified = true; if (kind === 'delivered') o.delivered = true; render();
        var s = $('[data-status="' + id + '"]'); s.className = 'form-status ok'; s.textContent = 'Email sent to ' + j.to + '.'; s.hidden = false;
      })
      .catch(function (err) { st.className = 'form-status err'; st.textContent = err.message; st.hidden = false; btn.disabled = false; btn.textContent = label; });
  });
  load();

  // ---------- Open days: which days the website takes orders for, and what is available each day ----------
  var HYD = window.HY || {};
  var xBox = $('[data-extras-admin]');
  var items = ((HYD.menu && HYD.menu.bowls) || []).concat((HYD.menu && HYD.menu.extras) || []);
  var xWindow = '', openNow = [], amounts = {};   // amounts = { day: { itemId: '3' } } as typed
  function ncToday() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()); }
  function addDays(isoDay, n) { var d = new Date(isoDay + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dayName(d) { var t = ncToday(); return (d === t ? 'Today · ' : d === addDays(t, 1) ? 'Tomorrow · ' : '') + prettyDay(d); }
  function ticked() { return Array.prototype.map.call(document.querySelectorAll('[data-extras-days] input:checked'), function (c) { return c.value; }).sort(); }
  function showExtras(v) {
    var cfg = v.config || {}, sold = v.sold || {}, byDay = cfg.byDay || {};
    openNow = v.open || [];
    xWindow = cfg.window || v.defaultWindow || '';
    var pill = $('[data-extras-pill]');
    pill.textContent = openNow.length ? openNow.length + (openNow.length === 1 ? ' day open' : ' days open') : 'Closed';
    pill.className = 'pill' + (openNow.length ? ' pill-new' : '');
    var st = $('[data-extras-status]');
    st.hidden = false;
    amounts = {};
    if (!v.enabled) st.textContent = 'Needs a one-time setup in Cloudflare before it can be used (ask Claude).';
    else if (!openNow.length) st.textContent = 'No days are open, so the website is not taking orders.';
    else {
      st.innerHTML = '<strong>On the website now</strong><br>' + openNow.map(function (d) {
        amounts[d] = {};
        var parts = Object.keys(byDay[d] || {}).map(function (id) {
          var it = items.filter(function (i) { return i.id === id; })[0], s = (sold[d] || {})[id] || 0;
          var left = Math.max(0, byDay[d][id] - s);
          amounts[d][id] = left ? String(left) : '';
          return esc(it ? it.name : id) + ': ' + left + ' left' + (s ? ' (' + s + ' sold)' : '');
        });
        return '<strong>' + esc(dayName(d)) + '</strong> · ' + parts.join(' · ');
      }).join('<br>');
    }
    var today = ncToday(), days = [];
    for (var i = 0; i < 15; i++) days.push(addDays(today, i));
    openNow.forEach(function (d) { if (days.indexOf(d) === -1) days.push(d); });
    $('[data-extras-days]').innerHTML = days.map(function (d) {
      return '<label class="check"><input type="checkbox" value="' + d + '"' + (openNow.indexOf(d) !== -1 ? ' checked' : '') + '> ' + esc(dayName(d)) + '</label>';
    }).join('');
    $('[data-extras-window]').value = xWindow;
    showAmounts();
    xBox.open = true;
    applyWindows();
  }
  // One block of amounts per ticked day.
  function showAmounts() {
    var list = ticked();
    $('[data-extras-items]').innerHTML = list.map(function (d, n) {
      var a = amounts[d] || {};
      return '<div class="day-amounts"><div class="day-amounts-head"><strong>' + esc(dayName(d)) + '</strong>' +
        (n ? '<button class="btn btn-outline" type="button" data-copy-from="' + list[n - 1] + '" data-copy-to="' + d + '">Same as ' + esc(prettyDay(list[n - 1]).split(',')[0]) + '</button>' : '') + '</div>' +
        '<div class="extras-items">' + items.filter(function (i) { return i.available !== false; }).map(function (i) {
          return '<label class="extras-item"><span>' + esc(i.name) + (i.size ? ' <span class="muted">' + esc(i.size) + '</span>' : '') + '</span>' +
            '<input type="number" inputmode="numeric" min="0" max="500" data-stock="' + i.id + '" data-stock-day="' + d + '" value="' + esc(a[i.id] || '') + '" placeholder="0"></label>';
        }).join('') + '</div></div>';
    }).join('') || '<p class="muted">Tick a day to enter what you have.</p>';
  }
  function xMsg(text, ok) { var m = $('[data-extras-msg]'); m.className = 'form-status ' + (ok ? 'ok' : 'err'); m.textContent = text; m.hidden = false; }
  function xLoad() {
    fetch('/api/admin/extras', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(showExtras).catch(function () { xMsg('Could not load the open days. Please refresh the page.', false); });
  }
  function xSend(body, done) {
    fetch('/api/admin/extras', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save.'); return j; }); })
      .then(function (j) { showExtras(j); xMsg(done, true); })
      .catch(function (e) { xMsg(e.message, false); });
  }
  // Emails for orders on an open day use the time window saved with the open days.
  function applyWindows() {
    var day = dayEl.value;
    if (!day || !xWindow || (new Date(day + 'T12:00:00Z').getUTCDay() === 0 && openNow.indexOf(day) === -1)) return;
    $('[data-pickup-window]').value = xWindow;
    $('[data-delivery-window]').value = 'between ' + xWindow.replace(/\s*[–-]\s*/, ' and ');
  }
  if (xBox) {
    dayEl.addEventListener('change', applyWindows);
    $('[data-extras-days]').addEventListener('change', showAmounts);
    $('[data-extras-items]').addEventListener('input', function (e) {
      var d = e.target.getAttribute('data-stock-day');
      if (d) (amounts[d] = amounts[d] || {})[e.target.getAttribute('data-stock')] = e.target.value;
    });
    $('[data-extras-items]').addEventListener('click', function (e) {
      var b = e.target.closest('[data-copy-from]');
      if (!b) return;
      amounts[b.getAttribute('data-copy-to')] = Object.assign({}, amounts[b.getAttribute('data-copy-from')]);
      showAmounts();
    });
    $('[data-extras-save]').addEventListener('click', function () {
      var byDay = {};
      ticked().forEach(function (d) {
        byDay[d] = {};
        Object.keys(amounts[d] || {}).forEach(function (id) { var v = parseInt(amounts[d][id], 10); if (v > 0) byDay[d][id] = v; });
      });
      xSend({ byDay: byDay, window: $('[data-extras-window]').value }, 'Saved. The website shows these days now (it can take up to a minute).');
    });
    $('[data-extras-off]').addEventListener('click', function () {
      if (confirm('Close all days? The website stops taking orders until you open a day again. Orders already paid are not affected.')) xSend({ off: true }, 'Closed. The website is not taking orders.');
    });
    xLoad();
  }
  // ---------- Weeks off: Sundays with no website orders ----------
  var sBox = $('[data-skip-admin]');
  function skipCounts() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-skip-count]'), function (el) {
      var d = el.getAttribute('data-skip-count');
      var n = all.filter(function (o) { return o.date === d; }).length;
      el.textContent = n ? ' · ' + n + (n === 1 ? ' order' : ' orders') + ' already' : '';
      el.className = n ? 'skip-warn' : '';
    });
  }
  function showSkip(v) {
    var dates = v.dates || [];
    var pill = $('[data-skip-pill]');
    pill.textContent = dates.length ? dates.length + (dates.length === 1 ? ' week off' : ' weeks off') : 'None';
    pill.className = 'pill' + (dates.length ? ' pill-new' : '');
    var st = $('[data-skip-status]');
    st.hidden = false;
    if (!v.enabled) st.textContent = 'Needs a one-time setup in Cloudflare before it can be used (ask Claude).';
    else st.innerHTML = (dates.length ? '<strong>Skipping:</strong> ' + dates.map(prettyDay).map(esc).join(', ') + '.<br>' : '') +
      'The website shows the next delivery as <strong>' + esc(v.next ? prettyDay(v.next) : 'none (all skipped)') + '</strong>.';
    // The next 10 Sundays, plus any further-out ones already skipped.
    var today = ncToday(), first = addDays(today, (7 - new Date(today + 'T12:00:00Z').getUTCDay()) % 7), suns = [];
    for (var i = 0; i < 10; i++) suns.push(addDays(first, i * 7));
    dates.forEach(function (d) { if (suns.indexOf(d) === -1) suns.push(d); });
    suns.sort();
    $('[data-skip-days]').innerHTML = suns.map(function (d) {
      return '<label class="check"><input type="checkbox" value="' + d + '"' + (dates.indexOf(d) !== -1 ? ' checked' : '') + '> ' +
        esc(prettyDay(d)) + '<span data-skip-count="' + d + '"></span></label>';
    }).join('');
    skipCounts();
    if (dates.length) sBox.open = true;
  }
  function sMsg(text, ok) { var m = $('[data-skip-msg]'); m.className = 'form-status ' + (ok ? 'ok' : 'err'); m.textContent = text; m.hidden = false; }
  if (sBox) {
    $('[data-skip-save]').addEventListener('click', function () {
      var dates = Array.prototype.map.call(document.querySelectorAll('[data-skip-days] input:checked'), function (c) { return c.value; });
      var withOrders = dates.filter(function (d) { return all.some(function (o) { return o.date === d; }); });
      if (withOrders.length && !confirm('There are already paid orders for ' + withOrders.map(prettyDay).join(', ') +
        '. Skipping stops new orders but does not cancel or refund these. Save anyway?')) return;
      fetch('/api/admin/skip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dates: dates }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save.'); return j; }); })
        .then(function (j) { showSkip(j); sMsg('Saved. The website shows the new delivery date within a minute.', true); })
        .catch(function (e) { sMsg(e.message, false); });
    });
    fetch('/api/admin/skip', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(showSkip).catch(function () {});
  }
})();
