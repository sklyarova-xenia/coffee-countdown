// Golden Ticket: encode one round of letters (and optional gifts) into data/drops.js.
// The admin page does the same from a pasted block (tab "Golden Ticket"); both use CC.planRound in js/core.js.
//
//   node tools/encode-round.mjs <round.txt> [--gifts <gifts.json>] [--today 2026-12-11] [--out data/drops.js]
//
// round.txt lives OUTSIDE this repository (e.g. ~/Private/golden-ticket/round-2.txt). One letter per line:
//     11  <letter>  page top5      day, letter, place, spot
//     <letter>  card name          next free day
//     <letter>                     next free day, a safe spot is picked
//     <word>                       one letter per day from the next free day
// gifts.json (optional, also outside the repo): an array of
//     { "type": "gift" | "offer", "id": "gift-2", "from": "2026-12-13", "until": "2026-12-13",
//       "place": "page", "spot": "legend", "day": 13 (card/photo only),
//       "title": "…", "body": ["…"], "image": "https://…", "link": "https://…", "linkText": "…", "code": "…" }
//
// It keeps earlier letters but blanks those whose 2 days are over (they still count), adds the new ones
// encoded, checks everything, writes the file, and prints only counts, never a letter.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console, atob, btoa, TextDecoder, TextEncoder, Intl };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core.js'), 'utf8'), ctx);
const CC = ctx.CC;

function fail(msg) { console.error('✗ ' + msg); process.exit(1); }
function arg(name) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; }

const roundFile = process.argv[2];
if (!roundFile || roundFile.startsWith('--')) fail('usage: node tools/encode-round.mjs <round.txt> [--gifts gifts.json] [--today YYYY-MM-DD]');
if (path.resolve(roundFile).startsWith(ROOT + path.sep)) fail('keep the round file outside the repository');
const outFile = path.resolve(ROOT, arg('--out') || 'data/drops.js');
const todayIso = arg('--today');
const today = todayIso ? +todayIso.replace(/-/g, '') : CC.todayKey('');

let drops = null;
if (fs.existsSync(outFile)) {
  const m = /window\.DROPS\s*=\s*([\s\S]*?);?\s*$/.exec(fs.readFileSync(outFile, 'utf8'));
  if (!m) fail('cannot read ' + outFile);
  drops = JSON.parse(m[1]);
}
let mediaDays;
try {
  const m = /window\.MEDIA\s*=\s*([\s\S]*?);?\s*$/.exec(fs.readFileSync(path.join(ROOT, 'data/media.js'), 'utf8'));
  mediaDays = JSON.parse(m[1]).map((x) => x.day);
} catch { mediaDays = undefined; }

const plan = CC.planRound(drops, fs.readFileSync(roundFile, 'utf8'), today, { mediaDays });
if (plan.errors.length) fail(plan.errors.join('\n✗ '));
plan.warnings.forEach((w) => console.warn('! ' + w));
const next = JSON.parse(JSON.stringify(plan.next));

// ---- gifts (optional) ----
next.gifts = next.gifts.filter((g) => +String(g.until).replace(/-/g, '') >= today); // drop finished ones
const giftsFile = arg('--gifts');
if (giftsFile) {
  if (path.resolve(giftsFile).startsWith(ROOT + path.sep)) fail('keep the gifts file outside the repository');
  JSON.parse(fs.readFileSync(giftsFile, 'utf8')).forEach((g, i) => {
    const where = 'gift #' + (i + 1);
    if (g.type !== 'gift' && g.type !== 'offer') fail(where + ': type must be gift or offer');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(g.until || '')) fail(where + ': from/until must be YYYY-MM-DD');
    if (!CC.SPOTS[g.place] || CC.SPOTS[g.place].indexOf(g.spot) < 0) fail(where + ': unknown place/spot');
    if (g.spot === 'banner' && g.type !== 'offer') fail(where + ': banner is for offers only');
    if (g.place !== 'page' && !Number.isInteger(g.day)) fail(where + ': card/photo gifts need "day"');
    if (!g.title) fail(where + ': needs a title');
    for (const k of ['image', 'link']) if (g[k] && !/^https:\/\//.test(g[k])) fail(where + ': ' + k + ' must start with https://');
    const content = { title: g.title, body: g.body || [], image: g.image, link: g.link, linkText: g.linkText, code: g.code, label: g.label };
    const entry = { type: g.type, id: g.id || g.type + '-' + (i + 1), from: g.from, until: g.until, place: g.place, spot: g.spot,
      p: Buffer.from(JSON.stringify(content), 'utf8').toString('base64') };
    if (g.place !== 'page') entry.day = g.day;
    next.gifts = next.gifts.filter((x) => x.id !== entry.id).concat(entry);
  });
  for (const g of next.gifts) if (!CC.decodePayload(g.p)) fail('self-check failed for ' + g.id);
}

fs.writeFileSync(outFile, CC.dropsFileText(next));
console.log(`✓ round ${next.round}: ${plan.added.length} letters encoded, ${plan.blanked} blanked, ` +
  `${next.letters.length}/${next.total} planned in total, ${next.gifts.length} gifts/offers → ${path.relative(ROOT, outFile)}`);
