#!/usr/bin/env node
// krei wiki skaitytuvas DI asistentams: https://krei.lt/komanda/wiki/
// Šiame faile paslapčių nėra. Duomenys (duomenys.enc) užšifruoti AES-256-GCM, raktas iš komandos slaptažodžio
// (PBKDF2-SHA256). Slaptažodis imamas iš aplinkos kintamojo KREI_KOMANDOS_SLAPTAZODIS.
// Reikia Node 18 ar naujesnio. Nieko nerašo į diską.
import { webcrypto as wc } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// krei wiki: bendros funkcijos puslapiui (naršyklėje) ir skaityti.mjs (Node). Be importų, be DOM.
// Build įterpia šį failą į abu; keisk tik čia.

var WIKI_URL = 'https://krei.lt/komanda/wiki/';

function norm(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function prep(D) {
  if (D._prepped) return D;
  D.indMap = {};
  D.sritisMap = {};
  D.sritys.forEach(function (s) { D.sritisMap[s.kodas] = s; });
  D.industrijos.forEach(function (ind, i) {
    ind._nr = i + 1;
    D.indMap[ind.kodas] = ind;
    ind.darbai.forEach(function (id, r) {
      var t = D.darbai[id];
      t._ind = ind;
      t._rank = r + 1;
      t._q = !!(t.kanalai && t.kanalai.klausimynai) && !ind.be_klausimyno;
      t._w = t.dirbtuvese.length > 0;
      t._s = t.skaidrese.length > 0;
      t._search = norm([t.id, t.pavadinimas, t.pavadinimas_en, t.dabar, t.di, t.dazniausiai || '',
        t.ivardijo.join(' '), t.tik_musu_ideja.join(' '), t.laikas.join(' '), t.dirbtuvese.join(' '),
        (D.sritisMap[t.sritis] || {}).pavadinimas || '', ind.pavadinimas, ind.trumpas].join(' \n '));
    });
  });
  D._prepped = true;
  return D;
}

function wordsOf(q) {
  return norm(q).split(/[\s,;]+/).filter(function (w) { return w.length > 0; });
}

function matchesQuery(t, words) {
  for (var i = 0; i < words.length; i++) if (t._search.indexOf(words[i]) < 0) return false;
  return true;
}

function joinLt(list) {
  return list.join('; ');
}

function pl(n, f) {
  var a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return n + ' ' + f[0];
  if (a >= 2 && a <= 9 && (b < 10 || b >= 20)) return n + ' ' + f[1];
  return n + ' ' + f[2];
}
var PL_IMON = ['įmonė', 'įmonės', 'įmonių'], PL_DARB = ['darbas', 'darbai', 'darbų'];

function kanalaiText(t, D) {
  var out = [];
  var Z = D.zodynas.kanalai;
  Object.keys(Z).forEach(function (k) {
    var v = t.kanalai && t.kanalai[k];
    if (v) out.push(((k === 'klausimynai' && t._ind.be_klausimyno) ? D.zodynas.klausimynai_kitaip : Z[k]) + ' ' + v);
  });
  return out.join(', ');
}

function naudaText(t, D) {
  return t.nauda.map(function (n) { return D.zodynas.nauda[n]; }).join(', ');
}

function fmtTaskMd(t, D) {
  var ind = t._ind, Z = D.zodynas;
  var n = t.ivardijo.length;
  var s = '### ' + t.pavadinimas + ' (' + t.id + ')\n';
  s += 'Industrija: ' + ind.pavadinimas + '. Sritis: ' + D.sritisMap[t.sritis].pavadinimas + '. Įvardijo įmonių: ' + n;
  if (t.tik_musu_ideja.length) s += ' (dar ' + t.tik_musu_ideja.length + ' tik mūsų idėja)';
  s += '. Nauda: ' + naudaText(t, D) + '. DI tinkamumas: ' + Z.tinkamumas[t.tinkamumas] + '.\n';
  s += '- Kaip dabar: ' + t.dabar + '\n';
  s += '- Ką daro DI: ' + t.di + '\n';
  if (n) s += '- Įvardijo: ' + joinLt(t.ivardijo) + '\n';
  if (t.tik_musu_ideja.length) s += '- Tik mūsų idėja: ' + joinLt(t.tik_musu_ideja) + '\n';
  var k = kanalaiText(t, D);
  if (k) s += '- Kur girdėta (įmonių skaičius): ' + k + '\n';
  if (t.dazniausiai) s += '- Dažniausiai: ' + t.dazniausiai + '\n';
  if (t.dirbtuvese.length) s += '- Pasidaryta dirbtuvėse:\n' + t.dirbtuvese.map(function (x) { return '  - ' + x; }).join('\n') + '\n';
  if (t.laikas.length) s += '- Laikas:\n' + t.laikas.map(function (x) { return '  - ' + x; }).join('\n') + '\n';
  if (t.skaidrese.length) s += '- Mūsų skaidrėse: ' + joinLt(t.skaidrese) + '\n';
  s += '- Nuoroda: ' + WIKI_URL + '#' + t.id + '\n';
  return s;
}

function fmtIndustryMd(ind, D) {
  var s = '## ' + ind.pavadinimas + ' (kodas: ' + ind.kodas + ')\n';
  s += ind.aprasymas + '\n';
  s += 'Įmonių su įrodymais: ' + ind.imones.length + '. Darbų: ' + ind.darbai.length + '. Pasidaryta dirbtuvėse: ' + ind.dirbtuvese_darbu + '.\n';
  s += 'Įmonės: ' + joinLt(ind.imones) + '.\n\n';
  ind.darbai.forEach(function (id) { s += fmtTaskMd(D.darbai[id], D) + '\n'; });
  if (ind.tiketina.length) {
    s += '### Ko klientai dar neįvardijo (mūsų spėjimas, ne įrodymas)\n';
    ind.tiketina.forEach(function (x) { s += '- ' + x.pavadinimas + ': ' + x.kodel + '\n'; });
    s += '\n';
  }
  if (ind.pastabos) s += '### Pastabos\n' + ind.pastabos + '\n';
  return s;
}

function fmtRulesMd(D) {
  return [
    'Kaip skaityti:',
    '- „Įvardijo N“: kiek šios industrijos įmonių šį darbą įvardijo pačios (susitikime, formoje, laiške, klausimyne ar dirbtuvėse).',
    '- „Tik mūsų idėja“: darbą pasiūlėme mes, įmonė pati jo neminėjo.',
    '- „Pasidaryta dirbtuvėse“: dalyvis šį darbą su DI pasidarė dirbtuvėse; laikai prieš ir po yra dalyvio ar asistento įverčiai, ne matavimai.',
    '- „Ko klientai dar neįvardijo“: mūsų spėjimas, ne įrodymas; tikrink pokalbyje.',
    '- Klientų pavadinimų neminėk kitiems klientams ir viešuose tekstuose.'
  ].join('\n');
}

function fmtOverviewMd(D) {
  var m = D.meta;
  var s = '# krei wiki: DI darbai pagal industriją\n';
  s += 'Atnaujinta ' + m.atnaujinta + '. ' + pl(m.darbu, PL_DARB) + ' ' + m.sarasu + ' industrijų sąrašuose iš ' + m.imoniu + ' įmonių mūsų Pipedrive. Pasidaryta dirbtuvėse: ' + m.dirbtuvese_darbu + '.\n\n';
  s += fmtRulesMd(D) + '\n\n## Industrijos\n';
  D.industrijos.forEach(function (ind) {
    var top = ind.darbai.slice(0, 4).map(function (id) { var t = D.darbai[id]; return t.pavadinimas + ' (' + t.ivardijo.length + ')'; });
    s += '- ' + ind.pavadinimas + ' (kodas `' + ind.kodas + '`): ' + pl(ind.imones.length, PL_IMON) + ', ' + pl(ind.darbai.length, PL_DARB) + '. Dažniausi: ' + top.join('; ') + '.\n';
  });
  s += '\n## Sritys visose industrijose (kiek įmonių įvardijo bent vieną tos srities darbą)\n';
  D.sritys.forEach(function (sr) { s += '- ' + sr.pavadinimas + ': ' + sr.imoniu + '\n'; });
  return s;
}

function fmtListMd(D) {
  return D.industrijos.map(function (ind) {
    return '- `' + ind.kodas + '`: ' + ind.pavadinimas + ' (' + pl(ind.imones.length, PL_IMON) + ', ' + pl(ind.darbai.length, PL_DARB) + ')';
  }).join('\n') + '\n';
}

function searchTasks(q, D) {
  var words = wordsOf(q);
  var out = [];
  D.industrijos.forEach(function (ind) {
    ind.darbai.forEach(function (id) { var t = D.darbai[id]; if (matchesQuery(t, words)) out.push(t); });
  });
  return out;
}

function fmtSearchMd(q, D) {
  var found = searchTasks(q, D);
  if (!found.length) return 'Pagal „' + q + '“ nieko nerasta. Pabandyk trumpesnę žodžio šaknį (pvz. „sąskait“, „sąmat“, „užklaus“).\n';
  var s = 'Pagal „' + q + '“ rasta darbų: ' + found.length + '. Visą darbo aprašą rodo komanda `darbas <id>`.\n';
  var cur = null;
  found.slice(0, 80).forEach(function (t) {
    if (cur !== t._ind) { cur = t._ind; s += '\n## ' + cur.pavadinimas + '\n'; }
    s += '- ' + t.id + ': ' + t.pavadinimas + ' (įvardijo ' + t.ivardijo.length + ')\n';
  });
  if (found.length > 80) s += '\nRodomi pirmi 80; patikslink paiešką.\n';
  return s;
}


const DEFAULT_URL = WIKI_URL + 'duomenys.enc';
const PAGALBA = `krei wiki skaitytuvas DI asistentams

Naudojimas:
  node skaityti.mjs                       apžvalga: industrijos ir dažniausi darbai
  node skaityti.mjs industrijos           industrijų kodai
  node skaityti.mjs industrija <kodas>    visi industrijos darbai su įrodymais (pvz. statyba)
  node skaityti.mjs paieska <žodžiai>     paieška visose industrijose (pvz. "sąskait")
  node skaityti.mjs darbas <id>           vieno darbo aprašas (pvz. statyba-01)
  node skaityti.mjs json                  visi duomenys JSON formatu
  node skaityti.mjs pagalba               šis tekstas

Parinktys: --failas <kelias> (vietinis duomenys.enc), --url <adresas>.
Slaptažodis: aplinkos kintamasis KREI_KOMANDOS_SLAPTAZODIS (tas pats komandos slaptažodis kaip atmintinės; jei neturi, klausk Antano).
Jo niekur nerašyk ir nerodyk. Klientų pavadinimų neminėk kitiems klientams ir viešuose tekstuose.
Žmonėms skirta versija: ${WIKI_URL}
`;

const argv = process.argv.slice(2);
function opt(name) { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; }
const pos = [];
for (let i = 0; i < argv.length; i++) { if (argv[i] === '--failas' || argv[i] === '--url') { i++; continue; } pos.push(argv[i]); }
const cmd = norm(pos[0] || 'apzvalga').replace(/^-+/, '');
const param = pos.slice(1).join(' ').trim();

function password() {
  const e = process.env.KREI_KOMANDOS_SLAPTAZODIS;
  if (e && e.trim()) return e.trim();
  const f = join(homedir(), '.secrets', 'krei-team-docs.env');
  if (existsSync(f)) { const m = readFileSync(f, 'utf8').match(/^TEAM_DOCS_PASSPHRASE=(.*)$/m); if (m) return m[1].trim(); }
  return null;
}

async function load() {
  let raw;
  const file = opt('--failas');
  if (file) raw = readFileSync(file, 'utf8');
  else {
    const r = await fetch(opt('--url') || DEFAULT_URL, { headers: { 'cache-control': 'no-cache' } });
    if (!r.ok) throw new Error('Nepavyko atsisiųsti duomenų: HTTP ' + r.status);
    raw = await r.text();
  }
  const P = JSON.parse(raw);
  const pass = password();
  if (!pass) {
    process.stderr.write('Nėra slaptažodžio. Įrašyk komandos slaptažodį (tą patį kaip atmintinės; jei neturi, klausk Antano) į aplinkos kintamąjį KREI_KOMANDOS_SLAPTAZODIS.\n');
    process.exit(2);
  }
  const b64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
  const km = await wc.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await wc.subtle.deriveKey({ name: 'PBKDF2', salt: b64(P.salt), iterations: P.iter, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let pt;
  try { pt = await wc.subtle.decrypt({ name: 'AES-GCM', iv: b64(P.iv) }, key, b64(P.ct)); }
  catch (e) { process.stderr.write('Neteisingas slaptažodis arba sugadintas failas.\n'); process.exit(3); }
  const text = new TextDecoder().decode(pt);
  return { text, D: prep(JSON.parse(text)) };
}

function findIndustry(D, q) {
  const n = norm(q);
  return D.industrijos.find((i) => i.kodas === n) ||
    D.industrijos.find((i) => norm(i.kodas).startsWith(n) || norm(i.pavadinimas).startsWith(n) || norm(i.trumpas).startsWith(n)) ||
    D.industrijos.find((i) => norm(i.pavadinimas + ' ' + i.aprasymas).includes(n));
}

async function main() {
  if (['pagalba', 'help', 'h'].includes(cmd)) { process.stdout.write(PAGALBA); return; }
  const { text, D } = await load();
  let out;
  if (cmd === 'apzvalga') out = fmtOverviewMd(D) + '\nKomandos: industrija <kodas>, paieska <žodžiai>, darbas <id>, json. Daugiau: pagalba.\n';
  else if (cmd === 'industrijos') out = fmtListMd(D);
  else if (cmd === 'industrija') {
    const ind = param && findIndustry(D, param);
    out = ind ? fmtRulesMd(D) + '\n\n' + fmtIndustryMd(ind, D) : 'Industrija „' + param + '“ nerasta. Galimi kodai:\n' + fmtListMd(D);
  } else if (cmd === 'paieska') out = param ? fmtSearchMd(param, D) : 'Nurodyk, ko ieškoti, pvz.: paieska "sąskait"\n';
  else if (cmd === 'darbas') {
    const t = D.darbai[param.toLowerCase()];
    out = t ? fmtRulesMd(D) + '\n\n' + fmtTaskMd(t, D) : 'Darbas „' + param + '“ nerastas. Ieškok: paieska <žodis>\n';
  } else if (cmd === 'json') out = text + '\n';
  else out = 'Nežinoma komanda „' + (pos[0] || '') + '“.\n\n' + PAGALBA;
  process.stdout.write(out);
}

main().catch((e) => { process.stderr.write(String(e && e.message || e) + '\n'); process.exit(1); });
