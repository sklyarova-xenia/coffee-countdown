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

  // ---- Golden Ticket (letter hunt): dates only ----
  // The answer phrase and the full schedule are never in this repository.
  // Letters arrive a few days at a time in data/drops.js (see below).
  var GT = { LETTERS: 19, START: 4, RULES_UNTIL: 6, LAST_DAY: 26 }; // days of December
  // 'before' (until Dec 3) · 'on' (Dec 4–26) · 'over' (from Dec 27)
  function huntPhase(tKey) {
    if (tKey < dayKey(GT.START)) return 'before';
    return tKey > dayKey(GT.LAST_DAY) ? 'over' : 'on';
  }
  function rulesAutoOpen(tKey) { return tKey >= dayKey(GT.START) && tKey <= dayKey(GT.RULES_UNTIL); }

  // ---- Golden Ticket drops: data/drops.js (window.DROPS) ----
  // The file holds only the current round (a few days). Letters are stored as
  // 4-character codes, never plain: [noise][letter shifted by day][noise][check].
  // The same letter looks different on different days; a mistyped code fails
  // the check and is skipped. This hides letters from casual readers of the
  // source, not from someone who runs this function. Finished letters keep
  // their entry with c:"" so "Letters revealed" still counts them.
  // Gifts and offers carry their content in "p" (base64 JSON) so it does not
  // spoil the surprise in the file; they stay locked unless opts.gifts is true.
  var SPOTS = {
    page: ['header', 'top5', 'calendar', 'photos', 'legend', 'footer', 'banner'],
    card: ['name', 'notes', 'about', 'brewed', 'impression'],
    photo: ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'top', 'left', 'right']
  };
  function mod26(n) { return ((n % 26) + 26) % 26; }
  function encodeLetter(letter, day, rnd) {
    rnd = rnd || Math.random;
    var L = String(letter || '').toUpperCase().charCodeAt(0) - 65;
    if (!(L >= 0 && L < 26) || String(letter).length !== 1) throw new Error('letter must be A–Z');
    var v = mod26(L + 7 * day + 11), chk = mod26(v * 3 + day);
    var noise = function () { return String.fromCharCode(97 + Math.floor(rnd() * 26)); };
    return noise() + String.fromCharCode(97 + v) + noise() + String.fromCharCode(97 + chk);
  }
  function decodeLetter(code, day) {
    if (!/^[a-z]{4}$/.test(code || '')) return '';
    var v = code.charCodeAt(1) - 97, chk = code.charCodeAt(3) - 97;
    if (chk !== mod26(v * 3 + day)) return '';
    return String.fromCharCode(65 + mod26(v - 7 * day - 11));
  }
  function decodePayload(p) {
    try {
      var bin = atob(p), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) { return null; }
  }
  function cleanText(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
  function httpsOnly(v) { return typeof v === 'string' && /^https:\/\/[^\s"'<>]+$/.test(v) ? v : ''; }
  function spotOk(place, spot, type) {
    if (!SPOTS[place] || SPOTS[place].indexOf(spot) < 0) return false;
    return spot === 'banner' ? type === 'offer' : true;
  }
  // Drops use the real Amsterdam date: ?preview= works only when the site is
  // opened locally, so on the live site nobody can preview the rest of a round.
  function dropsTodayKey(search, host) {
    return /^(127\.0\.0\.1|localhost)$/.test(host || '') ? todayKey(search) : todayKey('');
  }
  // DROPS + published days (array of day numbers) + date → what to show now.
  function liveDrops(DROPS, openDays, tKey, opts) {
    opts = opts || {};
    var open = {}, out = { total: GT.LETTERS, revealed: 0, drops: [] };
    (openDays || []).forEach(function (d) { open[d] = true; });
    if (!DROPS || typeof DROPS !== 'object') return out;
    if (DROPS.total > 0 && DROPS.total <= 40) out.total = DROPS.total;
    var on = huntPhase(tKey) === 'on';
    (Array.isArray(DROPS.letters) ? DROPS.letters : []).forEach(function (e) {
      if (!e || typeof e.day !== 'number' || e.day < 1 || e.day > DAYS || !spotOk(e.place, e.spot, 'letter')) return;
      var started = open[e.day] && tKey >= dayKey(e.day);
      if (started) out.revealed++;
      var letter = e.c ? decodeLetter(e.c, e.day) : '';
      var lastKey = (typeof e.last === 'number' && e.last > e.day && e.last <= GT.LAST_DAY) ? dayKey(e.last) : dayKey(e.day) + 1; // optional e.last: a letter may stay longer
      if (on && letter && started && tKey <= lastKey)
        out.drops.push({ type: 'letter', day: e.day, letter: letter, place: e.place, spot: e.spot });
    });
    out.revealed = Math.min(out.revealed, out.total);
    if (!opts.gifts) return out;
    (Array.isArray(DROPS.gifts) ? DROPS.gifts : []).forEach(function (e) {
      if (!e || (e.type !== 'gift' && e.type !== 'offer') || !spotOk(e.place, e.spot, e.type)) return;
      var from = keyFromIsoDate(e.from), until = keyFromIsoDate(e.until);
      if (!from || !until || tKey < from || tKey > until) return;
      if (e.place !== 'page' && !(open[e.day] && typeof e.day === 'number')) return; // its card/photo is not on the site yet
      var c = decodePayload(e.p);
      var title = c && cleanText(c.title, 90);
      if (!title) return;
      var d = { type: e.type, id: cleanText(e.id, 40) || e.type, place: e.place, spot: e.spot, title: title,
        body: (Array.isArray(c.body) ? c.body : [c.body]).map(function (x) { return cleanText(x, 600); }).filter(Boolean).slice(0, 12) };
      if (e.place !== 'page') d.day = e.day;
      if (httpsOnly(c.image)) d.image = c.image;
      if (httpsOnly(c.link)) { d.link = c.link; d.linkText = cleanText(c.linkText, 40) || 'Open'; }
      if (cleanText(c.code, 40)) d.code = cleanText(c.code, 40);
      if (cleanText(c.label, 70)) d.label = cleanText(c.label, 70); // gift shown as a pill under the progress bar
      out.drops.push(d);
    });
    return out;
  }
  // ---- planning a round (used by admin.html and tools/encode-round.mjs) ----
  // Text, one letter per line:  [day] LETTER [place spot]
  //   "10 C page top5"  ·  "C page top5" (next free day)  ·  "C" (next free day, spot from SAFE_SPOTS)
  // Lines starting with # and a "Golden Ticket" heading are ignored.
  // Spots that always exist on a published day, used when no spot is given:
  var SAFE_SPOTS = [['page', 'header'], ['card', 'name'], ['page', 'top5'], ['card', 'about'],
    ['page', 'legend'], ['page', 'calendar'], ['card', 'notes'], ['page', 'footer']];
  function dayOfKey(tKey) { return tKey >= dayKey(1) && tKey <= dayKey(DAYS) ? tKey - dayKey(0) : (tKey < dayKey(1) ? 0 : DAYS + 1); }
  // drops: current DROPS (or null) · text: the round · tKey: today · opts.mediaDays: days that have a photo
  // → { next, added:[{day,letter,place,spot}], replaced:[day], blanked, errors:[], warnings:[] }
  function planRound(drops, text, tKey, opts) {
    opts = opts || {};
    var cur = drops && typeof drops === 'object' ? drops : {};
    var total = cur.total > 0 ? cur.total : GT.LETTERS;
    var old = Array.isArray(cur.letters) ? cur.letters.filter(function (e) { return e && typeof e.day === 'number'; }) : [];
    var res = { added: [], replaced: [], blanked: 0, errors: [], warnings: [] };
    var todayDay = dayOfKey(tKey);
    var lastPlanned = old.reduce(function (m, e) { return Math.max(m, e.day); }, 0);
    var nextDay = Math.max(lastPlanned + 1, todayDay, GT.START);
    var items = [];
    String(text || '').replace(/\r/g, '').split('\n').forEach(function (raw, i) {
      var line = raw.replace(/#.*/, '').replace(/[·:,|—–]/g, ' ').trim();
      if (!line || /^(golden\s*ticket|letters|буквы)$/i.test(line)) return;
      var words = line.split(/\s+/), where = 'строка ' + (i + 1);
      var day = /^\d{1,2}$/.test(words[0]) ? +words.shift() : null;
      var token = words.shift() || '';
      if (/^[A-Za-z]{2,}$/.test(token) && !words.length) {        // a whole word: one letter per day, spots from SAFE_SPOTS
        token.split('').forEach(function (ch, j) { items.push({ where: where, day: day === null ? null : day + j, letter: ch, place: null, spot: null }); });
        return;
      }
      items.push({ where: where, day: day, letter: token, place: words[0] ? words[0].toLowerCase() : null, spot: words[1] ? words[1].toLowerCase() : null });
    });
    items.forEach(function (it) {
      var where = it.where, day = it.day, letter = it.letter, place = it.place, spot = it.spot;
      if (!/^[A-Za-z]$/.test(letter)) return res.errors.push(where + ': нужна одна латинская буква (A–Z), а не «' + letter + '»');
      if (day === null) day = nextDay;
      if (day < 1 || day > DAYS) return res.errors.push(where + ': день ' + day + ' вне календаря (1–24)');
      if (tKey > dayKey(day) + 1) return res.errors.push(where + ': день ' + day + ' уже прошёл');
      if (res.added.some(function (a) { return a.day === day; })) return res.errors.push(where + ': день ' + day + ' дважды');
      if (!place) {
        var prev = res.added.length ? res.added[res.added.length - 1] : old.filter(function (e) { return e.day === day - 1; })[0];
        var k = (day - 1) % SAFE_SPOTS.length;
        if (prev && SAFE_SPOTS[k][0] === prev.place && SAFE_SPOTS[k][1] === prev.spot) k = (k + 1) % SAFE_SPOTS.length;
        place = SAFE_SPOTS[k][0]; spot = SAFE_SPOTS[k][1];
      }
      if (!SPOTS[place] || SPOTS[place].indexOf(spot) < 0 || spot === 'banner')
        return res.errors.push(where + ': не знаю место «' + place + ' ' + (spot || '') + '»');
      if (place === 'photo' && opts.mediaDays && opts.mediaDays.indexOf(day) < 0)
        res.warnings.push('день ' + day + ': фото этого дня пока нет — буква появится, только когда фото будет загружено');
      if (old.some(function (e) { return e.day === day && e.c; })) res.replaced.push(day);
      res.added.push({ day: day, letter: letter.toUpperCase(), place: place, spot: spot });
      nextDay = day + 1;
    });
    if (!res.added.length && !res.errors.length) res.errors.push('нет ни одной буквы');
    // neighbours must not share a page spot (both are live on the same day)
    var all = old.filter(function (e) { return !res.added.some(function (a) { return a.day === e.day; }); }).concat(res.added);
    res.added.forEach(function (a) {
      all.forEach(function (o) {
        var gap = o.day - a.day; // each pair once: the day before, or a planned (not new) day after
        if ((gap === -1 || (gap === 1 && res.added.indexOf(o) < 0)) && o.place === 'page' && a.place === 'page' && o.spot === a.spot)
          res.errors.push('дни ' + Math.min(o.day, a.day) + ' и ' + Math.max(o.day, a.day) + ': одно и то же место на странице');
      });
    });
    var letters = all.map(function (e) {
      if (res.added.indexOf(e) >= 0) return { day: e.day, c: encodeLetter(e.letter, e.day), place: e.place, spot: e.spot };
      if (e.c && tKey > dayKey(e.day) + 1) { res.blanked++; return { day: e.day, c: '', place: e.place, spot: e.spot }; }
      return { day: e.day, c: e.c || '', place: e.place, spot: e.spot };
    }).sort(function (a, b) { return a.day - b.day; });
    if (letters.length > total) res.errors.push('запланировано ' + letters.length + ' букв, а во фразе ' + total);
    res.next = { total: total, round: (cur.round || 0) + 1, letters: letters, gifts: Array.isArray(cur.gifts) ? cur.gifts : [] };
    // self-check: every new code decodes back to its letter
    res.added.forEach(function (a) {
      var e = letters.filter(function (x) { return x.day === a.day; })[0];
      if (!e || decodeLetter(e.c, a.day) !== a.letter) res.errors.push('день ' + a.day + ': проверка кодировки не прошла');
    });
    return res;
  }
  function dropsFileText(next) {
    return '// Golden Ticket — the current round of drops. Written by admin.html or tools/encode-round.mjs; do not edit by hand.\n' +
      '// Letters are encoded (see js/core.js); finished ones keep their entry with c:"" for the counter.\n' +
      'window.DROPS = ' + JSON.stringify(next, null, 2) + ';\n';
  }
  function keyFromIsoDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? keyFromParts(+m[1], +m[2], +m[3]) : null;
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
    escapeHtml: escapeHtml, loadData: loadData,
    GT: GT, huntPhase: huntPhase, rulesAutoOpen: rulesAutoOpen, SPOTS: SPOTS,
    encodeLetter: encodeLetter, decodeLetter: decodeLetter, decodePayload: decodePayload,
    dropsTodayKey: dropsTodayKey, liveDrops: liveDrops,
    SAFE_SPOTS: SAFE_SPOTS, planRound: planRound, dropsFileText: dropsFileText
  };
})(typeof window !== 'undefined' ? window : globalThis);
