// Checks i18n/strings.csv against the page and refreshes its file and line columns.
// Usage: node i18n/sync-csv.mjs        (exits 1 on any problem, and then leaves the file as it was)
//
// The code names every string by its full key as a quoted literal: tr('boot.ping'), row('profile.rsvp'),
// L10n.list('excuse') for excuse.1, excuse.2, ... Each such literal must be in the file, and each key in the file must
// be named somewhere. The one exception is a key built at runtime from a quoted prefix, such as 'doing.' + d: the code
// may do that only behind an L10n.has('doing.' + d) fallback, so a missing key never reaches the screen, and keys under
// such a prefix count as used. Translation columns (any column after en) must keep the en {placeholders}.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const csvPath = path.join(root, 'i18n', 'strings.csv');
const sources = ['index.html', ...fs.readdirSync(path.join(root, 'cmds')).filter(f => f.endsWith('.js')).sort().map(f => `cmds/${f}`)]
  .map(file => ({ file, text: fs.readFileSync(path.join(root, file), 'utf8') }));

// the same RFC 4180 reader as the page's L10n service, plus the line each row starts on and a check for a quote left open.
// After an unclosed quote every later quote pairs up wrong, so the error names the first quoted value that runs past
// its own line: none of ours should.
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false, line = 1, rowLine = 1, quoteLine = 0, spanLine = 0;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') { line++; if (quoted && !spanLine) spanLine = quoteLine; }
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') { quoted = true; quoteLine = line; }
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') { i++; line++; }
      row.push(field); row.line = rowLine; rows.push(row); row = []; field = ''; rowLine = line;
    } else field += ch;
  }
  if (quoted) {
    console.error(`strings.csv: a quote is never closed, probably the one on line ${spanLine || quoteLine}. strings.csv left unchanged.`);
    process.exit(1);
  }
  if (field || row.length) { row.push(field); row.line = rowLine; rows.push(row); }
  return rows;
}

const cell = v => (/[",\r\n]|^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const lineAt = (text, index) => text.slice(0, index).split('\n').length;
const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');

const [head, ...rows] = parseCsv(fs.readFileSync(csvPath, 'utf8')).filter(r => r.some(Boolean));
const col = Object.fromEntries(['key', 'file', 'line', 'en'].map(n => [n, head.indexOf(n)]));
if (Object.values(col).some(i => i < 0)) throw new Error('strings.csv needs the columns key, file, line and en');
const langs = head.map((h, i) => [h, i]).filter(([h]) => h && !(h in col));

const problems = [];
const keys = new Set();
for (const row of rows) {
  const key = row[col.key];
  if (row.length !== head.length) problems.push(`strings.csv:${row.line} ${key}: ${row.length} columns instead of ${head.length} (an unquoted comma?)`);
  if (keys.has(key)) problems.push(`strings.csv:${row.line} duplicate key ${key}`);
  keys.add(key);
}
const isListPrefix = p => [...keys].some(k => k.startsWith(p + '.') && /^\d+$/.test(k.slice(p.length + 1)));

// every quoted literal shaped like a key; file names (standup.exe, excuses.txt) and numbers (127.0.0.1) are not keys
const NOT_KEYS = /\.(txt|exe|dll|service|js|mjs|csv|html|py)$|^[\d.]+$/;
const literals = [];  // { name, file, line }
const prefixes = [];  // keys built at runtime: { prefix, file, line, guarded }
for (const { file, text } of sources) {
  for (const m of text.matchAll(/(['"`])([a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)+)\1(?!\s*\+)/g))
    if (!NOT_KEYS.test(m[2])) literals.push({ name: m[2], file, line: lineAt(text, m.index) });
  for (const m of text.matchAll(/\blist\(\s*(['"])([^'"]+)\1\s*\)/g))  // L10n.list('excuse'): excuse.1, excuse.2, ...
    literals.push({ name: m[2], file, line: lineAt(text, m.index) });
  for (const m of text.matchAll(/(['"])([a-z0-9][\w.-]*[.-])\1\s*\+/g))
    prefixes.push({ prefix: m[2], file, line: lineAt(text, m.index), guarded: text.includes(`has(${m[1]}${m[2]}${m[1]} +`) });
}

for (const { name, file, line } of literals)
  if (!keys.has(name) && !isListPrefix(name)) problems.push(`${file}:${line} names ${name}, which strings.csv lacks`);
for (const { prefix, file, line, guarded } of prefixes)
  if (!guarded) problems.push(`${file}:${line} builds keys from '${prefix}' without an L10n.has('${prefix}' + ...) fallback`);

for (const row of rows) {
  const key = row[col.key], item = key.match(/^(.+)\.\d+$/);
  const use = literals.find(l => l.name === key) || (item && literals.find(l => l.name === item[1]))
    || prefixes.filter(p => key.startsWith(p.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  if (!use) problems.push(`strings.csv:${row.line} unused key ${key}`);
  row[col.file] = use ? use.file : '';
  row[col.line] = use ? String(use.line) : '';
  for (const [lang, i] of langs)
    if (row[i] && placeholders(row[i]) !== placeholders(row[col.en])) problems.push(`strings.csv:${row.line} ${key}: the ${lang} text has other {placeholders} than en`);
}

console.log(`${rows.length} strings, languages: ${['en', ...langs.map(([l]) => l)].join(', ')}`);
problems.forEach(p => console.log('  ' + p));
if (problems.length) {
  console.log('strings.csv left unchanged.');
  process.exitCode = 1;
} else {
  fs.writeFileSync(csvPath, [head, ...rows].map(r => head.map((_, i) => cell(r[i] || '')).join(',')).join('\n') + '\n');
}
