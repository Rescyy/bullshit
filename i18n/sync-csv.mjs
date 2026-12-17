// Checks i18n/strings.csv against the page and refreshes its file and line columns.
// Usage: node i18n/sync-csv.mjs        (exits 1 when the code uses a key the file lacks, or the file has a key nothing uses)
//
// A key counts as used when its quoted name appears in the code, when it is item prefix.N of a L10n.list('prefix') call,
// or when it starts with a quoted prefix the code adds to, such as tr('doing.' + d). file and line point at that use.
// Translation columns (any column after en) must keep the same {placeholders} as en.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const csvPath = path.join(root, 'i18n', 'strings.csv');
const sources = ['index.html', ...fs.readdirSync(path.join(root, 'cmds')).filter(f => f.endsWith('.js')).sort().map(f => `cmds/${f}`)]
  .map(file => ({ file, text: fs.readFileSync(path.join(root, file), 'utf8') }));

// the same RFC 4180 reader as the page's L10n service
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const cell = v => (/[",\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lineAt = (text, index) => text.slice(0, index).split('\n').length;
const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');

function firstMatch(re) {
  for (const { file, text } of sources) {
    const m = re.exec(text);
    re.lastIndex = 0;
    if (m) return { file, line: lineAt(text, m.index) };
  }
  return null;
}

const [head, ...rows] = parseCsv(fs.readFileSync(csvPath, 'utf8')).filter(r => r.some(Boolean));
const col = Object.fromEntries(['key', 'file', 'line', 'en'].map(n => [n, head.indexOf(n)]));
if (Object.values(col).some(i => i < 0)) throw new Error('strings.csv needs the columns key, file, line and en');
const langs = head.map((h, i) => [h, i]).filter(([h]) => h && !(h in col));

// quoted prefixes the code adds a name to: 'doing.' + d, 'kubectl.status-' + state, ...
const dynamic = [];
for (const { file, text } of sources)
  for (const m of text.matchAll(/(['"])([a-z0-9][\w.-]*[.-])\1\s*\+/g)) dynamic.push({ prefix: m[2], file, line: lineAt(text, m.index) });

const problems = [];
const keys = new Set();
for (const row of rows) {
  const key = row[col.key];
  if (keys.has(key)) problems.push(`duplicate key ${key}`);
  keys.add(key);
  const item = key.match(/^(.+)\.\d+$/);
  const use = firstMatch(new RegExp(`(['"\`])${reEsc(key)}\\1`))
    || (item && firstMatch(new RegExp(`list\\((['"])${reEsc(item[1])}\\1\\)`)))
    || dynamic.filter(d => key.startsWith(d.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  if (!use) problems.push(`unused key ${key}`);
  row[col.file] = use ? use.file : '';
  row[col.line] = use ? String(use.line) : '';
  for (const [lang, i] of langs)
    if (row[i] && placeholders(row[i]) !== placeholders(row[col.en])) problems.push(`${key}: the ${lang} text has other {placeholders} than en`);
}

// keys the code names outright: tr('k'), tr(x ? 'a' : 'b'), L10n.has('k'), L10n.list('prefix'), data-i18n="k"
for (const { file, text } of sources) {
  const named = [
    ...[...text.matchAll(/\btr\(\s*(['"])([^'"]+)\1\s*[,)]/g)].map(m => [m[2], m.index]),
    ...[...text.matchAll(/\btr\([^(),]*\?\s*(['"])([^'"]+)\1\s*:\s*(['"])([^'"]+)\3/g)].flatMap(m => [[m[2], m.index], [m[4], m.index]]),
    ...[...text.matchAll(/\bhas\(\s*(['"])([^'"]+)\1\s*\)/g)].map(m => [m[2], m.index]),
    ...[...text.matchAll(/data-i18n(?:-label)?="([^"]+)"/g)].map(m => [m[1], m.index]),
  ];
  for (const [key, index] of named)
    if (!keys.has(key)) problems.push(`${file}:${lineAt(text, index)} uses ${key}, which strings.csv lacks`);
  for (const m of text.matchAll(/\blist\(\s*(['"])([^'"]+)\1\s*\)/g))
    if (![...keys].some(k => k.startsWith(m[2] + '.') && /^\d+$/.test(k.slice(m[2].length + 1))))
      problems.push(`${file}:${lineAt(text, m.index)} lists ${m[2]}, which has no ${m[2]}.1, ${m[2]}.2, ... in strings.csv`);
}

fs.writeFileSync(csvPath, [head, ...rows].map(r => head.map((_, i) => cell(r[i] || '')).join(',')).join('\n') + '\n');
console.log(`${rows.length} strings, languages: ${['en', ...langs.map(([l]) => l)].join(', ')}`);
problems.forEach(p => console.log('  ' + p));
process.exitCode = problems.length ? 1 : 0;
