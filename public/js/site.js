// Hummus Y'all — shared site behavior. Data comes from window.HY (written at build time from data/*.json).
(function () {
  'use strict';
  var HY = window.HY || {};
  var BASE = window.HY_BASE || '/';
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  // ---------- Next fulfillment date (always current, never stale) ----------
  // Works in North Carolina time no matter where the visitor is.
  function nowInNC() {
    var parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    var p = {}; parts.forEach(function (x) { p[x.type] = x.value; });
    return new Date(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function nextFulfillment() {
    var s = HY.site || {};
    if (s.sundayOrders === false) return null; // only the days Alon opens (/api/extras)
    var wd = s.fulfillmentWeekday != null ? s.fulfillmentWeekday : 0;
    var cut = s.orderCutoff || { weekday: 6, hour: 23, minute: 59 };
    var skip = s.skipDates || [];
    var now = nowInNC();
    for (var i = 0; i < 35; i++) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      if (d.getDay() !== wd || skip.indexOf(iso(d)) !== -1) continue;
      var back = (wd - cut.weekday + 7) % 7;
      var cutoff = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, cut.hour, cut.minute, 59);
      if (now <= cutoff) return d;
    }
    return null;
  }
  var next = nextFulfillment();
  HY.nextDate = next ? iso(next) : null;
  if (next) {
    var long = next.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    var day = next.toLocaleDateString('en-US', { weekday: 'long' });
    $$('[data-next-date]').forEach(function (el) { el.textContent = long; });
    $$('[data-next-day]').forEach(function (el) { el.textContent = day; });
    // Order cutoff for that Sunday (e.g. "Friday, Oct 16")
    var cs = (HY.site || {}).orderCutoff || { weekday: 5 };
    var cutDay = new Date(next.getFullYear(), next.getMonth(), next.getDate() - (next.getDay() - cs.weekday + 7) % 7);
    var cutLabel = cutDay.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    $$('[data-cutoff]').forEach(function (el) { el.textContent = cutLabel; });
  }
  if (HY.site && HY.site.ordersOpen === false) {
    var bar = $('[data-announce]');
    if (bar) bar.innerHTML = '<strong>' + escapeHtml(HY.site.ordersClosedMessage) + '</strong>';
  }

  // ---------- Open days (Alon picks the days and what's available on each) ----------
  // /api/extras answers { extras: null } when no day is open; otherwise
  // { extras: { days: ['YYYY-MM-DD'], window: '9 AM – 7 PM', remainingByDay: { day: { itemId: n } } } }
  var openDaysOnly = !!(HY.site && HY.site.sundayOrders === false), daysFailed = false;
  function noDaysText() {
    var b = HY.site.breakNotice;
    return b && b.message && iso(nowInNC()) <= b.until ? b.message : HY.site.noDaysMessage;
  }
  // A week or more away: always say the date with the day name.
  function isFar(isoDay) { var t = nowInNC(); t.setDate(t.getDate() + 6); return isoDay > iso(t); }
  function dayLabel(isoDay, longForm) {
    var today = iso(nowInNC()), t = nowInNC(); t.setDate(t.getDate() + 1);
    var d = new Date(isoDay + 'T12:00:00');
    var name = isoDay === today ? 'Today' : isoDay === iso(t) ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'long' });
    var date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return longForm ? name + ', ' + date : isFar(isoDay) ? name + ' ' + date : name;   // "Friday" alone would read as this Friday
  }
  var extrasPromise = (HY.site && HY.site.ordersOpen === false) ? Promise.resolve(null)
    : HY.openNow ? Promise.resolve(HY.openNow.extras || null)   // sent along with the homepage
    : fetch('/api/extras', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (j) { return j.extras || null; }).catch(function () { daysFailed = true; return null; });
  extrasPromise.then(function (x) {
    var bar = $('[data-announce]');
    if (!bar) return;
    if (!x) { if (openDaysOnly && !daysFailed && HY.site.ordersOpen !== false) bar.innerHTML = '<strong>' + escapeHtml(noDaysText()) + '</strong>'; return; }
    var names = x.days.map(function (d) { return dayLabel(d, false); });
    var when = names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0];
    bar.classList.add('announce-extra');
    if (x.holiday) {
      var sd = function (d) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
      bar.innerHTML = '<strong>' + escapeHtml(x.holiday.name || 'Holiday') + ' preorders: ' + escapeHtml(x.days.length > 1 ? sd(x.days[0]) + ' – ' + sd(x.days[x.days.length - 1]) : sd(x.days[0])) + '!</strong> ' + (x.holiday.deliveryOnly ? 'Delivery' : 'Pickup or delivery') +
        (x.holiday.discountPercent ? ' · ' + x.holiday.discountPercent + '% off every order, taken off automatically' : '') + ' · <a href="/order/">Order now</a>';
      return;
    }
    var whenText = /^(Today|Tomorrow)/.test(when) ? when.replace('Today', 'today').replace('Tomorrow', 'tomorrow') : 'on ' + when;
    bar.innerHTML = '<strong>Available ' + escapeHtml(whenText) + '!</strong> Hummus bowls for pickup or delivery' +
      (x.window ? ', ' + escapeHtml(x.window) : '') + ' · limited quantities · <a href="/order/">Order now</a>';
  });

  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function money(n) { return '$' + (Number.isInteger(n) ? n : n.toFixed(2)); }

  // ---------- This week's menu (items not being made show "Not available this week") ----------
  function markUnavailable(ids) {
    ids.forEach(function (id) {
      var el = $('[data-item="' + id + '"]');
      if (!el || el.classList.contains('is-out')) return;
      el.classList.add('is-out');
      var label = document.createElement('span');
      label.className = 'out-label';
      label.textContent = 'Not available this week';
      var ctl = $('.qty', el) || $('a.btn', el);
      if (ctl) ctl.replaceWith(label); else el.appendChild(label);
      // Show what's available first: move unavailable items to the end of their list.
      if (el.parentNode) el.parentNode.appendChild(el);
    });
  }
  function loadAvailability(cb) {
    fetch(BASE.charAt(0) === '/' ? '/api/availability' : 'api/availability', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : { unavailable: [] }; })
      .then(function (j) { var ids = j.unavailable || []; markUnavailable(ids); if (cb) cb(ids); })
      .catch(function () {});
  }
  // (Only with the weekly Sunday schedule. With open days, the order page shows what's available each day.)
  if (!openDaysOnly && $('[data-item]') && !$('[data-bowls]')) loadAvailability();

  // ---------- Homepage: big day name, order board, open days in the "Where to get it" list ----------
  // Uses the same saved cart as the order page, where the customer picks delivery or pickup and pays.
  var board = $('[data-board]');
  if (board && HY.menu) (function () {
    var KEY = 'hy-cart-v1', cart = { qty: {}, day: null }, open = null;
    try { var c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c && c.qty) cart = c; } catch (e) {}
    var store = function () { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} };
    var items = HY.menu.bowls.concat(HY.menu.extras);
    var lower = function (n) { return n === 'Today' || n === 'Tomorrow' ? n.toLowerCase() : n; };
    var fmt = function (d, o) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', o); };
    var left = function (id) { return (open.unlimited || []).indexOf(id) !== -1 ? 50 : ((open.remainingByDay || {})[cart.day] || {})[id] || 0; };
    var hero = function (eyebrow, word, detail, button) {
      $('[data-hero-eyebrow]').textContent = eyebrow;
      var w = $('[data-hero-word]'); w.textContent = word; w.style.setProperty('--len', Math.max(7, word.length + 0.7 * (word.match(/[mw]/gi) || []).length));  // M and W are wide letters
      $('[data-hero-detail]').textContent = detail;
      $('[data-hero-button]').textContent = button;
    };
    var msg = $('[data-board-msg]');
    // Keep the cart within what's left on the chosen day, and say so.
    var fit = function () {
      var cut = [];
      items.forEach(function (i) {
        var q = cart.qty[i.id] || 0, l = left(i.id);
        if (q > l) { cart.qty[i.id] = l; cut.push(l ? 'only ' + l + ' × ' + (i.short || i.name) : 'no ' + (i.short || i.name)); }
      });
      msg.hidden = !cut.length;
      msg.textContent = cut.length ? 'We changed your order for ' + lower(dayLabel(cart.day)) + ': ' + cut.join(', ') + '.' : '';
    };
    var draw = function () {
      var name = dayLabel(cart.day), n = 0, sum = 0, h = open.holiday;
      var date = fmt(cart.day, { month: 'long', day: 'numeric' }), far = isFar(cart.day);
      hero('Next fresh hummus' + (far ? ': ' + fmt(cart.day, { weekday: 'long' }) : ''), far ? date : name, (far ? open.window || '' : date + (open.window ? ', ' + open.window : '')) + (far && !open.window ? '' : '. ') +
        (h && h.deliveryOnly ? 'Delivered around the Triangle, NC for ' + money(HY.site.deliveryFee || 0) + '.' : 'Delivered around the Triangle, NC for ' + money(HY.site.deliveryFee || 0) + ', or free pickup in ' + HY.site.pickupLocation.replace(/, NC$/, '') + '.'), "See what's left");
      $$('[data-pick-day]', board).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-pick-day') === cart.day)); });
      items.forEach(function (i) {
        var el = $('[data-bi="' + i.id + '"]'); if (!el) return;
        var l = left(i.id), q = cart.qty[i.id] || 0;
        n += q; sum += q * i.price;
        el.classList.toggle('off', !l);
        $('[data-bi-line]', el).textContent = money(i.price) + (l >= 50 ? '' : l ? ' · ' + l + ' left' : ' · not ' + (name === 'Today' || name === 'Tomorrow' ? lower(name) : 'this day'));
        $('output', el).textContent = q;
        $('[data-add]', el).disabled = q >= l;
        $('[data-less]', el).disabled = q < 1;
      });
      $('[data-board-total]').textContent = n ? n + (n === 1 ? ' item' : ' items') + ' · ' + money(sum) : 'Tap + to start your order';
      var go = $('[data-board-checkout]');
      go.textContent = 'Check out for ' + lower(name); go.hidden = !n;
      store();
    };
    var pick = function (d) { cart.day = d; fit(); draw(); };
    var photo = $('[data-hero-photo]'), video = $('[data-hero-video]');

    extrasPromise.then(function (x) {
      if (!x) {
        var b = HY.site.breakNotice, onBreak = b && b.headline && iso(nowInNC()) <= b.until;
        if (HY.site.ordersOpen === false) hero('Next fresh hummus', 'Coming soon', HY.site.ordersClosedMessage, 'See what we make');
        else if (daysFailed) hero('Made in North Carolina', 'Fresh hummus', "We couldn't load the open days. Please refresh the page.", 'See what we make');
        else hero(onBreak ? b.eyebrow : 'Next fresh hummus', onBreak ? b.headline : 'Coming soon', noDaysText(), 'See what we make');
        document.body.classList.add('hero-ready');
        return;
      }
      open = x;
      if (x.days.indexOf(cart.day) === -1) cart.day = x.days[0];
      $('[data-board-title]').className = 'visually-hidden';
      var daysEl = $('[data-board-days]');
      daysEl.innerHTML = x.days.map(function (d) {
        var nm = dayLabel(d); if (nm !== 'Today' && nm !== 'Tomorrow') nm = fmt(d, { weekday: 'short' });
        return '<button type="button" data-pick-day="' + d + '">' + nm + ', ' + fmt(d, { month: 'short', day: 'numeric' }) + '</button>';
      }).join('');
      daysEl.hidden = false; $('[data-board-cart]').hidden = false;
      items.forEach(function (i) {
        var el = $('[data-bi="' + i.id + '"]'); if (!el) return;
        var nm = escapeHtml(i.short || i.name), q = document.createElement('div');
        q.className = 'bi-qty';
        q.innerHTML = '<button type="button" data-less="' + i.id + '" aria-label="Remove one ' + nm + '">−</button><output aria-live="polite">0</output><button type="button" class="plus" data-add="' + i.id + '" aria-label="Add one ' + nm + '">+</button>';
        el.appendChild(q);
      });
      // Open days join the markets list, in date order.
      var week = $('[data-week]');
      if (week) x.days.forEach(function (d) {
        var r = document.createElement('div'); r.className = 'wk'; r.setAttribute('data-date', d);
        r.innerHTML = '<div class="wk-date"><span>' + fmt(d, { weekday: 'short' }) + '</span><b>' + fmt(d, { day: 'numeric' }) + '</b></div><div class="wk-info"><p class="wk-name">' +
          (x.holiday && x.holiday.deliveryOnly ? 'Delivery' : 'Delivery or ' + escapeHtml(HY.site.pickupLocation.replace(/, NC$/, '')) + ' pickup') + '</p><p>' + escapeHtml(x.window || '') + '</p></div>' +
          '<a class="btn btn-primary btn-sm" href="#board" data-pick-day="' + d + '" aria-label="Order for ' + fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }) + '">Order</a>';
        var after = $$('.wk', week).filter(function (e) { return e.getAttribute('data-date') >= d; })[0];
        week.insertBefore(r, after || null);
      });
      document.addEventListener('click', function (e) {
        var t = e.target.closest('[data-pick-day],[data-add],[data-less]');
        if (!t || t.disabled) return;
        if (t.hasAttribute('data-pick-day')) { pick(t.getAttribute('data-pick-day')); return; }
        var id = t.getAttribute('data-add') || t.getAttribute('data-less');
        cart.qty[id] = Math.max(0, Math.min(left(id), (cart.qty[id] || 0) + (t.hasAttribute('data-add') ? 1 : -1)));
        msg.hidden = true; draw();
      });
      pick(cart.day);
      // The olive oil video plays while days are open; visitors who prefer less motion keep the photo.
      if (video && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        photo.hidden = true; video.hidden = false;
        video.muted = true; video.autoplay = true;
        var moving = false, swapped = false;
        var tryPlay = function () { if (swapped || !video.paused) return; var p = video.play(); if (p && p.catch) p.catch(function () {}); };
        video.addEventListener('timeupdate', function () { if (video.currentTime > 0.2) moving = true; });
        ['canplay', 'suspend'].forEach(function (n) { video.addEventListener(n, tryPlay); });
        ['pageshow', 'touchend', 'click'].forEach(function (n) { window.addEventListener(n, tryPlay, { passive: true }); });
        document.addEventListener('visibilitychange', function () { if (!document.hidden) tryPlay(); });
        tryPlay();
        // Some phones refuse to start videos (iPhone Low Power Mode). A moving picture is always allowed, so show that instead.
        var check = function () {
          if (moving || swapped) return;
          if (document.hidden) { setTimeout(check, 3000); return; }
          var pic = new Image();
          pic.onload = function () {
            if (moving) return;
            swapped = true; video.pause();
            photo.src = pic.src; photo.alt = video.getAttribute('aria-label'); photo.hidden = false; video.hidden = true;
          };
          pic.src = '/img/hero-drizzle.webp';
        };
        setTimeout(check, 3000);
      }
      document.body.classList.add('hero-ready');
    });
  })();

  // ---------- Order page ----------
  var bowlsEl = $('[data-bowls]');
  if (bowlsEl && HY.menu) {
    var CART_KEY = 'hy-cart-v1';
    var state = { qty: {}, mode: null };
    try { var saved = JSON.parse(localStorage.getItem(CART_KEY) || 'null'); if (saved && saved.qty) { state.qty = saved.qty; state.day = saved.day || null; } } catch (e) {}
    // Delivery vs pickup is always an active choice on each visit (nothing pre-selected).
    var save = function () { try { localStorage.setItem(CART_KEY, JSON.stringify(state)); } catch (e) {} };
    var all = HY.menu.bowls.concat(HY.menu.extras);
    var byId = {}; all.forEach(function (i) { byId[i.id] = i; });

    var qtyControls = function (item) {
      return '<div class="qty"><button type="button" data-dec="' + item.id + '" aria-label="Remove one ' + escapeHtml(item.name) + '">−</button>' +
        '<output aria-live="polite" data-q="' + item.id + '">0</output>' +
        '<button type="button" class="plus" data-inc="' + item.id + '" aria-label="Add one ' + escapeHtml(item.name) + '">+</button></div>';
    };
    bowlsEl.innerHTML = HY.menu.bowls.map(function (b) {
      return '<article class="card" id="' + b.id + '" data-item="' + b.id + '">' +
        '<img src="' + BASE + 'img/' + b.image + '.webp" alt="' + escapeHtml(b.name) + '" class="card-img" width="700" height="525" loading="lazy">' +
        '<div class="card-title"><h3>' + escapeHtml(b.name) + '</h3><span class="price">' + money(b.price) + '</span></div>' +
        '<p>' + escapeHtml(b.description) + '</p>' + qtyControls(b) + '</article>';
    }).join('');
    $('[data-extras]').innerHTML = HY.menu.extras.map(function (x) {
      return '<div class="extra-row" id="' + x.id + '" data-item="' + x.id + '">' + (x.image ? '<img src="' + BASE + 'img/' + x.image + '.webp" alt="" width="64" height="64" loading="lazy">' : '') +
        '<div class="info"><strong>' + escapeHtml(x.name) + '</strong><span>' + escapeHtml([x.subtitle, (x.size || '').replace(' ', '\u00a0')].filter(Boolean).join(' · ')) + '</span></div>' +
        '<span class="price">' + money(x.price) + '</span>' + qtyControls(x) + '</div>';
    }).join('');

    var modeNote = $('[data-mode-note]');
    var zipField = $('[data-zip-field]'), zipInput = $('[data-zip]'), zipMsg = $('[data-zip-msg]');
    var zips = (HY.site.deliveryZips || []).map(String);
    if (state.zip) zipInput.value = state.zip;
    // 'ok' when delivery can go ahead, 'incomplete' while the ZIP isn't 5 digits yet, 'no' when we don't deliver there.
    var zipStatus = function () {
      if (state.mode !== 'delivery' || !zips.length) return 'ok';
      var z = state.zip || '';
      if (z.length < 5) return 'incomplete';
      return zips.indexOf(z) !== -1 ? 'ok' : 'no';
    };
    var fulfil = $('[data-fulfil]');
    var nextLong = next ? next.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : 'Sunday';
    // The customer picks one of the open days; the first one is chosen to start with.
    var extras = null, daysLoaded = false, sundayIso = next ? iso(next) : null;
    var dayPick = $('[data-day-pick]'), dayOpts = $('[data-day-options]');
    var dayMsg = document.createElement('p'); dayMsg.className = 'fulfil-note'; dayMsg.hidden = true;
    if (dayPick) dayPick.appendChild(dayMsg);
    var inText = function (d) { var n = dayLabel(d, false); return n === 'Today' || n === 'Tomorrow' ? n.toLowerCase() : n; };
    var isExtra = function () { return !!(extras && state.day && state.day !== sundayIso && extras.days.indexOf(state.day) !== -1); };
    var remFor = function () { return (extras.remainingByDay && extras.remainingByDay[state.day]) || extras.remaining || {}; };
    var noDays = function () { return openDaysOnly && daysLoaded && !extras; };
    // What an item says when it isn't offered on the chosen day: another open day that has it, if any.
    var elsewhere = function (id) {
      if (sundayIso) return 'Sunday only';
      var o = extras.days.filter(function (d) { return ((extras.remainingByDay || {})[d] || {})[id] > 0; })[0];
      return o ? 'Available ' + inText(o) : 'Not available ' + inText(state.day);
    };
    var limitFor = function (id) { return !isExtra() || (extras.unlimited || []).indexOf(id) !== -1 ? 50 : (remFor()[id] || 0); };
    var dayLong = function () { return isExtra() ? new Date(state.day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : nextLong; };
    var pickupWin = function () { return isExtra() ? extras.window : HY.site.pickupWindow; };
    var deliveryWin = function () { return isExtra() ? (extras.window ? 'between ' + extras.window.replace(/\s*[–-]\s*/, ' and ') : '') : HY.site.deliveryWindow; };
    // Keep the cart within what's left for the chosen day; say what changed.
    var fitCart = function () {
      if (!isExtra()) { dayMsg.hidden = true; return; }
      var cut = [];
      all.forEach(function (i) {
        var q = state.qty[i.id] || 0, lim = limitFor(i.id);
        if (q > lim) { state.qty[i.id] = lim; cut.push(lim ? 'only ' + lim + ' × ' + i.name : i.name + ' (' + elsewhere(i.id).replace(/^./, function (c) { return c.toLowerCase(); }) + ')'); }
      });
      dayMsg.hidden = !cut.length;
      dayMsg.textContent = cut.length ? 'We changed your order for ' + inText(state.day) + ': ' + cut.join(', ') + '.' : '';
    };
    var renderDays = function () {
      if (!dayPick) return;
      dayPick.hidden = !extras;
      if (!extras) return;
      var opts = extras.days.map(function (d) {
        return { d: d, top: dayLabel(d, true), sub: openDaysOnly && !extras.holiday ? (extras.window || '') : (extras.holiday ? (extras.holiday.discountPercent ? extras.holiday.discountPercent + '% off · ' : 'Limited · ') : 'Limited · ') + (extras.window || '') };
      }).concat(sundayIso ? [{ d: sundayIso, top: nextLong, sub: 'Full menu' }] : []);
      dayOpts.innerHTML = opts.map(function (o) {
        var on = (state.day || sundayIso) === o.d;
        return '<button type="button" class="fulfil-opt' + (o.d !== sundayIso ? ' opt-extra' : '') + '" aria-pressed="' + on + '" data-day="' + o.d + '"><strong>' + escapeHtml(o.top) + '</strong><span>' + escapeHtml(o.sub) + '</span></button>';
      }).join('');
    };
    var render = function () {
      var dOnly = isExtra() && extras.holiday && extras.holiday.deliveryOnly;
      if (dOnly && state.mode !== 'delivery') state.mode = 'delivery';
      var mh = $('[data-mode-hint]'); if (mh) { if (!mh.getAttribute('data-orig')) mh.setAttribute('data-orig', mh.innerHTML); mh.innerHTML = dOnly ? 'Choose your bowls below. Christmas-week orders are <strong>delivery only ($8)</strong>.' : mh.getAttribute('data-orig'); }
      $$('[data-mode="pickup"]').forEach(function (b) { b.hidden = !!dOnly; });
      var lines = [], sub = 0, count = 0;
      all.forEach(function (i) {
        var q = noDays() ? 0 : state.qty[i.id] || 0;
        var out = $('[data-q="' + i.id + '"]'); if (out) out.textContent = q;
        var el = $('[data-item="' + i.id + '"]');
        if (el && !el.classList.contains('is-out')) {
          var lim = limitFor(i.id), lab = $('.day-limit', el);
          if (!lab) { lab = document.createElement('span'); lab.className = 'day-limit'; var ctl = $('.qty', el); if (ctl) ctl.parentNode.insertBefore(lab, ctl); }
          lab.hidden = !isExtra() || lim >= 50;
          lab.textContent = !isExtra() ? '' : lim > 0 ? 'Only ' + lim + ' available ' + inText(state.day) : extras.holiday ? 'Not available that day' : elsewhere(i.id);
          el.classList.toggle('is-day-out', isExtra() && lim === 0);
          var inc = $('[data-inc="' + i.id + '"]'); if (inc) inc.disabled = isExtra() && q >= lim;
        }
        if (q > 0) { lines.push('<div><span>' + q + ' × ' + escapeHtml(i.name) + '</span><span>' + money(q * i.price) + '</span></div>'); sub += q * i.price; count += q; }
      });
      $('[data-lines]').innerHTML = lines.join('');
      $('[data-empty]').hidden = count > 0;
      var fee = state.mode === 'delivery' && count > 0 ? (HY.site.deliveryFee || 0) : 0;
      var rate = HY.site.taxRate || 0;
      var pct = isExtra() && extras.holiday ? (extras.holiday.discountPercent || 0) : 0;
      var disc = Math.round(sub * pct) / 100;                   // promo comes off the food, not delivery
      var taxCents = Math.round((sub - disc + fee) * rate);    // dollars × percent = cents
      var total = sub - disc + fee + taxCents / 100;
      $('[data-subtotal]').textContent = money(sub);
      var dRow = $('[data-disc-row]');
      if (dRow) { dRow.hidden = !disc; $('[data-disc-label]').textContent = (extras && extras.holiday && extras.holiday.name ? extras.holiday.name + ' ' : '') + pct + '% off'; $('[data-disc]').textContent = '−$' + disc.toFixed(2); }
      $('[data-fee-row]').hidden = !fee;
      $('[data-fee]').textContent = money(fee);
      $('[data-tax-label]').textContent = 'Sales tax (' + rate + '%)';
      $('[data-tax]').textContent = '$' + (taxCents / 100).toFixed(2);
      $('[data-total]').textContent = '$' + total.toFixed(2);
      $('[data-total-note]').textContent = state.mode === 'delivery' ? 'Delivery on ' + dayLong()
        : state.mode === 'pickup' ? 'Pickup in ' + HY.site.pickupLocation + ' on ' + dayLong() : '';
      $$('[data-next-day]').forEach(function (el) { el.textContent = isExtra() ? ' · ' + dayLabel(state.day, false) : (next ? ' · ' + next.toLocaleDateString('en-US', { weekday: 'long' }) : ''); });
      $$('[data-day]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-day') === (isExtra() ? state.day : sundayIso))); });
      var closed = HY.site.ordersOpen === false || !(next || isExtra());
      document.body.classList.toggle('no-days', noDays());
      var btn = $('[data-checkout]');
      var zs = zipStatus();
      btn.disabled = count === 0 || closed || zs === 'no';
      btn.textContent = count > 0 && !state.mode ? 'Choose delivery or pickup'
        : count > 0 && zs === 'incomplete' ? 'Enter your delivery ZIP code'
        : count > 0 && zs === 'no' ? 'Delivery not available for this ZIP' : 'Checkout securely';
      zipField.hidden = state.mode !== 'delivery' || !zips.length;
      zipMsg.className = 'zip-msg' + (zs === 'ok' && state.zip ? ' ok' : zs === 'no' ? ' no' : '');
      zipMsg.textContent = zs === 'no' ? 'Sorry, we don\'t deliver to ' + state.zip + ' yet. Choose free pickup in ' + HY.site.pickupLocation.replace(/, NC$/, '') + ' instead.'
        : zs === 'ok' && state.zip ? '✓ We deliver to ' + state.zip + '.' : '';
      fulfil.classList.toggle('needs-choice', count > 0 && !state.mode);
      $$('[data-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === state.mode)); });
      modeNote.hidden = !state.mode;
      modeNote.textContent = state.mode === 'delivery'
        ? 'We deliver on ' + dayLong() + (deliveryWin() ? ', ' + deliveryWin() : '') + '. Not home? Leave a cooler outside. You\'ll enter your address at checkout.'
        : state.mode === 'pickup' ? 'Pick up in ' + HY.site.pickupLocation + ' on ' + dayLong() + (pickupWin() ? ', ' + pickupWin() : '') + '. We\'ll email you the address as soon as your order is ready.' : '';
      var bar = $('[data-mobile-bar]');
      if (bar) { bar.hidden = count === 0; document.body.classList.toggle('has-bar', count > 0); $('[data-bar-count]').textContent = count + (count === 1 ? ' item' : ' items'); $('[data-bar-total]').textContent = '$' + total.toFixed(2); }
      save();
    };
    var closedEl = $('[data-orders-closed]');
    if (closedEl && (HY.site.ordersOpen === false || (!next && !openDaysOnly))) { closedEl.hidden = false; closedEl.textContent = HY.site.ordersClosedMessage; }

    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-inc],[data-dec],[data-mode],[data-day]');
      if (!t || t.disabled) return;
      if (t.hasAttribute('data-mode')) state.mode = t.getAttribute('data-mode');
      else if (t.hasAttribute('data-day')) { state.day = t.getAttribute('data-day'); fitCart(); }
      else {
        var id = t.getAttribute('data-inc') || t.getAttribute('data-dec');
        var q = (state.qty[id] || 0) + (t.hasAttribute('data-inc') ? 1 : -1);
        state.qty[id] = Math.max(0, Math.min(limitFor(id), q));
      }
      render();
    });

    // Arriving from "Add to order" on the homepage (/order/#sabich): add one and scroll to it.
    if (location.hash && byId[location.hash.slice(1)]) {
      var hid = location.hash.slice(1);
      if (!state.qty[hid]) state.qty[hid] = 1;
      history.replaceState(null, '', location.pathname);
    }
    var noteEl = $('[data-order-note]'), noteCount = $('[data-note-count]');
    if (noteEl) {
      if (state.note) noteEl.value = state.note;
      var showCount = function () { noteCount.textContent = noteEl.value.length + ' / 250'; };
      showCount();
      noteEl.addEventListener('input', function () { state.note = noteEl.value.slice(0, 250); showCount(); save(); });
    }
    var showExtras = function (x) {
      extras = x; daysLoaded = !daysFailed;
      if (closedEl && openDaysOnly && HY.site.ordersOpen !== false) {
        closedEl.hidden = !!x;
        closedEl.textContent = daysFailed ? "We couldn't load the open days. Please refresh the page." : noDaysText();
      }
      if (extras && state.day && extras.days.indexOf(state.day) === -1) state.day = null;
      if (!extras) state.day = null;
      if (extras && (extras.holiday || openDaysOnly) && !state.day) state.day = extras.days[0];
      var note = $('[data-extras-note]');
      if (note) {
        note.hidden = !extras || (openDaysOnly && !extras.holiday);   // the day buttons already say it
        if (extras && extras.holiday) {
          var head = $('[data-order-head]');
          if (head) {
            var ld = function (d) { return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }); };
            $('h1', head).textContent = (extras.holiday.name || 'Holiday') + ' preorders';
            $('p', head).innerHTML = (extras.holiday.deliveryOnly ? 'Delivery ' : 'Pickup or delivery ') + escapeHtml(extras.days.length > 1 ? ld(extras.days[0]) + ' – ' + ld(extras.days[extras.days.length - 1]) : ld(extras.days[0])) +
              '. Every bowl includes warm pita. <strong>Order by 11:59 PM the night before.</strong>';
          }
          var hn = extras.days.map(function (d) { return dayLabel(d, true); });
          note.innerHTML = '<strong>' + escapeHtml(extras.holiday.name || 'Holiday') + ' preorders for ' + escapeHtml(hn.join(', ')) + '.</strong> ' + (extras.holiday.deliveryOnly ? 'Delivery only' : 'Pickup or delivery') +
            (extras.window ? ', ' + escapeHtml(extras.window) : '') + '. Each day closes at 11:59 PM the night before.' +
            (extras.holiday.discountPercent ? ' <strong>' + extras.holiday.discountPercent + '% off' + (extras.holiday.code ? ' (code ' + escapeHtml(extras.holiday.code) + ')' : '') + ' is taken off automatically</strong>, no need to enter it.' : '') +
            ' Choose the day in your order summary.';
        } else if (extras) {
          var names = extras.days.map(function (d) { return dayLabel(d, true); });
          note.innerHTML = '<strong>Available ' + escapeHtml(names.join(' and ').replace(/Today/g, 'today').replace(/Tomorrow/g, 'tomorrow')) + '.</strong> Hummus bowls for pickup or delivery' +
            (extras.window ? ', ' + escapeHtml(extras.window) : '') + ', in limited quantities. Choose the day in your order summary.';
        }
      }
      fitCart(); renderDays(); render();
    };
    extrasPromise.then(function (x) {
      showExtras(x);
      // From the homepage's "Check out" button: go straight to the order summary.
      if (location.hash === '#summary' && $('.order-side').offsetParent) $('#summary').scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    zipInput.addEventListener('input', function () {
      var v = zipInput.value.replace(/\D/g, '').slice(0, 5);
      if (zipInput.value !== v) zipInput.value = v;
      state.zip = v; render();
    });
    render();

    var checkout = $('[data-checkout]');
    var errEl = $('[data-checkout-error]');
    var dropUnavailable = function (ids) {
      markUnavailable(ids);
      var removed = ids.filter(function (id) { return state.qty[id] > 0; });
      removed.forEach(function (id) { state.qty[id] = 0; });
      if (removed.length) {
        errEl.textContent = 'We took ' + removed.map(function (id) { return byId[id].name; }).join(' and ') +
          ' out of your order. ' + (removed.length > 1 ? 'They aren\'t' : 'It isn\'t') + ' available this week.';
        errEl.hidden = false;
      }
      render();
    };
    if (!openDaysOnly) loadAvailability(dropUnavailable);
    // Coming back from the page-load fallback with a problem (see viaPage below).
    try {
      if (new URLSearchParams(window.location.search).get('checkout_error')) {
        var ck = /(?:^|;\s*)hy_checkout_error=([^;]+)/.exec(document.cookie);
        var backErr = ck ? decodeURIComponent(ck[1]) : 'Checkout is temporarily unavailable.';
        document.cookie = 'hy_checkout_error=; Max-Age=0; Path=/order/; Secure; SameSite=Lax';
        errEl.textContent = backErr + ' Please try again, or email alon@hummusyall.com.';
        errEl.hidden = false;
        history.replaceState(null, '', window.location.pathname + window.location.hash);
      }
    } catch (err) {}
    checkout.addEventListener('click', function () {
      errEl.hidden = true;
      if (!state.mode) {
        fulfil.classList.add('needs-choice');
        fulfil.scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('.fulfil-opt', fulfil).focus({ preventScroll: true });
        return;
      }
      if (zipStatus() === 'incomplete') { zipInput.focus(); zipField.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      checkout.disabled = true; checkout.textContent = 'Opening secure checkout…';
      var items = Object.keys(state.qty).filter(function (k) { return state.qty[k] > 0 && byId[k]; }).map(function (k) { return { id: k, qty: state.qty[k] }; });
      var payload = JSON.stringify({ items: items, mode: state.mode, day: isExtra() ? state.day : '', zip: state.mode === 'delivery' ? state.zip || '' : '', note: (state.note || '').trim() });
      // If the answer isn't JSON (e.g. a Cloudflare security check page), send the same order as a
      // normal page load instead: the browser can pass the check and the server redirects to Square.
      var viaPage = function () {
        var f = document.createElement('form');
        f.method = 'POST'; f.action = '/api/checkout'; f.style.display = 'none';
        var inp = document.createElement('input'); inp.type = 'hidden'; inp.name = 'payload'; inp.value = payload;
        f.appendChild(inp); document.body.appendChild(f); f.submit();
      };
      fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload })
        .then(function (r) {
          return r.text().then(function (t) {
            var j; try { j = JSON.parse(t); } catch (err) { j = null; }
            return { ok: r.ok, j: j };
          });
        })
        .then(function (res) {
          if (!res.j) { viaPage(); return; }
          if (res.j && res.j.unavailable) { markUnavailable(res.j.unavailable); res.j.unavailable.forEach(function (id) { state.qty[id] = 0; }); }
          if (res.j && res.j.remaining && extras) { extras.remaining = res.j.remaining; if (extras.remainingByDay && state.day) extras.remainingByDay[state.day] = res.j.remaining; extras.unlimited = res.j.unlimited || extras.unlimited; fitCart(); render(); }
          if (res.j && res.j.dayClosed) { fetch('/api/extras', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { showExtras(j.extras || null); }).catch(function () {}); }
          if (!res.ok || !res.j.url) throw new Error(res.j && res.j.error || 'Checkout is not available right now.');
          window.location.href = res.j.url;
        })
        .catch(function (e) {
          // Network-level failure (no answer at all): try once more as a normal page load.
          if (e instanceof TypeError) { viaPage(); return; }
          errEl.textContent = (e && e.message ? e.message : 'We couldn\'t reach checkout.') + ' Please try again, or email ' + 'alon@hummusyall.com' + '.';
          errEl.hidden = false; checkout.textContent = 'Checkout securely'; render();
        });
    });
  }

  // ---------- Forms (catering inquiry, job applications, email sign-up) ----------
  $$('form[data-form]').forEach(function (form) {
    var status = $('.form-status', form);
    // ?src=indeed (etc.) on the link: remember where the applicant came from and preselect "How did you hear about us?"
    var src = (new URLSearchParams(location.search).get('src') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    var srcInput = $('input[name="source"]', form);
    if (src && srcInput) {
      srcInput.value = src;
      var opt = $('select[name="heardFrom"] option[data-src="' + src + '"]', form);
      if (opt) opt.selected = true;
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var firstBad = $$('[required]', form).filter(function (f) { return !f.value.trim() || (f.type === 'email' && !/^\S+@\S+\.\S+$/.test(f.value)); })[0];
      if (!firstBad) firstBad = $$('fieldset[data-required]', form).filter(function (fs) { return !$('input:checked', fs); }).map(function (fs) { return $('input', fs); })[0];
      $$('[aria-invalid]', form).forEach(function (f) { f.removeAttribute('aria-invalid'); });
      if (firstBad) {
        firstBad.setAttribute('aria-invalid', 'true'); firstBad.focus();
        status.className = 'form-status err'; status.textContent = form.getAttribute('data-form') === 'signup' ? 'Please enter your email address.' : 'Please fill in the required fields marked with *.'; status.hidden = false; return;
      }
      var data = { form: form.getAttribute('data-form') };
      new FormData(form).forEach(function (v, k) { data[k] = data[k] ? [].concat(data[k], v) : v; });
      var btn = $('button[type="submit"]', form); var label = btn.textContent;
      btn.disabled = true; btn.textContent = 'Sending…';
      fetch('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { if (!r.ok) throw new Error(); form.reset(); if (srcInput) srcInput.value = src; status.className = 'form-status ok'; status.textContent = form.getAttribute('data-thanks') || 'Thank you! We got your message and will be in touch soon.'; })
        .catch(function () { status.className = 'form-status err'; status.innerHTML = 'Sorry, that didn\'t go through. Please email us at <a href="mailto:alon@hummusyall.com">alon@hummusyall.com</a>.'; })
        .finally(function () { status.hidden = false; btn.disabled = false; btn.textContent = label; });
    });
  });
})();
