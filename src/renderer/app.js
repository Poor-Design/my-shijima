(() => {
  const OD = window.OD;
  const { clamp } = OD.util;
  const bridge = window.oddling || {
    // no Electron (e.g. opened in a plain browser for a quick look): harmless stand-ins
    init: async () => ({ state: null, first: true, sound: true, bounds: { x: 0, y: 0, w: innerWidth, h: innerHeight }, win: { w: innerWidth, h: innerHeight, ay: innerHeight * 0.6 }, scale: 0.72 }),
    frame() {}, save() {}, menu() {}, quitReady() {}, on() {},
  };

  async function main() {
    const info = await bridge.init();
    let W = info.bounds.w, H = info.bounds.h;
    let ox = info.bounds.x || 0, oy = info.bounds.y || 0;   // where the screen's usable area starts
    const WW = info.win.w, WH = info.win.h, AY = info.win.ay;

    const world = document.getElementById('world');
    const creatureEl = document.getElementById('creature');
    const shadowEl = document.getElementById('shadow');
    const fxEl = document.getElementById('fx');
    const sizeWorld = () => { world.style.width = W + 'px'; world.style.height = H + 'px'; };
    sizeWorld();

    const rig = new OD.Rig(creatureEl, shadowEl, { scale: info.scale });
    const fx = new OD.FX(fxEl);
    const voice = new OD.Voice();
    voice.setMuted(!info.sound);

    const brain = new OD.Brain({
      rig, fx, voice, W, H, state: info.state, first: info.first,
      onDrag: (d) => document.body.classList.toggle('grabbing', d),
    });

    /* ---- the little window is a camera sliding over the screen-sized world ---- */
    const cam = { x: 0, y: 0 };
    let sent = { cx: NaN, cy: NaN, drag: null };
    function follow() {
      const hb = brain.hitbox();
      cam.x = clamp(Math.round(hb.x - WW / 2), 0, Math.max(0, W - WW));
      cam.y = clamp(Math.round(hb.y - AY), 0, Math.max(0, H - WH));
      world.style.transform = `translate(${-cam.x}px, ${-cam.y}px)`;
      const drag = !!brain.pointerDown;
      if (cam.x !== sent.cx || cam.y !== sent.cy || drag !== sent.drag) {
        sent = { cx: cam.x, cy: cam.y, drag };
        bridge.frame(sent);
      }
    }
    function tick(dt) { brain.update(dt); follow(); }
    window.__oddling = { brain, rig, fx, voice, tick, cam };

    /* ---- input ---- */
    bridge.on('cursor', (p) => brain.onCursor(p.x, p.y));
    bridge.on('bounds', (b) => { W = b.w; H = b.h; ox = b.x; oy = b.y; sizeWorld(); brain.setBounds(W, H); });
    bridge.on('sound', (on) => voice.setMuted(!on));
    bridge.on('nap', () => brain.nap());
    bridge.on('nap-cancel', () => brain.wakeUp());
    bridge.on('goodbye', () => brain.goodbye(() => setTimeout(() => bridge.quitReady(), 450)));

    // pointer position in world coordinates (screen position minus the usable-area origin)
    const toWorld = (e) => (typeof e.screenX === 'number' && (e.screenX || e.screenY) ? { x: e.screenX - ox, y: e.screenY - oy } : { x: e.clientX + cam.x, y: e.clientY + cam.y });
    addEventListener('pointermove', (e) => { const p = toWorld(e); brain.onCursor(p.x, p.y); brain.onMove(p.x, p.y); });
    addEventListener('pointerdown', (e) => {
      if (e.button === 2) { bridge.menu(); return; }
      if (e.button !== 0) return;
      voice.ensure();
      const p = toWorld(e); brain.onCursor(p.x, p.y); brain.onDown(p.x, p.y);
    });
    addEventListener('pointerup', (e) => { if (e.button === 0) brain.onUp(); });
    addEventListener('pointercancel', () => brain.onUp());
    addEventListener('contextmenu', (e) => e.preventDefault());
    // (audio can't start until the page has had an interaction; the first poke/pet unlocks it)

    /* ---- loop: full speed when it's doing something, half speed when it's just sitting/sleeping ---- */
    let last = performance.now(), saveT = 0, skip = false, acc = 0;
    const CALM = new Set(['sleep', 'sit', 'idle', '']);
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      acc += dt;
      const calm = CALM.has(brain.tag) && brain.mode === 'free' && !brain.petting && !brain.pointerDown && Math.abs(brain.vx) < 1 && brain.grounded;
      if (calm && (skip = !skip)) return;           // every other frame
      tick(acc); acc = 0;
      saveT -= dt;
      if (saveT <= 0) { saveT = 20; bridge.save(brain.persist()); }
    }
    brain.startIntro();
    follow();
    requestAnimationFrame(frame);
    addEventListener('beforeunload', () => bridge.save(brain.persist()));
  }

  main();
})();
