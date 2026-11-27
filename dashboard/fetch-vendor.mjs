#!/usr/bin/env node
// Vendors the MQTT.js browser bundle into dashboard/vendor/ so the dashboard
// has no runtime CDN dependency. Pinned version; run from any directory:
//   node dashboard/fetch-vendor.mjs
// Requires npm and tar on PATH (both present on Ubuntu 24.04 and Windows 10+).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MQTT_VERSION = '5.15.1';
const here = dirname(fileURLToPath(import.meta.url));
const vendorDir = join(here, 'vendor');
const work = mkdtempSync(join(tmpdir(), 'aqua-vendor-'));
const isWin = process.platform === 'win32';

try {
  execFileSync(isWin ? 'npm.cmd' : 'npm', ['pack', `mqtt@${MQTT_VERSION}`, '--pack-destination', work, '--silent'],
    { stdio: ['ignore', 'pipe', 'inherit'], shell: isWin });
  const tgz = readdirSync(work).find((f) => f.endsWith('.tgz'));
  if (!tgz) throw new Error('npm pack produced no tarball');
  execFileSync('tar', ['-xzf', tgz], { cwd: work, stdio: 'inherit' });
  const src = join(work, 'package', 'dist', 'mqtt.min.js');
  mkdirSync(vendorDir, { recursive: true });
  const dest = join(vendorDir, 'mqtt.min.js');
  copyFileSync(src, dest);
  const sha = createHash('sha256').update(readFileSync(dest)).digest('hex');
  writeFileSync(join(vendorDir, 'VERSION.txt'),
    `mqtt@${MQTT_VERSION} dist/mqtt.min.js\nsha256 ${sha}\nsource: npm registry tarball (npm pack)\n`);
  console.log(`vendored mqtt@${MQTT_VERSION} -> ${dest}\nsha256 ${sha}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
