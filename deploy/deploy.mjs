#!/usr/bin/env node
// Deploy Open Storefront to Google Apps Script with clasp.
//
//   node deploy/deploy.mjs              unit tests → build → push → update the Web App deployment
//   node deploy/deploy.mjs --dry-run    build only; print the file list (nothing is sent)
//   node deploy/deploy.mjs --push-only  push code (the editor's @HEAD) without a new Web App version
//   options: --target <name>  --skip-tests  -m "<description>"
//
// GAS projects are flat, so System/Backend, System/Frontend (and QA/Integration
// for targets with includeQa) are copied into deploy/.build/<target>/ under the
// exact names the live project already uses. `clasp push` replaces the whole
// remote file set with that folder. Requires: npm i -g @google/clasp && clasp login.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

const targetsFile = path.join(ROOT, 'deploy', 'targets.json');
if (!fs.existsSync(targetsFile)) fail('ไม่พบ deploy/targets.json ให้คัดลอกจาก deploy/targets.example.json แล้วใส่ ID ของคุณ');
const config = JSON.parse(fs.readFileSync(targetsFile, 'utf8'));
const targetName = option('--target') || config.default;
const target = config.targets[targetName];
if (!target) fail(`ไม่พบ target "${targetName}" ใน deploy/targets.json`);

function fail(msg) { console.error('\n✗ ' + msg); process.exit(1); }
function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, { cwd: opts.cwd || ROOT, stdio: opts.capture ? 'pipe' : 'inherit', shell: true, encoding: 'utf8' });
  if (res.status !== 0 && !opts.allowFail) fail(`คำสั่งล้มเหลว: ${cmd} ${cmdArgs.join(' ')}${opts.capture ? '\n' + (res.stdout || '') + (res.stderr || '') : ''}`);
  return res;
}

// Remote file name (as the live project names it) ← repo source.
function fileMap() {
  const map = [
    ['Code.gs', 'System/Backend/code.gs'],
    ['shipping.gs', 'System/Backend/shipping.gs'],
  ];
  for (const f of fs.readdirSync(path.join(ROOT, 'System/Frontend')).sort()) {
    if (f.endsWith('.html')) map.push([f, 'System/Frontend/' + f]);
  }
  if (target.includeQa) {
    map.push(['integration-tests.gs', 'QA/Integration/integration-tests.gs']);
    map.push(['integration-dashboard.html', 'QA/Integration/integration-dashboard.html']);
  }
  return map;
}

function build() {
  const out = path.join(ROOT, 'deploy', '.build', targetName);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const map = fileMap();
  for (const [dest, src] of map) {
    const abs = path.join(ROOT, src);
    if (!fs.existsSync(abs)) fail('ไม่พบไฟล์ ' + src);
    fs.copyFileSync(abs, path.join(out, dest));
  }
  fs.copyFileSync(path.join(ROOT, 'deploy', 'appsscript.json'), path.join(out, 'appsscript.json'));
  fs.writeFileSync(path.join(out, '.clasp.json'), JSON.stringify({
    scriptId: target.scriptId, rootDir: '', scriptExtensions: ['.gs'], htmlExtensions: ['.html'], jsonExtensions: ['.json']
  }, null, 2));
  // Guard: a template must not include a file that is not being pushed.
  const names = new Set(map.map(([d]) => d.replace(/\.html$/, '')));
  for (const [dest] of map) {
    if (!dest.endsWith('.html')) continue;
    const text = fs.readFileSync(path.join(out, dest), 'utf8');
    for (const m of text.matchAll(/<\?!=\s*include_?\('([^']+)'\)\s*\?>/g)) {
      if (!names.has(m[1])) fail(`${dest} include '${m[1]}' แต่ไม่มีไฟล์นี้ใน build`);
    }
  }
  return { out, map };
}

function gitInfo() {
  const sha = run('git', ['rev-parse', '--short', 'HEAD'], { capture: true }).stdout.trim();
  const subject = run('git', ['log', '-1', '--pretty=%s'], { capture: true }).stdout.trim();
  const dirty = run('git', ['status', '--porcelain', '--untracked-files=no'], { capture: true }).stdout.trim() !== '';
  return { sha, subject, dirty };
}

const dryRun = flag('--dry-run');
const pushOnly = flag('--push-only');
console.log(`▶ target: ${targetName} (${target.scriptId.slice(0, 12)}…)${target.includeQa ? ' + QA files' : ''}`);

if (!flag('--skip-tests')) {
  console.log('▶ unit tests');
  run('npm', ['--prefix', 'QA/unit', 'test'], { capture: true });
  console.log('  ✓ ผ่าน');
}

const { out, map } = build();
console.log(`▶ build: ${map.length + 1} ไฟล์ → ${path.relative(ROOT, out)}`);
if (dryRun) {
  map.forEach(([d, s]) => console.log(`  ${d.padEnd(30)} ← ${s}`));
  console.log('\n(dry-run: ไม่ได้ส่งอะไรขึ้น GAS)');
  process.exit(0);
}

const git = gitInfo();
if (git.dirty) console.warn('  ⚠ มีไฟล์ที่ยังไม่ commit — จะ deploy ตามไฟล์ในเครื่องตอนนี้');

console.log('▶ clasp push');
run('clasp', ['push', '--force'], { cwd: out });
if (pushOnly) { console.log('\n✓ push แล้ว (@HEAD) — ยังไม่ได้อัปเดต Web App'); process.exit(0); }

const desc = (option('-m') || `${git.sha}${git.dirty ? '+dirty' : ''} ${git.subject}`).replace(/"/g, "'").slice(0, 100);
console.log('▶ update Web App deployment');
run('clasp', ['create-deployment', '-i', target.deploymentId, '-d', JSON.stringify(desc)], { cwd: out });
console.log(`\n✓ deploy แล้ว: ${target.webAppUrl || target.deploymentId}`);
