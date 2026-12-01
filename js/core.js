// Kseniia's Coffee Countdown — shared rules (window.CC).
// Used by BOTH index.html (public site) and admin.html. Business rules live
// here and only here; see claude/architecture.md, section 4.
//
// Card state:
//   open     — Kseniia has published scores for the day (date does not matter)
//   brewing  — no scores yet, but the day has started in Central European Time
//   locked   — the day has not started yet in Central European Time
//
// Plain script, no build step: works on GitHub Pages and opened from disk.
(function (root) {
  'use strict';

  var TZ = 'Europe/Amsterdam';
  var YEAR = 2026, MONTH = 12, DAYS = 24;
  var SC = ['acidity', 'sweetness', 'balance', 'flavor'];

  // ---- dates (always Europe/Amsterdam, never the visitor's local time) ----
  // A date is handled as an integer key YYYYMMDD so there are no timezone
  // surprises in comparisons.
  function keyFromParts(y, m, d) { return y * 10000 + m * 100 + d; }
  function dayKey(day) { return keyFromParts(YEAR, MONTH, day); }

  // ?preview=YYYY-MM-DD overrides "today" for viewing only.
  function previewKey(search) {
    var m = /[?&]preview=(\d{4})-(\d{2})-(\d{2})/.exec(search || '');
    return m ? keyFromParts(+m[1], +m[2], +m[3]) : null;
  }
  function todayKey(search) {
    var pv = previewKey(search);
    if (pv) return pv;
    try {
      var s = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(new Date());                       // "2026-12-01"
      var p = s.split('-');
      return keyFromParts(+p[0], +p[1], +p[2]);
    } catch (e) {                                   // very old browser: fall back to UTC+1
      var t = new Date(Date.now() + 3600000);
      return keyFromParts(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
    }
  }
  function dayStarted(day, tKey) { return tKey >= dayKey(day); }

  // Progress label: 0 = not started, 1..24 = current day, 25 = finished.
  function currentDay(tKey) {
    if (tKey < dayKey(1)) return 0;
    if (tKey > dayKey(DAYS)) return DAYS + 1;
    return tKey - dayKey(0);
  }

  // ---- lot rules ----
  function hasScores(lot) { return !!(lot && lot.scores); }
  function dayState(lot, day, tKey) {
    if (hasScores(lot)) return 'open';
    return dayStarted(day, tKey) ? 'brewing' : 'locked';
  }
  function total(scores, recipeFit) {
    var sum = 0;
    for (var i = 0; i < SC.length; i++) sum += +scores[SC[i]];
    return Math.round((sum + (recipeFit === false ? 4 : 0)) * 10) / 10;
  }
  function notesList(lot) {
    return String((lot && (lot.myNotes || lot.flavorNotes)) || '')
      .split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function lotFor(lots, day) {
    for (var i = 0; i < lots.length; i++) if (lots[i] && lots[i].day === day) return lots[i];
    return null;
  }

  // Returns a list of human-readable problems (empty = OK).
  function validateLots(lots) {
    var problems = [], seen = {};
    if (!Array.isArray(lots)) return ['LOTS не является массивом'];
    lots.forEach(function (l, i) {
      if (!l || typeof l.day !== 'number' || l.day < 1 || l.day > DAYS) { problems.push('запись #' + (i + 1) + ': неверный day'); return; }
      if (seen[l.day]) problems.push('Day ' + l.day + ': повторяется');
      seen[l.day] = true;
      if (l.scores) {
        SC.forEach(function (k) {
          var v = l.scores[k];
          if (typeof v !== 'number' || isNaN(v) || v < 0 || v > 10) problems.push('Day ' + l.day + ': ' + k + ' должно быть числом 0–10');
        });
      }
    });
    return problems;
  }

  // ---- public snapshot ----
  // Built by admin.html on every publish and written to data/site.js.
  // Contains ONLY published (open) days, with totals and rankings already
  // computed, so the public site just renders it.
  function buildSnapshot(lots, media) {
    var days = [];
    for (var d = 1; d <= DAYS; d++) {
      var l = lotFor(lots, d);
      if (!hasScores(l)) continue;
      var s = {};
      SC.forEach(function (k) { s[k] = +l.scores[k]; });
      days.push({
        day: d,
        name: l.name || '',
        notes: notesList(l),
        scores: s,
        recipeFit: l.recipeFit !== false,
        total: total(s, l.recipeFit),
        variety: l.variety || '', process: l.process || '', region: l.region || '',
        method: l.method || '',
        impression: l.impression || ''
      });
    }
    var top5 = days.slice()
      .sort(function (a, b) { return b.total - a.total || a.day - b.day; })
      .slice(0, 5)
      .map(function (x) { return x.day; });
    return {
      version: 1,
      generatedAt: new Date().toISOString(),
      openCount: days.length,
      top5: top5,
      days: days,
      media: (media || []).map(function (m) { return { day: m.day, caption: m.caption || '', file: m.file }; })
    };
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Load a data script without the 10-minute GitHub Pages cache: each visit
  // asks for a unique URL. (On file:// the query is skipped.)
  function loadData(path, cb) {
    var s = document.createElement('script');
    var bust = /^https?:/.test(location.protocol) ? ('?v=' + Date.now()) : '';
    s.src = path + bust;
    s.onload = function () { cb(null); };
    s.onerror = function () { cb(new Error('Не удалось загрузить ' + path)); };
    document.head.appendChild(s);
  }

  root.CC = {
    TZ: TZ, YEAR: YEAR, MONTH: MONTH, DAYS: DAYS, SCORE_KEYS: SC,
    dayKey: dayKey, todayKey: todayKey, dayStarted: dayStarted, currentDay: currentDay,
    hasScores: hasScores, dayState: dayState, total: total, notesList: notesList,
    lotFor: lotFor, validateLots: validateLots, buildSnapshot: buildSnapshot,
    escapeHtml: escapeHtml, loadData: loadData
  };
})(typeof window !== 'undefined' ? window : globalThis);
