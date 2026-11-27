'use strict';
/*
 * electron-builder hook (Linux only): replace the app's launcher with a tiny script that starts the real
 * binary with --no-sandbox.
 *
 * Why: on Ubuntu 23.10+ (AppArmor blocks unprivileged user namespaces) and some other distros, Electron's
 * sandbox check kills the app at startup *before any of our code runs*, so it "installs but never opens".
 * The flag has to be on the real command line; setting it from JavaScript is too late. Little Oddling only ever
 * loads its own local page, so the sandbox adds nothing here.
 * Works for the AppImage, the .deb (via /usr/bin symlink and the menu entry) and the tar.gz.
 */
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'linux') return;
  const exe = context.packager.executableName;
  const real = path.join(context.appOutDir, exe);
  const bin = real + '.bin';
  if (fs.existsSync(bin)) return;                 // already wrapped
  fs.renameSync(real, bin);
  const script = [
    '#!/bin/sh',
    '# Launcher added by build/afterPack.js: starts Little Oddling without the Chromium sandbox.',
    'SELF="$(readlink -f "$0")"',
    'HERE="$(dirname "$SELF")"',
    `exec "$HERE/${exe}.bin" --no-sandbox "$@"`,
    '',
  ].join('\n');
  fs.writeFileSync(real, script, { mode: 0o755 });
  fs.chmodSync(real, 0o755);
};
