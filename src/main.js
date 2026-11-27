'use strict';
/*
 * Little Oddling — Electron shell (Linux + macOS, Windows works too).
 *
 * The creature lives in a SMALL transparent, frameless, always-on-top window that is only a bit bigger than the
 * creature and follows it around the screen. Nothing else is on screen, so there is no click-through trickery:
 * everywhere outside that little window, clicks go to your apps as normal.
 * The window never takes keyboard focus (so the window manager never draws a focus outline / shadow around it).
 * The global cursor is polled here so the creature can look at it even when it is not over the window.
 */
const { app, BrowserWindow, screen, ipcMain, Menu, Tray, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const IS_MAC = process.platform === 'darwin';
const IS_LINUX = process.platform === 'linux';

if (IS_LINUX) {
  // Moving / always-on-top windows only work under X11 (or XWayland), not native Wayland.
  app.commandLine.appendSwitch('ozone-platform', 'x11');
  app.commandLine.appendSwitch('enable-transparent-visuals');
  if (!process.env.ODDLING_GPU) app.disableHardwareAcceleration();
  // Only our own local page is ever loaded, so the sandbox adds nothing here, and on Ubuntu 23.10+ it blocks
  // packaged (AppImage) Electron apps from starting at all.
  if (app.isPackaged) app.commandLine.appendSwitch('no-sandbox');
}
// keep the footprint small
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=64');
app.commandLine.appendSwitch('disable-features', 'Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,CalculateNativeWinOcclusion');

/* ---------- tiny log file, so a failed start is never a mystery (Linux: ~/.config/Little Oddling/oddling.log) ---------- */
function log(...a) {
  try {
    const f = path.join(app.getPath('userData'), 'oddling.log');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    try { if (fs.statSync(f).size > 200000) fs.truncateSync(f, 0); } catch (_) { /* no log yet */ }
    fs.appendFileSync(f, new Date().toISOString() + ' ' + a.join(' ') + '\n');
  } catch (_) { /* logging must never break the pet */ }
}
process.on('uncaughtException', (e) => { log('uncaughtException', (e && e.stack) || e); });
process.on('unhandledRejection', (e) => { log('unhandledRejection', (e && e.stack) || e); });
log('--- start', 'v' + app.getVersion(), 'packaged=' + app.isPackaged, process.platform + '/' + process.arch,
  'session=' + (process.env.XDG_SESSION_TYPE || '?'), 'electron=' + process.versions.electron);

let win = null;
let tray = null;
let quitting = false;
let dragging = false;
let pos = { x: NaN, y: NaN };
let layout = null;
let store = { sound: true, pet: null };

/* ---------- tiny persistence (personality, bond, sound) ---------- */
const storeFile = () => path.join(app.getPath('userData'), 'oddling.json');
function loadStore() {
  try { store = Object.assign(store, JSON.parse(fs.readFileSync(storeFile(), 'utf8'))); } catch (_) { /* first run */ }
}
function saveStore() {
  try {
    fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
    fs.writeFileSync(storeFile(), JSON.stringify(store));
  } catch (_) { /* not worth bothering anyone */ }
}

/* ---------- size of the creature and of its little window ---------- */
function workArea() { return screen.getPrimaryDisplay().workArea; }

function computeLayout() {
  const wa = workArea();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const scale = process.env.ODDLING_SCALE
    ? Number(process.env.ODDLING_SCALE)
    : clamp(Math.min(wa.width, wa.height) / 1500, 0.55, 0.9) * (wa.height > 1300 ? 1.2 : 1);
  const hw = 62 * scale + 55;        // half width: body + arms + room for fast flings
  const up = 75 * scale + 70;        // above the body's centre: ears, sprout, hearts, zzz
  const down = 62 * scale + 45;      // below it: feet, shadow, landing dust
  return { scale, w: Math.round(hw * 2), h: Math.round(up + down), ay: Math.round(up) };
}

function createWindow() {
  layout = computeLayout();
  const wa = workArea();
  win = new BrowserWindow({
    x: wa.x + Math.round((wa.width - layout.w) / 2), y: wa.y + wa.height - layout.h, width: layout.w, height: layout.h,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: !!process.env.ODDLING_FOCUSABLE,     // never steal focus; avoids focus outlines/shadows from the WM
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.showInactive(); log('window shown'); });
  win.on('closed', () => { win = null; });
  win.webContents.on('render-process-gone', (_e, d) => log('renderer gone', JSON.stringify(d)));
  win.webContents.on('did-fail-load', (_e, code, desc) => log('did-fail-load', code, desc));
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) log('page error:', message); });
}

function worldBounds() {
  const wa = workArea();
  return { x: wa.x, y: wa.y, w: wa.width, h: wa.height };
}
function onDisplayChange() { if (win) win.webContents.send('od:bounds', worldBounds()); }

/* ---------- global cursor (so it can look at you, get curious, flinch...) ---------- */
let last = { x: NaN, y: NaN, t: 0 };
function pump() {
  if (!win || win.isDestroyed() || dragging) return;
  const p = screen.getCursorScreenPoint();
  // over the creature's own window the page gets real pointer events, so don't double-feed it
  if (layout && p.x >= pos.x && p.x <= pos.x + layout.w && p.y >= pos.y && p.y <= pos.y + layout.h) return;
  const wa = workArea();
  const x = p.x - wa.x, y = p.y - wa.y, now = Date.now();
  if (x !== last.x || y !== last.y || now - last.t > 400) {
    last = { x, y, t: now };
    win.webContents.send('od:cursor', { x, y });
  }
}

/* ---------- menu (hidden away: right-click the creature or use the tray icon) ---------- */
function buildMenu() {
  const items = [
    {
      label: 'Sound', type: 'checkbox', checked: store.sound,
      click: (mi) => { store.sound = mi.checked; saveStore(); if (win) win.webContents.send('od:sound', store.sound); },
    },
    { label: 'Tuck in for a nap', click: () => { if (win) win.webContents.send('od:nap'); } },
  ];
  if (app.isPackaged && !IS_LINUX) {
    items.push({
      label: 'Start with computer', type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (mi) => app.setLoginItemSettings({ openAtLogin: mi.checked }),
    });
  }
  items.push({ type: 'separator' }, { label: 'Say goodbye', click: goodbye });
  return Menu.buildFromTemplate(items);
}

function goodbye() {
  if (quitting) return;
  quitting = true;
  if (win) win.webContents.send('od:goodbye');
  setTimeout(() => app.quit(), 2600);   // safety net if the renderer is busy
}

/* ---------- tray icon, drawn in code so there are no asset files ---------- */
function makeTrayIcon() {
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const put = (x, y, r, g, b, a) => {
    const i = (y * size + x) * 4;
    buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = a;   // BGRA
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5 - size / 2) / (size * 0.40);
      const ny = (y + 0.5 - size * 0.56) / (size * 0.36);
      const squish = ny < 0 ? 1 + 0.18 * ny : 1;                  // slightly narrower at the top: egg-ish
      const d = Math.sqrt((nx * squish) * (nx * squish) + ny * ny);
      const edge = Math.min(1, Math.max(0, (1 - d) * 9));
      if (edge <= 0) continue;
      let col = IS_MAC ? [0, 0, 0] : [245, 207, 196];
      const ex = Math.abs(x + 0.5 - size / 2) - 5.2;
      const ey = y + 0.5 - size * 0.56;
      if (ex * ex + ey * ey < 4.2) { if (IS_MAC) { put(x, y, 0, 0, 0, 0); continue; } col = [59, 42, 62]; }
      put(x, y, col[0], col[1], col[2], Math.round(edge * 255));
    }
  }
  const img = nativeImage.createFromBitmap(buf, { width: size, height: size });
  const out = img.resize({ width: 18, height: 18, quality: 'best' });
  if (IS_MAC) out.setTemplateImage(true);
  return out;
}

function createTray() {
  try {
    tray = new Tray(makeTrayIcon());
    tray.setToolTip('Little Oddling');
    tray.on('click', () => tray.popUpContextMenu(buildMenu()));
    tray.on('right-click', () => tray.popUpContextMenu(buildMenu()));
  } catch (_) { /* some Linux desktops have no tray; the right-click menu still works */ }
}

/* ---------- ipc ---------- */
ipcMain.handle('od:init', () => ({
  state: store.pet, first: !store.pet, sound: store.sound,
  bounds: worldBounds(), scale: layout.scale, win: { w: layout.w, h: layout.h, ay: layout.ay },
  platform: process.platform,
}));

// the renderer says where the little window should be (top-left, in world coordinates)
ipcMain.on('od:frame', (_e, f) => {
  dragging = !!f.drag;
  if (!win || win.isDestroyed()) return;
  const wa = workArea();
  const x = wa.x + f.cx, y = wa.y + f.cy;
  if (x !== pos.x || y !== pos.y) { pos = { x, y }; win.setBounds({ x, y, width: layout.w, height: layout.h }); }
});
ipcMain.on('od:save', (_e, s) => { store.pet = s; saveStore(); });
ipcMain.on('od:menu', () => { if (win) buildMenu().popup({ window: win }); });
ipcMain.on('od:quit-ready', () => app.quit());

/* ---------- lifecycle ---------- */
if (!app.requestSingleInstanceLock()) {
  // Another Little Oddling is already running (e.g. the one you started with `npm start`): it says hello instead.
  log('another instance is already running; exiting');
  app.quit();
} else {
  app.on('child-process-gone', (_e, d) => log('child process gone', JSON.stringify(d)));
  app.on('second-instance', () => { if (win) win.webContents.send('od:nap-cancel'); });
  app.whenReady().then(() => {
    if (IS_MAC && app.dock) app.dock.hide();
    loadStore();
    createWindow();
    createTray();
    setInterval(pump, 50);
    setInterval(() => { try { if (win) win.moveTop(); } catch (_) { /* ignore */ } }, 4000);
    screen.on('display-metrics-changed', onDisplayChange);
    screen.on('display-added', onDisplayChange);
    screen.on('display-removed', onDisplayChange);
  });
  app.on('window-all-closed', () => app.quit());
}
