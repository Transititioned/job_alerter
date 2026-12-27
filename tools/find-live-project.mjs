// Finds which Apps Script project matches this repo and backs up every project it can read.
// READ-ONLY for Google: it only runs `clasp list` and `clasp clone`. It never pushes or deploys.
//
//   node tools/find-live-project.mjs                      all projects clasp can list
//   node tools/find-live-project.mjs <script URL or ID>   also check these ones
//
// clasp can't list scripts attached to a Sheet. This app almost certainly is one, so open the
// Sheet, choose Extensions > Apps Script, and pass that page's URL.
//
// Backups go beside the repo, not in it, because live code may contain a real token.
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = '39843c6'; // last commit before the repair, i.e. what live is expected to match
const ID = /[A-Za-z0-9_-]{40,}/;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = path.join(path.dirname(repo), `job_alerter_backup_${stamp}`);
fs.mkdirSync(backup);

const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
const clasp = (args, cwd) => execSync(`clasp ${args}`, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const mask = text => text.replace(/apify_api_\w+/g, 'apify_api_[HIDDEN]');
const normalise = text => text.replace(/\r\n/g, '\n').split('\n').map(l => l.trimEnd()).join('\n').trim();
const key = file => path.basename(file).replace(/\.(gs|js)$/, '');

const repoFiles = new Map(git('ls-tree', '-r', '-z', '--name-only', BASE, 'src').split('\0').filter(Boolean)
  .map(file => [key(file), normalise(git('show', `${BASE}:${file}`))]));

// --- Collect candidates
const projects = new Map();
for (const arg of process.argv.slice(2)) {
  const id = ID.exec(arg)?.[0];
  if (id) projects.set(id, 'given on the command line');
  else console.log(`Ignored "${arg}": no script ID in it.`);
}
const claspJson = path.join(repo, '.clasp.json');
if (fs.existsSync(claspJson)) {
  const id = JSON.parse(fs.readFileSync(claspJson, 'utf8')).scriptId;
  if (id && !projects.has(id)) projects.set(id, 'from .clasp.json');
}
try {
  for (const line of clasp('list --noShorten', backup).split(/\r?\n/)) {
    const match = /^(.*?) - https:\/\/script\.google\.com\/d\/([A-Za-z0-9_-]+)/.exec(line);
    if (match && !projects.has(match[2])) projects.set(match[2], match[1]);
  }
} catch (e) {
  console.log(`clasp list failed: ${mask(String(e.stderr || e.message)).trim()}`);
}

// --- Back up and compare each one
const readScripts = dir => new Map(fs.readdirSync(dir, { recursive: true }).map(String)
  .filter(f => /\.(gs|js)$/.test(f))
  .map(f => [key(f), normalise(fs.readFileSync(path.join(dir, f), 'utf8'))]));

const results = [];
for (const [id, name] of projects) {
  const dir = path.join(backup, id);
  fs.mkdirSync(dir);
  try {
    clasp(`clone ${id}`, dir);
    const live = readScripts(dir);
    const names = [...repoFiles.keys()];
    const differs = names.filter(n => live.has(n) && live.get(n) !== repoFiles.get(n));
    results.push({
      id, name, dir, live, differs,
      same: names.filter(n => live.get(n) === repoFiles.get(n)),
      onlyRepo: names.filter(n => !live.has(n)),
      onlyLive: [...live.keys()].filter(n => !repoFiles.has(n)),
      hasDoGet: [...live.values()].some(t => /function\s+do(Get|Post)\b/.test(t)),
      hasToken: [...live.values()].some(t => /apify_api_\w{20,}/.test(t))
    });
  } catch (e) {
    console.log(`Could not read ${name} (${id}): ${mask(String(e.stderr || e.message)).trim().split('\n')[0]}`);
  }
}
const overlap = r => r.same.length * 2 + r.differs.length;
results.sort((a, b) => overlap(b) - overlap(a));

// --- Report
const out = [`Backed up ${results.length} of ${projects.size} projects to ${backup}`, ''];
results.filter(r => overlap(r) > 0).forEach((r, i) => {
  out.push(`${i + 1}. ${r.name}`, `   https://script.google.com/d/${r.id}/edit`,
    `   Identical: ${r.same.length}   Different: ${r.differs.length}   Only in repo: ${r.onlyRepo.length}   Only in live: ${r.onlyLive.length}`,
    `   Different: ${r.differs.join(', ') || 'none'}`,
    `   Only in repo: ${r.onlyRepo.join(', ') || 'none'}`,
    `   Only in live: ${r.onlyLive.join(', ') || 'none'}`,
    `   Has doGet/doPost: ${r.hasDoGet ? 'yes' : 'no'}   Token written in the code: ${r.hasToken ? 'YES' : 'no'}`, '');
});
if (!results.some(r => overlap(r) > 0)) {
  out.push('No project matches this repo. Run again with the URL from the Sheet: Extensions > Apps Script.');
}
const summary = out.join('\n');
console.log(summary);

const best = results.find(r => overlap(r) > 0);
let diffs = '';
if (best) {
  const scratch = path.join(backup, '_compare');
  for (const [side, files] of [['repo', repoFiles], ['live', best.live]]) {
    fs.mkdirSync(path.join(scratch, side), { recursive: true });
    for (const n of new Set([...best.differs, ...(side === 'live' ? best.onlyLive : [])])) {
      fs.writeFileSync(path.join(scratch, side, `${n}.gs`), mask(files.get(n)) + '\n');
    }
  }
  try {
    execFileSync('git', ['diff', '--no-index', 'repo', 'live'], { cwd: scratch, encoding: 'utf8' });
  } catch (e) {
    diffs = e.stdout || ''; // git diff exits 1 when files differ
  }
  fs.rmSync(scratch, { recursive: true });
}
const report = path.join(backup, 'report.txt');
fs.writeFileSync(report, `${summary}\n\nChanges from repo to the best match (tokens hidden):\n\n${diffs || 'none'}\n`);
console.log(`Report: ${report}`);
