#!/usr/bin/env node
'use strict';
/*
 * Shows how much memory Little Oddling really uses (Linux and macOS).
 * Run it while the pet is running:   npm run mem
 *
 * Why not just look at the system monitor? Electron is several processes that share a lot of memory
 * (libraries, Chromium's code). Tools that add up each process' "RSS" count that shared part again and again,
 * which is how a ~300 MB app can look like 1 GB. "PSS" (Linux) divides shared memory fairly between processes,
 * so it is the honest number.
 */
const { execSync } = require('child_process');
const fs = require('fs');

const out = execSync('ps -eo pid=,ppid=,rss=,args=', { encoding: 'utf8', maxBuffer: 1 << 26 });
const procs = new Map();
for (const line of out.split('\n')) {
  const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
  if (m) procs.set(+m[1], { pid: +m[1], ppid: +m[2], rssKB: +m[3], args: m[4], kids: [] });
}
for (const p of procs.values()) { const par = procs.get(p.ppid); if (par) par.kids.push(p); }

// the main Electron process: started from "npm start" (node_modules/electron) or the installed app, never VS Code
const isRoot = (p) => !/--type=/.test(p.args) &&
  (/node_modules\/electron\/dist\/electron/.test(p.args) || /little-oddling|Little Oddling/i.test(p.args)) &&
  !/\bnpm\b|\bnode\s.*mem\.js|\bps\b|code-server|\/code\b|vscode/i.test(p.args);
const roots = [...procs.values()].filter(isRoot);
if (!roots.length) { console.log('Little Oddling is not running. Start it first (npm start), then run this again.'); process.exit(0); }

const tree = [];
const walk = (p) => { tree.push(p); p.kids.forEach(walk); };
roots.forEach(walk);

const pss = (pid) => {
  try {
    const t = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
    const m = t.match(/^Pss:\s+(\d+) kB/m);
    return m ? +m[1] : null;
  } catch (_) { return null; }
};

let rss = 0, psst = 0, havePss = true;
console.log('\n  PID      type        RSS (MB)   PSS (MB)');
for (const p of tree) {
  const type = (p.args.match(/--type=([\w-]+)/) || [, 'main'])[1];
  const ps = pss(p.pid);
  if (ps === null) havePss = false; else psst += ps;
  rss += p.rssKB;
  console.log(`  ${String(p.pid).padEnd(8)} ${type.padEnd(11)} ${(p.rssKB / 1024).toFixed(0).padStart(8)}   ${ps === null ? '      -' : (ps / 1024).toFixed(0).padStart(8)}`);
}
console.log('  ' + '-'.repeat(44));
console.log(`  ${'total'.padEnd(20)} ${(rss / 1024).toFixed(0).padStart(8)}   ${havePss ? (psst / 1024).toFixed(0).padStart(8) : '      -'}`);
console.log(havePss
  ? `\n  Real memory use ≈ ${(psst / 1024).toFixed(0)} MB (PSS). The RSS total (${(rss / 1024).toFixed(0)} MB) counts shared memory several times.\n`
  : `\n  RSS counts shared memory once per process, so it overstates the real use (macOS doesn't expose PSS).\n`);
