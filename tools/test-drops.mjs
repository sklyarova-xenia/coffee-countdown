// Tests for the Golden Ticket drops: node tools/test-drops.mjs (made-up letters only).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { atob, btoa, TextDecoder, TextEncoder, Intl };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8'), ctx);
const CC = ctx.CC;
const K = (d) => CC.dayKey(d);
let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const b64 = (o) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');

t('encode/decode round trip, every letter, every day', () => {
  for (let day = 1; day <= 24; day++)
    for (const L of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const c = CC.encodeLetter(L, day);
      assert.match(c, /^[a-z]{4}$/); assert.equal(CC.decodeLetter(c, day), L);
    }
});
t('same letter looks different on different days', () => {
  const fixed = () => 0; // no random noise, to compare only the meaningful characters
  const codes = new Set([5, 6, 7, 8, 9].map((d) => CC.encodeLetter('X', d, fixed)));
  assert.equal(codes.size, 5);
});
t('a code on the wrong day or with a typo is rejected', () => {
  let wrong = 0, typo = 0;
  for (let i = 0; i < 300; i++) {
    const c = CC.encodeLetter('Q', 10);
    if (CC.decodeLetter(c, 11)) wrong++;
    const bad = c.slice(0, 3) + String.fromCharCode(97 + ((c.charCodeAt(3) - 97 + 1) % 26));
    if (CC.decodeLetter(bad, 10)) typo++;
  }
  assert.equal(wrong, 0); assert.equal(typo, 0);
  assert.equal(CC.decodeLetter('ab', 1), ''); assert.equal(CC.decodeLetter('ABCD', 1), '');
  assert.throws(() => CC.encodeLetter('XY', 1)); assert.throws(() => CC.encodeLetter('1', 1));
});

const DROPS = {
  total: 19, round: 2,
  letters: [
    { day: 3, c: '', place: 'page', spot: 'top5' },                       // finished, blanked
    { day: 4, c: CC.encodeLetter('X', 4), place: 'card', spot: 'about' },
    { day: 5, c: CC.encodeLetter('Q', 5), place: 'photo', spot: 'right' },
    { day: 6, c: CC.encodeLetter('Z', 6), place: 'page', spot: 'header' },
    { day: 7, c: 'zzzz', place: 'page', spot: 'footer' },                  // corrupted: skipped
    { day: 8, c: CC.encodeLetter('K', 8), place: 'page', spot: 'banner' }  // banner is for offers: skipped
  ],
  gifts: [
    { type: 'gift', id: 'gift-1', from: '2026-12-06', until: '2026-12-06', place: 'page', spot: 'footer',
      p: b64({ title: 'Recipe (test)', body: ['<b>bold</b> stays text'], link: 'javascript:alert(1)', image: 'http://x/y.jpg' }) },
    { type: 'offer', id: 'offer-1', from: '2026-12-06', until: '2026-12-07', place: 'page', spot: 'banner',
      p: b64({ title: 'Offer (test)', body: 'one line', code: 'CODE10', link: 'https://example.com', linkText: 'Shop' }) },
    { type: 'gift', id: 'gift-card', from: '2026-12-06', until: '2026-12-06', place: 'card', spot: 'notes', day: 6, p: b64({ title: 'In card' }) },
    { type: 'gift', id: 'broken', from: '2026-12-06', until: '2026-12-06', place: 'page', spot: 'legend', p: '%%%' }
  ]
};
const letters = (r) => r.drops.filter((d) => d.type === 'letter').map((d) => d.letter).join('');

t('letters: day N and N+1, only once published', () => {
  assert.equal(letters(CC.liveDrops(DROPS, [1, 2, 3, 4], K(4))), 'X');
  assert.equal(letters(CC.liveDrops(DROPS, [1, 2, 3, 4], K(5))), 'X');      // day 5 not published yet
  assert.equal(letters(CC.liveDrops(DROPS, [3, 4, 5], K(5))), 'XQ');
  assert.equal(letters(CC.liveDrops(DROPS, [3, 4, 5, 6], K(6))), 'QZ');
  assert.equal(letters(CC.liveDrops(DROPS, [3, 4, 5, 6, 7, 8], K(8))), '');  // 7 corrupt, 8 bad spot
  assert.equal(letters(CC.liveDrops(DROPS, [4, 5, 6], K(3))), '');           // never before its day
});
t('counter counts blanked letters too', () => {
  assert.equal(CC.liveDrops(DROPS, [3, 4], K(4)).revealed, 2);
  assert.equal(CC.liveDrops(DROPS, [3, 4, 5, 6], K(10)).revealed, 4);
  assert.equal(CC.liveDrops(DROPS, [3, 4, 5, 6], K(10)).total, 19);
});
t('nothing outside the hunt', () => {
  assert.equal(CC.liveDrops(DROPS, [3, 4, 5, 6], 20261227).drops.length, 0);
});
t('gifts and offers are locked unless asked for', () => {
  const r = CC.liveDrops(DROPS, [3, 4, 5, 6], K(6));
  assert.equal(r.drops.some((d) => d.type !== 'letter'), false);
});
t('unlocked: dates, text only, https only, broken skipped', () => {
  const r = CC.liveDrops(DROPS, [3, 4, 5, 6], K(6), { gifts: true });
  const g = r.drops.find((d) => d.id === 'gift-1'), o = r.drops.find((d) => d.id === 'offer-1');
  assert.deepEqual(Array.from(g.body), ['<b>bold</b> stays text']);
  assert.equal('link' in g, false); assert.equal('image' in g, false);
  assert.equal(o.code, 'CODE10'); assert.equal(o.link, 'https://example.com');
  assert.ok(r.drops.find((d) => d.id === 'gift-card'));
  assert.equal(r.drops.find((d) => d.id === 'broken'), undefined);
  const r7 = CC.liveDrops(DROPS, [3, 4, 5, 6], K(7), { gifts: true });
  assert.deepEqual(Array.from(r7.drops.filter((d) => d.type !== 'letter'), (d) => d.id), ['offer-1']);
  assert.equal(CC.liveDrops(DROPS, [3, 4, 5], K(6), { gifts: true }).drops.some((d) => d.id === 'gift-card'), false); // day 6 not published
});
t('?preview= only counts locally', () => {
  assert.equal(CC.dropsTodayKey('?preview=2026-12-20', '127.0.0.1'), K(20));
  assert.equal(CC.dropsTodayKey('?preview=2026-12-20', 'localhost'), K(20));
  assert.equal(CC.dropsTodayKey('?preview=2026-12-20', 'sklyarova-xenia.github.io'), CC.todayKey(''));
});

t('planRound: a whole word fills the next free days with safe spots', () => {
  const base = { total: 19, round: 1, letters: [5, 6, 7, 8, 9].map((d) => ({ day: d, c: CC.encodeLetter('X', d), place: 'page', spot: d % 2 ? 'header' : 'top5' })), gifts: [] };
  const p = CC.planRound(base, 'Golden Ticket\nQZK\n', K(8));
  assert.deepEqual(Array.from(p.errors), []);
  assert.deepEqual(p.added.map((a) => a.day).join(), '10,11,12');
  assert.deepEqual(p.next.letters.filter((e) => e.day >= 10).map((e) => CC.decodeLetter(e.c, e.day)).join(''), 'QZK');
  for (const a of p.added) assert.ok(CC.SAFE_SPOTS.some((s) => s[0] === a.place && s[1] === a.spot));
  assert.equal(p.next.round, 2);
  assert.equal(p.blanked, 2);                       // days 5 and 6 are over on Dec 8
  const q = CC.planRound(base, '12 QZ', K(8));       // word with a start day
  assert.deepEqual(q.added.map((a) => a.day).join(), '12,13');
});
t('planRound: letters with and without spots, mixed', () => {
  const p = CC.planRound(null, 'Q page footer\nZ\n13 K card about', K(4));
  assert.deepEqual(Array.from(p.errors), []);
  assert.deepEqual(Array.from(p.added, (a) => [a.day, a.letter, a.place, a.spot].join(' ')), ['4 Q page footer', '5 Z page legend', '13 K card about']);
});
t('planRound: never two neighbours on the same page spot, even when picked automatically', () => {
  for (let start = 4; start <= 20; start++) {
    const p = CC.planRound(null, start + ' QZKMN', K(4));
    assert.deepEqual(Array.from(p.errors), [], 'start ' + start);
  }
  const bad = CC.planRound(null, '10 Q page top5\n11 Z page top5', K(4));
  assert.equal(bad.errors.length, 1);
});
t('planRound: refuses past days, bad letters, unknown spots; warns about missing photos', () => {
  assert.ok(CC.planRound(null, '3 Q page top5', K(5)).errors.length);
  assert.ok(CC.planRound(null, '7 1', K(5)).errors.length);
  assert.ok(CC.planRound(null, '7 Q page moon', K(5)).errors.length);
  assert.ok(CC.planRound(null, '', K(5)).errors.length);
  assert.equal(CC.planRound(null, '7 Q photo right', K(5), { mediaDays: [1, 2] }).warnings.length, 1);
  const r = CC.planRound({ letters: [{ day: 7, c: CC.encodeLetter('Z', 7), place: 'card', spot: 'name' }] }, '7 Q card name', K(5));
  assert.deepEqual(Array.from(r.replaced), [7]);
  assert.equal(CC.decodeLetter(r.next.letters[0].c, 7), 'Q');
});
t('planRound: today after the last planned day starts from today', () => {
  const base = { letters: [{ day: 5, c: CC.encodeLetter('Z', 5), place: 'card', spot: 'name' }] };
  assert.equal(CC.planRound(base, 'Q', K(12)).added[0].day, 12);
});

// ---- the round tool, on throwaway files ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drops-test-'));
const out = path.join(tmp, 'drops.js');
const run = (args) => execFileSync('node', [path.join(ROOT, 'tools/encode-round.mjs'), ...args, '--out', out], { encoding: 'utf8' });
const read = () => JSON.parse(/window\.DROPS\s*=\s*([\s\S]*?);?\s*$/.exec(fs.readFileSync(out, 'utf8'))[1]);
t('round tool: encodes, blanks, never prints letters', () => {
  fs.writeFileSync(path.join(tmp, 'r1.txt'), '# round 1\n4 x card about\n5 Q photo right\n6 Z page header\n');
  const log1 = run([path.join(tmp, 'r1.txt'), '--today', '2026-12-04']);
  assert.match(log1, /3 letters encoded, 0 blanked/); assert.doesNotMatch(log1, /\b[XQZ]\b/);
  const d1 = read();
  assert.equal(d1.round, 1); assert.equal(d1.letters.length, 3);
  assert.equal(fs.readFileSync(out, 'utf8').includes('"X"'), false);
  assert.deepEqual(d1.letters.map((e) => CC.decodeLetter(e.c, e.day)), ['X', 'Q', 'Z']);

  fs.writeFileSync(path.join(tmp, 'r2.txt'), '7 K page footer\n8 M card name\n');
  fs.writeFileSync(path.join(tmp, 'g.json'), JSON.stringify([{ type: 'gift', id: 'gift-2', from: '2026-12-13', until: '2026-12-13', place: 'page', spot: 'legend', title: 'Test', body: ['x'] }]));
  const log2 = run([path.join(tmp, 'r2.txt'), '--gifts', path.join(tmp, 'g.json'), '--today', '2026-12-07']);
  assert.match(log2, /2 letters encoded, 2 blanked/);                       // days 4 and 5 are over on Dec 7
  const d2 = read();
  assert.deepEqual(d2.letters.map((e) => [e.day, CC.decodeLetter(e.c, e.day)]), [[4, ''], [5, ''], [6, 'Z'], [7, 'K'], [8, 'M']]);
  assert.equal(CC.decodePayload(d2.gifts[0].p).title, 'Test');
});
t('round tool: refuses bad input and files inside the repo', () => {
  const bad = (txt, today = '2026-12-04') => {
    fs.writeFileSync(path.join(tmp, 'bad.txt'), txt);
    assert.throws(() => run([path.join(tmp, 'bad.txt'), '--today', today]), undefined, txt);
  };
  bad('4 XY card name\n'); bad('4 X card nowhere\n'); bad('4 X page banner\n'); bad('4 X card name\n4 Y page top5\n');
  bad('2 X card name\n'); // day 2 is over on Dec 4
  assert.throws(() => execFileSync('node', [path.join(ROOT, 'tools/encode-round.mjs'), path.join(ROOT, 'README.md'), '--out', out], { stdio: 'pipe' }));
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ok', n, 'tests');
