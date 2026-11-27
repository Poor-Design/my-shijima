/*
 * The Oddling's mind.
 *
 *  - mood:      sleepy / energy / happy / lonely drift over time and tilt what it feels like doing
 *  - senses:    it watches your cursor (speed, distance, hovering, petting) and reacts
 *  - physics:   gravity, hops, walls, being carried and thrown, hanging off the top edge
 *  - behaviour: every little habit is a generator that sets a pose, waits, sets another pose...
 *               so it can be interrupted at any moment (poke it while it's sneezing!)
 *
 * Nothing here draws anything: it only sets spring targets on the rig.
 */
(() => {
  const OD = (window.OD = window.OD || {});
  const { clamp, lerp, rand, randi, pick, chance } = OD.util;

  const G = 2600;                 // gravity, px/s^2
  const CARRY_PY = 104;           // pivot (above the feet, in design units) when held by the head
  const HANG_PY = 118;            // pivot when hanging by the hands
  const HANG_ARM = 1.75;          // arms stretch while hanging

  const DEFAULTS = () => ({
    sx: 1, sy: 1, rot: 0, dy: 0,
    lidL: 0, lidR: 0, happy: 0, eye: 1,
    mOpen: 0, mCurve: 0.35, mW: 1, tongue: 0,
    armL: 12, armR: 12, armLen: 1, earL: 14, earR: 14,
    s1: 0, s2: 0, bud: 0.25, bloom: 0, blush: 0.25,
    spread: 0, footL: 0, footR: 0,
    browA: 0, browY: 0, browOp: 0,
  });

  const POSE = {
    sit: { sy: 0.9, sx: 1.05, dy: 1, spread: 7, earL: 10, earR: 10 },
    sleep: { sx: 1.16, sy: 0.8, dy: 2, lidL: 1, lidR: 1, mCurve: 0.1, mW: 0.7, earL: 52, earR: 52, armL: 4, armR: 4, s1: 30, s2: 25, bud: 0.05, blush: 0.45, spread: 6 },
  };

  // behaviours that may be interrupted by "something caught my attention" reactions
  const LOW = new Set(['', 'idle', 'sit', 'wander', 'lookAround', 'stretch', 'blep', 'bubble', 'bloom', 'stare', 'peek', 'seek', 'dance', 'hopPlay', 'hiccup', 'yawn']);

  class Brain {
    constructor(o) {
      this.rig = o.rig; this.fx = o.fx; this.voice = o.voice;
      this.S = this.rig.S;
      this.W = o.W; this.H = o.H;
      this.onGrab = o.onGrab || (() => {});
      this.onDrag = o.onDrag || (() => {});
      this.onGoodbyeDone = null;

      // who it is (persisted between launches)
      const p = (this.pst = Object.assign({ bond: 0.15, born: Date.now(), launches: 0, traits: null }, o.state || {}));
      if (!p.traits) {
        p.traits = { playful: rand(0.55, 0.95), shy: rand(0.2, 0.7), sleepy: rand(0.4, 0.85), quirky: rand(0.6, 1), pitch: rand(0.92, 1.1) };
      }
      p.launches = (p.launches || 0) + 1;
      this.voice.base = p.traits.pitch || 1;
      this.first = !!o.first;

      this.time = 0; this.dt = 0.016;
      this.recalcBounds();
      this.x = this.W * 0.5; this.y = this.floor; this.vx = 0; this.vy = 0;
      this.grounded = true; this.mode = 'free'; this.tag = '';
      this.allowOut = false; this.tumbling = false; this.py = 0;
      this.lastImpact = 0; this.walkPhase = 0; this.walkMix = 0; this.pvx = 0;

      const h = new Date().getHours();
      const late = h >= 23 || h < 5 ? 0.35 : 0;
      this.mood = { sleepy: 0.1 + late, energy: 0.8, happy: 0.5 + p.bond * 0.2, lonely: 0.25 };

      this.cur = { x: this.W * 0.5, y: this.H * 0.4, vx: 0, vy: 0, speed: 0, lastX: null, lastY: null, lastT: 0, moveT: 0, inside: false, dist: 999, off: false, seen: false };
      this.pointerDown = false; this.grab = null;
      this.petting = false; this.petAcc = 0; this.petGap = 0; this.petTime = 0; this.petWasSleeping = false;
      this.hoverT = 0; this.nearT = 0; this.pokes = []; this.welcomePending = false;
      this.hvx = 0; this.hvy = 0;

      this.base = DEFAULTS(); this.direct = {}; this.look = null;
      this.gaze = { mode: 'cursor' }; this.gazeT = 1;
      this.blinkT = rand(1.5, 4); this.blinkOn = 0; this.earT = rand(3, 8);
      this.gen = null; this.wait = 0; this.waitFn = null; this.pending = null;
      this.lastTag = ''; this.coolUntil = {}; this.afterLandKind = null;
      this.sulking = false; this.saveT = 0;

      this.table = [
        // name, fn, weight(), cooldown seconds
        ['wander', this.b_wander, () => 3.0 * (0.45 + this.mood.energy) * (0.6 + p.traits.playful * 0.8), 0],
        ['sit', this.b_sit, () => 2.2 + this.mood.sleepy * 2.4, 0],
        ['lookAround', this.b_lookAround, () => 2.0, 8],
        ['stretch', this.b_stretch, () => 0.5 + this.mood.sleepy * 1.0, 40],
        ['yawn', this.b_yawn, () => (this.mood.sleepy > 0.35 ? 1.6 * this.mood.sleepy : 0), 30],
        ['sleep', this.b_sleep, () => (this.mood.sleepy > 0.82 ? 22 : this.mood.sleepy > 0.66 ? 3 : 0), 60],
        ['hopPlay', this.b_hopPlay, () => (this.mood.energy > 0.5 && this.mood.happy > 0.4 ? 1.5 * p.traits.playful : 0), 25],
        ['pirouette', this.b_pirouette, () => (this.mood.energy > 0.55 ? 0.8 * p.traits.playful : 0), 60],
        ['hiccup', this.b_hiccup, () => 0.35, 120],
        ['sneeze', this.b_sneeze, () => 0.35, 120],
        ['dance', this.b_dance, () => (this.mood.happy > 0.6 && this.mood.energy > 0.5 ? 0.9 : 0), 90],
        ['stare', this.b_stare, () => 0.6 * p.traits.quirky, 60],
        ['blep', this.b_blep, () => 0.6, 45],
        ['bubble', this.b_bubble, () => 0.5, 70],
        ['bloom', this.b_bloom, () => (this.mood.happy > 0.5 ? 0.55 : 0), 80],
        ['peek', this.b_peek, () => 0.5 * (0.4 + p.traits.shy), 90],
        ['seek', this.b_seek, () => (this.cur.seen && !this.cur.off ? this.mood.lonely * 3.2 + p.bond * 0.7 : 0), 35],
      ];
    }

    /* ======================================================== setup ==== */
    recalcBounds() {
      const m = 62 * this.S;
      this.minX = m; this.maxX = this.W - m;
      this.floor = this.H - 1;
      this.topY = 0;
    }
    setBounds(w, h) {
      this.W = w; this.H = h;
      this.recalcBounds();
      if (this.grounded && this.mode === 'free') this.y = this.floor;
    }
    persist() { return this.pst; }

    /* ============================================== state machine ====== */
    reset() { this.base = DEFAULTS(); this.direct = {}; this.look = null; }
    pose(o) { Object.assign(this.base, o); }

    start(fn, tag, ...args) {
      this.stopCurrent();
      this.tag = tag || '';
      this.gen = fn.apply(this, args);
      this.wait = 0; this.waitFn = null;
      this.reset();
    }
    then(fn, tag, ...args) { this.pending = { fn, tag, args }; }      // safe to call from inside a behaviour
    stopCurrent() {
      if (this.gen) { try { this.gen.return(); } catch (_) { /* generator is mid-run; it will end by itself */ } }
      this.gen = null; this.waitFn = null;
      this.look = null; this.direct = {}; this.gazeT = 0;
      this.allowOut = false; this.sulking = false;
      this.fx.dizzy(false);
      if (!this.petting) this.voice.stopPurr();
      if (this.grounded) this.vx = 0;
    }
    step(dt) {
      if (this.pending) { const p = this.pending; this.pending = null; this.start(p.fn, p.tag, ...p.args); }
      if (!this.gen) { this.tag = ''; this.chooseNext(); return; }
      if (this.waitFn) { if (!this.waitFn()) return; this.waitFn = null; }
      else if (this.wait > 0) { this.wait -= dt; if (this.wait > 0) return; }
      const g = this.gen;
      let r;
      try { r = g.next(); } catch (err) { console.error('[oddling] behaviour error', err); if (this.gen === g) { this.gen = null; this.tag = ''; } return; }
      if (r.done) { if (this.gen === g) { this.gen = null; this.tag = ''; } return; }
      const v = r.value;
      if (typeof v === 'number') this.wait = v;
      else if (typeof v === 'function') this.waitFn = v;
    }
    interruptible() { return this.mode === 'free' && !this.petting && LOW.has(this.tag); }

    chooseNext() {
      const t = this.time;
      if (this.lastTag !== 'idle' && chance(0.5)) {
        this.lastTag = 'idle';
        this.start(this.b_idle, 'idle', rand(1.2, 4.2));
        return;
      }
      let total = 0;
      const ws = this.table.map(([name, , wf]) => {
        let w = t < (this.coolUntil[name] || 0) ? 0 : Math.max(0, wf());
        if (name === this.lastTag) w *= 0.15;
        total += w;
        return w;
      });
      let r = Math.random() * total;
      let idx = 0;
      for (; idx < ws.length; idx++) { r -= ws[idx]; if (r <= 0) break; }
      idx = Math.min(idx, this.table.length - 1);
      const [name, fn, , cd] = this.table[idx];
      this.coolUntil[name] = t + cd;
      this.lastTag = name;
      this.start(fn, name);
    }

    /* ======================================================== input ==== */
    onCursor(x, y) {
      const c = this.cur;
      const moved = c.lastX === null ? 99 : Math.hypot(x - c.lastX, y - c.lastY);
      if (c.lastX !== null && moved > 0.01) {
        const dtc = this.time - c.lastT;
        if (dtc >= 0.004) {
          const k = Math.min(1, dtc * 14);
          c.vx = lerp(c.vx, (x - c.lastX) / dtc, k);
          c.vy = lerp(c.vy, (y - c.lastY) / dtc, k);
          c.lastT = this.time;
        }
      }
      if (c.lastX === null) c.lastT = this.time;
      if (moved > 1.5) {
        const was = this.time - c.moveT;
        if (c.seen && was > 90 && this.tag !== 'sleep') this.welcomePending = true;
        c.moveT = this.time;
      }
      c.x = x; c.y = y; c.lastX = x; c.lastY = y; c.seen = true;
      c.off = x < 0 || y < 0 || x > this.W || y > this.H;
    }

    onDown(x, y) {
      const hb = this.hitbox();
      const dx = (x - hb.x) / hb.rx, dy = (y - hb.y) / hb.ry;
      if (dx * dx + dy * dy > 1) return;
      this.pointerDown = true;
      this.grab = { x, y, moved: false };
      this.onDrag(true);
    }
    onMove(x, y) {
      if (!this.pointerDown || !this.grab || this.grab.moved) return;
      if (Math.hypot(x - this.grab.x, y - this.grab.y) > 7) { this.grab.moved = true; this.startCarry(); }
    }
    onUp() {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      this.onDrag(false);
      if (this.mode === 'carried') this.release();
      else this.poke();
      this.grab = null;
    }

    hitbox() { return this.rig.hitbox(this.x, this.y); }
    head() { const c = this.rig.center(this.x, this.y); return { x: c.x, y: c.y - 52 * this.S * this.rig.s.sy.x }; }
    mouth() { const c = this.rig.center(this.x, this.y); return { x: c.x, y: c.y + 14 * this.S }; }

    /* ======================================================== update === */
    update(dt) {
      dt = Math.min(dt, 0.05);
      this.dt = dt; this.time += dt;
      this.updateMood(dt);
      this.updateSenses(dt);
      this.updateReactions(dt);
      this.updatePetting(dt);
      if (this.mode === 'carried') this.updateCarried(dt);
      else this.step(dt);
      this.physics(dt);
      this.animate(dt);
      this.rig.step(dt);
      this.rig.render(this.x, this.y, this.shadow());
      this.fx.update(dt, this.head());
      this.pvx = this.vx;
    }

    shadow() {
      const h = Math.max(0, this.floor - this.y + (this.mode === 'hanging' ? 0 : 0));
      const air = this.mode === 'hanging' ? 0.9 : clamp(1 - h / 380, 0.15, 1);
      const sx = Math.abs(this.rig.s.sx.x);
      return { fy: this.floor, a: 0.95 * air * (this.mode === 'hanging' ? 0.35 : 1), k: clamp(air * (0.85 + sx * 0.15) * (this.tag === 'sleep' ? 1.18 : 1), 0.2, 1.3) };
    }

    updateMood(dt) {
      const m = this.mood, p = this.pst, sleeping = this.tag === 'sleep';
      const h = new Date().getHours();
      const night = h >= 23 || h < 5 ? 1 : h >= 21 || h < 7 ? 0.4 : 0;
      this.idleFor = this.time - this.cur.moveT;
      if (sleeping) m.sleepy = Math.max(0, m.sleepy - dt * 0.0085);
      else m.sleepy = Math.min(1, m.sleepy + dt * (0.0032 + night * 0.004 + (this.idleFor > 120 ? 0.006 : 0)) * (0.6 + p.traits.sleepy * 0.8));
      if (!sleeping) m.lonely = clamp(m.lonely + dt * 0.0022 * (1 + p.bond), 0, 1);
      const hb = 0.45 + p.bond * 0.25;
      m.happy += (hb - m.happy) * dt * 0.01;
      m.energy = clamp(0.85 - m.sleepy * 0.55 + Math.sin(this.time / 83) * 0.12, 0.1, 1);
      p.bond = Math.max(0.05, p.bond - dt * 0.00001);
    }

    updateSenses(dt) {
      const c = this.cur;
      if (this.time - c.lastT > 0.08) {             // no fresh sample: let the velocity fade
        const k = Math.exp(-dt * 12);
        c.vx *= k; c.vy *= k;
      }
      c.speed = Math.hypot(c.vx, c.vy);
      const hb = this.hitbox();
      const dx = (c.x - hb.x) / hb.rx, dy = (c.y - hb.y) / hb.ry;
      c.inside = dx * dx + dy * dy <= 1 && !c.off;
      c.dist = Math.hypot(c.x - hb.x, c.y - hb.y);
    }

    updateReactions(dt) {
      const c = this.cur, t = this.time;
      const sleeping = this.tag === 'sleep';
      if (this.mode !== 'free' || !c.seen) return;

      // cursor whips past very close: flinch (asleep: just an ear twitch)
      if (c.speed > 1700 && c.dist < this.S * 330 && !c.inside && t > (this.coolUntil.flinch || 0)) {
        this.coolUntil.flinch = t + 7;
        if (sleeping) { this.rig.kick('earL', 500); this.rig.kick('earR', -300); }
        else if (this.interruptible()) this.start(this.b_startle, 'startle', 'flinch');
      }

      // cursor lingers nearby: curious
      if (!sleeping && c.dist < this.S * 230 && c.speed < 120 && !c.inside) this.nearT += dt;
      else this.nearT = Math.max(0, this.nearT - dt * 2);
      if (this.nearT > 1.8 && t > (this.coolUntil.curious || 0) && this.interruptible()) {
        this.coolUntil.curious = t + 30; this.nearT = 0;
        this.start(this.b_curious, 'curious');
      }

      // you're back after a long while
      if (this.welcomePending && this.interruptible()) {
        this.welcomePending = false;
        if (t > (this.coolUntil.welcome || 0)) { this.coolUntil.welcome = t + 60; this.start(this.b_back, 'back'); }
      }

      // hovering over it, holding still: asks for pets
      if (c.inside && !this.pointerDown && c.speed < 60 && !sleeping) {
        this.hoverT += dt;
        if (this.hoverT > 2.6 && t > (this.coolUntil.mrrp || 0)) { this.coolUntil.mrrp = t + 25; this.voice.mrrp(); }
      } else this.hoverT = 0;
    }

    updatePetting(dt) {
      const c = this.cur;
      const hov = c.inside && !this.pointerDown && this.mode === 'free';
      const moving = hov && c.speed > 60 && c.speed < 2300;
      if (moving) { this.petAcc += dt; this.petGap = 0; }
      else if (hov) this.petGap += dt;
      else { this.petGap += dt * 2; this.petAcc = Math.max(0, this.petAcc - dt * 2); }

      if (this.petting) {
        this.petTime += dt;
        this.pst.bond = Math.min(1, this.pst.bond + dt * 0.0009 * (1 - this.pst.bond));
        this.mood.happy = Math.min(1, this.mood.happy + dt * 0.12);
        this.mood.lonely = Math.max(0, this.mood.lonely - dt * 0.08);
        if (!hov || this.petGap > 0.9) { this.petting = false; }
      } else if (hov && this.petAcc > 0.4 && this.mode === 'free') {
        this.petting = true; this.petTime = 0; this.petAcc = 0;
        this.petWasSleeping = this.tag === 'sleep';
        this.start(this.b_petted, 'petted');
      }
    }

    /* ======================================================= physics === */
    hop(dx, h) {
      const v0 = Math.sqrt(2 * G * h);
      const air = (2 * v0) / G;
      if (this.x + dx > this.maxX || this.x + dx < this.minX) dx = -dx;
      this.vy = -v0; this.vx = dx / air; this.grounded = false;
    }
    *untilGround() { while (!this.grounded && this.mode === 'free') yield 0; }

    physics(dt) {
      if (this.mode === 'carried') return;
      if (this.mode === 'hanging') {
        const hangY = 4 + HANG_PY * this.S;
        this.y += (hangY - this.y) * (1 - Math.exp(-dt * 16));
        return;
      }
      const lo = this.allowOut ? -60 : this.minX, hi = this.allowOut ? this.W + 60 : this.maxX;
      if (this.grounded) {
        this.x += this.vx * dt;
        this.y = this.floor;
        if (this.x < lo) this.x = Math.min(lo, this.x + 420 * dt);          // glide back inside
        else if (this.x > hi) this.x = Math.max(hi, this.x - 420 * dt);
      } else {
        this.vy += G * dt;
        this.vx *= 1 - 0.1 * dt;
        this.x += this.vx * dt; this.y += this.vy * dt;
        if (this.x < lo) { if (Math.abs(this.vx) > 450) this.hitWall(); this.x = lo; this.vx = Math.abs(this.vx) * 0.5; }
        if (this.x > hi) { if (Math.abs(this.vx) > 450) this.hitWall(); this.x = hi; this.vx = -Math.abs(this.vx) * 0.5; }
        const headRoom = 84 * this.S;
        if (this.y - headRoom < 0 && this.vy < 0) { this.y = headRoom; this.vy = Math.abs(this.vy) * 0.25; }
        if (this.y >= this.floor && this.vy >= 0) {
          this.y = this.floor;
          const impact = this.vy;
          this.vy = 0; this.vx *= 0.35; this.grounded = true;
          this.land(impact);
        }
      }
    }
    hitWall() { this.voice.oof(); this.rig.s.sx.x = 0.8; this.rig.s.sx.v = 0; this.fx.puff(this.x, this.y - 30 * this.S, 3); }

    land(impact) {
      const r = this.rig;
      this.lastImpact = impact;
      if (this.py !== 0) this.switchPivot(0);
      this.y = this.floor;
      this.tumbling = false;
      const sq = clamp(impact / 2600, 0.02, 0.38);
      r.s.sy.x = 1 - sq; r.s.sx.x = 1 + sq * 0.9; r.s.sy.v = 0; r.s.sx.v = 0;
      if (impact > 520) this.voice.thud(clamp(impact / 2400, 0.2, 1));
      if (impact > 800) this.fx.puff(this.x, this.y - 2, impact > 1400 ? 7 : 4);
    }

    /* move the rotation pivot without the body visibly jumping */
    switchPivot(newPy) {
      const c0 = this.rig.center(this.x, this.y);
      this.py = newPy; this.rig.snap('py', newPy);
      const c1 = this.rig.center(this.x, this.y);
      this.x += c0.x - c1.x; this.y += c0.y - c1.y;
    }

    /* ======================================================== carry ==== */
    startCarry() {
      this.stopCurrent();
      this.petting = false; this.petAcc = 0; this.voice.stopPurr();
      this.mode = 'carried'; this.tag = 'carried';
      this.grounded = false; this.vx = 0; this.vy = 0; this.carryT = 0; this.tumbling = false;
      this.reset();
      this.switchPivot(CARRY_PY);
      this.hvx = 0; this.hvy = 0;
      this.voice.eep();
      const h = this.head(); this.fx.mark('!', h.x, h.y - 8);
      this.onGrab(true);
    }
    updateCarried(dt) {
      const S = this.S;
      this.carryT += dt;
      const tx = this.cur.x, ty = this.cur.y + CARRY_PY * S;
      const k = 1 - Math.exp(-dt * 22);
      const px = this.x, py = this.y;
      this.x += (tx - this.x) * k; this.y += (ty - this.y) * k;
      this.hvx = lerp(this.hvx, (this.x - px) / dt, 0.3);
      this.hvy = lerp(this.hvy, (this.y - py) / dt, 0.3);
      const worried = this.carryT < 1.3 || this.pst.bond < 0.4;
      const w = this.carryT;
      this.pose({
        sy: 1.04 + clamp(Math.abs(this.hvy) / 4000, 0, 0.06),
        armL: 166 + Math.sin(w * 12) * (worried ? 14 : 4), armR: 166 + Math.sin(w * 12 + 1.2) * (worried ? 14 : 4),
        armLen: 1.12,
        eye: worried ? 1.3 : 1.05, mOpen: worried ? 0.5 : 0, mCurve: worried ? 0 : 0.7,
        browOp: worried ? 1 : 0, browA: 14, browY: -2,
        footL: 4 + Math.sin(w * 10) * 4, footR: 4 + Math.sin(w * 10 + 2) * 4,
        earL: 38, earR: 38, blush: worried ? 0.1 : 0.5, s1: clamp(-this.hvx * 0.01, -15, 15),
      });
      this.pose({ rot: clamp(this.hvx * 0.016, -42, 42) });
      if (worried && chance(dt * 1.2)) { const h = this.head(); this.fx.sweat(h.x + 18 * S, h.y + 6); }
    }
    release() {
      this.onGrab(false);
      const c = this.cur, S = this.S;
      if (c.y < 90) { this.startHang(); return; }
      this.mode = 'free';
      this.switchPivot(52);
      const vx = clamp(c.vx * 0.9, -2600, 2600), vy = clamp(c.vy * 0.9, -2200, 1800);
      this.vx = vx; this.vy = vy; this.grounded = false;
      const thrown = Math.hypot(vx, vy) > 800;
      this.start(this.b_airborne, 'airborne', thrown ? 'thrown' : 'drop');
      void S;
    }

    startHang() {
      this.stopCurrent();
      this.mode = 'hanging'; this.vx = 0; this.vy = 0; this.grounded = false;
      this.switchPivot(HANG_PY);
      this.start(this.b_hang, 'hang');
    }
    letGo() {
      this.mode = 'free'; this.grounded = false; this.vx = rand(-30, 30); this.vy = 0;
      this.switchPivot(52);
      this.then(this.b_airborne, 'airborne', 'drop');
    }

    /* ===================================================== reactions === */
    poke() {
      const t = this.time;
      this.pokes = this.pokes.filter((p) => t - p < 4); this.pokes.push(t);
      const n = this.pokes.length;
      this.mood.lonely = Math.max(0, this.mood.lonely - 0.1);
      const h = this.head();
      if (this.mode === 'hanging') {
        this.voice.poke(); this.fx.mark('!', h.x, h.y - 8);
        this.rig.kick('rot', rand(0, 1) > 0.5 ? 260 : -260);
        if (chance(0.45)) this.letGo();
        return;
      }
      if (this.tag === 'sleep') { this.mood.sleepy = Math.max(0, this.mood.sleepy - 0.25); this.start(this.b_startle, 'startle', 'woken'); return; }
      if (n >= 4) this.start(this.b_sulk, 'sulk');
      else if (n === 3) this.start(this.b_huff, 'huff');
      else if (n === 2 && chance(0.65)) this.start(this.b_giggle, 'giggle');
      else this.start(this.b_startle, 'startle', 'poke');
    }

    nap() { this.mood.sleepy = Math.max(this.mood.sleepy, 0.9); if (this.mode === 'free' && this.tag !== 'sleep') this.start(this.b_sleep, 'sleep'); }
    // launching the app a second time: wake it up, or at least make it wave hello ("I'm already here!")
    wakeUp() {
      if (this.tag === 'sleep') { this.mood.sleepy = 0; this.start(this.b_startle, 'startle', 'woken'); }
      else if (this.interruptible()) this.start(this.b_back, 'back');
    }
    goodbye(done) { this.onGoodbyeDone = done; if (this.mode === 'carried') { this.mode = 'free'; this.switchPivot(0); this.grounded = false; } this.start(this.b_goodbye, 'goodbye'); }

    /* ====================================================== animation ==== */
    animate(dt) {
      const S = this.S, r = this.rig, t = Object.assign({}, this.base);
      const time = this.time, m = this.mood;
      const sleeping = this.tag === 'sleep';
      const walking = this.grounded && Math.abs(this.vx) > 8 && this.mode === 'free';
      this.walkMix = lerp(this.walkMix, walking ? 1 : 0, Math.min(1, dt * 10));

      // breathing + idle sway
      const br = Math.sin(time * (sleeping ? 1.3 : 1.9));
      t.sy += br * (sleeping ? 0.02 : 0.012);
      t.sx -= br * (sleeping ? 0.012 : 0.007);
      t.rot += Math.sin(time * 0.8) * (sleeping ? 0.4 : 1.1);

      // waddle
      if (walking) this.walkPhase += Math.abs(this.vx) * dt * 0.13;
      const wp = this.walkPhase, wm = this.walkMix;
      if (wm > 0.01) {
        const s = Math.sin(wp);
        t.rot += s * 5 * wm + Math.sign(this.vx) * 3 * wm;
        t.dy += -Math.abs(s) * 3.2 * wm;
        t.footL += Math.max(0, s) * 5.5 * wm; t.footR += Math.max(0, -s) * 5.5 * wm;
        t.armL += s * 14 * wm; t.armR -= s * 14 * wm;
        t.sy += Math.sin(wp * 2) * 0.02 * wm;
        t.earL += Math.cos(wp * 2) * 5 * wm; t.earR += Math.cos(wp * 2 + 1) * 5 * wm;
      }

      // sprout secondary motion
      const accel = (this.vx - this.pvx) / Math.max(dt, 0.001);
      t.s1 += clamp(-this.vx * 0.05, -25, 25) + clamp(-accel * 0.004, -18, 18) + Math.sin(time * 1.7) * 2.5;
      t.s2 += t.s1 * 0.35 * 0 + Math.sin(time * 2.3 + 1) * 4 + clamp(this.vy * 0.008, -12, 12);

      // falling / flying: panic face
      if (!this.grounded && this.mode === 'free' && this.vy > 450 && this.tag === 'airborne') {
        t.armL = Math.max(t.armL, 120); t.armR = Math.max(t.armR, 120);
        t.eye = Math.max(t.eye, 1.25); t.mOpen = Math.max(t.mOpen, 0.45); t.browOp = 1;
      }
      if (!this.grounded && this.mode === 'free' && this.tag === 'airborne') t.rot += clamp(this.vx * 0.02, -35, 35);

      // mood leaks into the face
      if (!sleeping) {
        if (m.happy > 0.72 && t.mCurve < 0.5 && !t.happy) { t.mCurve += 0.25; t.blush += (m.happy - 0.6) * 0.5; }
        if (m.sleepy > 0.5 && t.lidL < 0.6) { const d = (m.sleepy - 0.5) * 0.9; t.lidL = Math.max(t.lidL, d); t.lidR = Math.max(t.lidR, d); t.earL += (m.sleepy - 0.5) * 20; t.earR += (m.sleepy - 0.5) * 20; }
      }

      // hovering still: ears up, lean in, smile
      if (this.hoverT > 0.5 && !this.petting && !sleeping && this.mode === 'free') {
        const lean = clamp((this.cur.x - this.x) / (60 * S), -1, 1);
        t.earL = Math.min(t.earL, 6); t.earR = Math.min(t.earR, 6);
        t.rot += lean * 4; t.mCurve = Math.max(t.mCurve, 0.8); t.blush += 0.25; t.dy -= 1.5;
        t.s1 += Math.sin(time * 6) * 6;
      }

      // blink
      this.blinkT -= dt;
      if (this.blinkT <= 0) { this.blinkOn = 0.13; this.blinkT = chance(0.2) ? 0.22 : rand(2.2, 6.5); }
      if (this.blinkOn > 0 && !sleeping) { this.blinkOn -= dt; t.lidL = Math.max(t.lidL, 1); t.lidR = Math.max(t.lidR, 1); }

      // ear flicks
      this.earT -= dt;
      if (this.earT <= 0 && !sleeping) { this.earT = rand(3, 9); r.kick(chance(0.5) ? 'earL' : 'earR', rand(180, 380)); }

      // gaze
      this.gazeT -= dt;
      if (this.gazeT <= 0) {
        const att = clamp(0.5 + m.lonely * 0.3 + (this.time - this.cur.moveT < 2 ? 0.25 : 0) + this.pst.bond * 0.1, 0, 0.95);
        if (chance(att) && this.cur.seen) { this.gaze = { mode: 'cursor' }; this.gazeT = rand(2.5, 6); }
        else { this.gaze = { mode: 'point', x: rand(0, this.W), y: rand(this.H * 0.2, this.H * 0.9) }; this.gazeT = rand(0.8, 2.4); }
      }
      let lx, ly;
      if (this.look) { lx = this.look.x; ly = this.look.y; }
      else {
        const c = r.center(this.x, this.y);
        const tgt = this.gaze.mode === 'cursor' ? this.cur : this.gaze;
        lx = clamp((tgt.x - c.x) / 200, -1, 1); ly = clamp((tgt.y - (c.y - 10 * S)) / 150, -1, 1);
        if (walking && this.gaze.mode !== 'cursor') lx = lerp(lx, Math.sign(this.vx) * 0.8, 0.6);
      }
      t.lookX = lx; t.lookY = ly;

      // write targets
      for (const k in t) { if (r.s[k]) r.s[k].t = t[k]; }
      for (const k in this.direct) r.snap(k, this.direct[k]);
    }

    /* ================================================= behaviours ====== */
    *walkTo(tx, speed, hum) {
      speed = speed || 70;
      let humT = rand(0.5, 1.2);
      while (Math.abs(tx - this.x) > 4 && this.mode === 'free') {
        const rem = tx - this.x;
        this.vx = Math.sign(rem) * Math.min(speed, Math.max(28, Math.abs(rem) * 4));
        if (hum) { humT -= this.dt; if (humT < 0) { humT = rand(0.8, 1.6); this.voice.hum(); const h = this.head(); if (chance(0.5)) this.fx.note(h.x, h.y - 6); } }
        yield 0;
      }
      this.vx = 0;
    }
    *waitGround() { while (!this.grounded && this.mode === 'free') yield 0; }

    *b_idle(dur) { this.reset(); yield dur; }

    *b_sit() {
      this.reset();
      const nearL = this.x < this.minX + 45, nearR = this.x > this.maxX - 45;
      this.pose(POSE.sit);
      if (nearL) this.pose({ rot: -7, armL: 55, earL: 6 });
      if (nearR) this.pose({ rot: 7, armR: 55, earR: 6 });
      yield rand(4, 10);
    }

    *b_wander() {
      this.reset();
      let tx = rand(this.minX, this.maxX), tries = 0;
      while (Math.abs(tx - this.x) < 160 && tries++ < 8) tx = rand(this.minX, this.maxX);
      const sp = rand(55, 95) * (0.7 + this.mood.energy * 0.6);
      yield* this.walkTo(tx, sp, this.mood.happy > 0.65 && chance(0.4));
      if (chance(0.5)) { this.pose(POSE.sit); yield rand(1, 2.5); }
    }

    *b_lookAround() {
      this.reset();
      const n = randi(2, 4);
      for (let i = 0; i < n; i++) {
        this.gaze = { mode: 'point', x: rand(0, this.W), y: rand(this.H * 0.1, this.H * 0.9) };
        this.gazeT = 99;
        this.pose({ rot: rand(-6, 6), earL: rand(4, 20), earR: rand(4, 20), eye: rand(1, 1.15) });
        yield rand(0.7, 1.6);
      }
      this.gazeT = 0;
    }

    *b_stretch() {
      this.reset(); this.pose(POSE.sit); yield 0.3;
      this.pose({ sy: 1.2, sx: 0.9, armL: 172, armR: 172, armLen: 1.25, lidL: 1, lidR: 1, mOpen: 0.55, mCurve: 0, earL: 34, earR: 34, dy: -2 });
      this.voice.mrrp();
      yield 1.4;
      for (let i = 0; i < 5; i++) { this.reset(); this.pose({ rot: i % 2 ? 7 : -7, sx: 1.02, armL: 34, armR: 34, earL: 28, earR: 28 }); yield 0.09; }
      this.reset(); yield 0.3;
    }

    *b_yawn() {
      this.reset();
      this.pose({ lidL: 1, lidR: 1, mOpen: 1.05, mCurve: 0, sy: 1.1, sx: 0.95, armL: 90, armR: 90, earL: 45, earR: 45, dy: -1 });
      this.voice.yawn();
      yield 0.95;
      this.pose({ lidL: 0.8, lidR: 0.8, mOpen: 0, mCurve: 0.2, sy: 0.97, sx: 1.02, armL: 12, armR: 12 });
      yield 0.5;
      this.mood.sleepy = Math.min(1, this.mood.sleepy + 0.03);
    }

    *b_hopPlay() {
      this.reset();
      const n = randi(2, 4), dir = chance(0.5) ? 1 : -1;
      for (let i = 0; i < n; i++) {
        this.pose({ sy: 0.78, sx: 1.18, dy: 3 }); yield 0.13;
        this.pose({ sy: 1.12, sx: 0.92, armL: 120, armR: 120, happy: 1, mOpen: 0.35, mCurve: 1, earL: 6, earR: 6, blush: 0.7 });
        this.hop(dir * rand(40, 90), rand(34, 62));
        this.voice.chirp();
        yield* this.waitGround();
        this.reset(); yield 0.08;
      }
      this.voice.giggle(); const h = this.head(); this.fx.heart(h.x, h.y - 6);
      yield 0.6;
    }

    *b_pirouette() {
      this.reset();
      this.pose({ sy: 0.85, sx: 1.1 }); yield 0.18;
      this.pose({ armL: 120, armR: 120, happy: 1, mCurve: 1, blush: 0.7, earL: 50, earR: 50 });
      if (this.grounded) this.hop(0, 26);
      this.voice.whee();
      const dur = rand(1.6, 2.4); let t = 0, phase = 0;
      while (t < dur) {
        t += this.dt; phase += lerp(6, 16, t / dur) * this.dt;
        this.direct.sx = Math.cos(phase);                 // twirl: face flips to a blank back and returns
        yield 0;
      }
      this.direct = {}; this.pose({ sx: 1 });
      yield* this.waitGround();
      yield* this.b_dizzy();
    }

    *b_dizzy() {
      this.reset();
      this.fx.dizzy(true); this.voice.dizzy();
      const d = rand(2.2, 3.2); let t = 0;
      while (t < d) {
        t += this.dt; const k = 1 - t / d;
        this.pose({ rot: Math.sin(t * 5.5) * 12 * k, lidL: 0.25, lidR: 0.25, mOpen: 0.2, mCurve: 0, armL: 50, armR: 50, earL: 38, earR: 38, happy: 0 });
        this.look = { x: Math.cos(t * 9), y: Math.sin(t * 9) };
        if (this.grounded) this.vx = Math.sin(t * 5.5) * 38 * k;
        yield 0;
      }
      this.vx = 0; this.look = null; this.fx.dizzy(false);
      this.reset(); this.pose({ rot: 0, lidL: 1, lidR: 1 });
      for (let i = 0; i < 4; i++) { this.pose({ rot: i % 2 ? 6 : -6 }); yield 0.1; }
      this.reset(); this.voice.giggle(); yield 0.4;
    }

    *b_hiccup() {
      this.reset();
      const n = randi(3, 5);
      for (let i = 0; i < n; i++) {
        this.pose({ sy: 1.12, sx: 0.94, eye: 1.25, mOpen: 0.4, mCurve: 0 });
        this.voice.hic();
        if (this.grounded) this.hop(0, 14);
        const h = this.head(); this.fx.mark('hic', h.x + 22 * this.S, h.y, '#8FA3D6', 15);
        yield 0.22; this.reset();
        yield rand(0.5, 1.1);
      }
      this.pose({ blush: 0.9, mCurve: 0.3, lidL: 0.3, lidR: 0.3 }); yield 0.8;
    }

    *b_sneeze() {
      this.reset();
      this.pose({ sy: 1.1, sx: 0.95, rot: -4, lidL: 0.7, lidR: 0.7, mOpen: 0.6, mCurve: 0, earL: 30, earR: 30, s1: -10 });
      this.voice.sneeze();
      yield 0.4;
      this.pose({ sy: 1.16, rot: -6, lidL: 1, lidR: 1, mOpen: 0.9, browOp: 1, browA: -8 });
      yield 0.08;
      this.pose({ sy: 0.78, sx: 1.2, rot: 5, lidL: 1, lidR: 1, mOpen: 1, s1: 25, s2: 20, earL: 60, earR: 60, armL: 70, armR: 70, browOp: 0 });
      const m = this.mouth(); this.fx.droplets(m.x, m.y, chance(0.5) ? 1 : -1); this.fx.puff(m.x, m.y + 10, 3);
      if (this.grounded) this.hop(rand(-14, 14), 9);
      yield 0.3;
      this.reset(); this.pose({ lidL: 0.5, lidR: 0.5, blush: 0.6 });
      yield 0.6;
    }

    *b_dance() {
      this.reset();
      const beat = 60 / rand(100, 124), n = randi(8, 14);
      for (let i = 0; i < n; i++) {
        const l = i % 2 === 0;
        this.pose({ sy: 0.9, sx: 1.08, dy: 2, rot: l ? -8 : 8, armL: l ? 150 : 30, armR: l ? 30 : 150, happy: 1, mCurve: 1, blush: 0.8, earL: l ? 5 : 40, earR: l ? 40 : 5, footL: l ? 6 : 0, footR: l ? 0 : 6, s1: l ? -20 : 20 });
        this.voice.note(i);
        if (i % 2 === 0) { const h = this.head(); this.fx.note(h.x + (l ? -22 : 22) * this.S, h.y); }
        yield beat * 0.5;
        this.pose({ sy: 1.08, sx: 0.96, dy: -3 });
        yield beat * 0.5;
      }
      this.reset(); this.pose({ sy: 0.85, sx: 1.08, happy: 1, mCurve: 1, blush: 0.8 });
      this.voice.happy();
      for (let i = 0; i < 4; i++) { const h = this.head(); this.fx.spark(h.x, h.y); }
      yield 0.7;
    }

    *b_stare() {
      this.reset();
      const side = chance(0.5) ? -1 : 1;
      const px = clamp(this.x + side * rand(180, 420), 40, this.W - 40), py = rand(this.H * 0.25, this.H * 0.7);
      this.gaze = { mode: 'point', x: px, y: py }; this.gazeT = 99;
      this.pose({ eye: 1.2, earL: 4, earR: 4, rot: side * 3, s1: side * 8 });
      yield rand(0.9, 1.4);
      const dur = rand(1.6, 2.6); let t = 0;
      while (t < dur) {
        t += this.dt;
        this.gaze.x = lerp(px, px - side * 300, t / dur); this.gaze.y = py + Math.sin(t * 3) * 30;
        yield 0;
      }
      this.voice.huh();
      const h = this.head(); this.fx.mark('!', h.x, h.y - 8);
      this.pose({ eye: 1.4, mOpen: 0.8, sy: 1.12, armL: 90, armR: 90, browOp: 1, browA: 14 });
      if (this.grounded) this.hop(0, 20);
      yield 0.4; yield* this.waitGround();
      this.reset(); this.pose({ happy: 1, mCurve: 1, blush: 0.7 }); this.voice.giggle();
      yield 0.8; this.gazeT = 0;
    }

    *b_blep() {
      this.reset();
      this.pose({ tongue: 1, happy: 1, blush: 0.8, mCurve: 0.8, rot: 4, earL: 30, earR: 6 });
      this.voice.chirp();
      yield 0.5;
      for (let i = 0; i < 4; i++) { this.pose({ earL: i % 2 ? 34 : 8, earR: i % 2 ? 8 : 34 }); yield 0.16; }
      yield 0.6;
    }

    *b_bubble() {
      this.reset();
      this.pose({ mOpen: 0.45, mW: 0.6, mCurve: 0, eye: 1.1, sy: 1.04, earL: 20 });
      yield 0.5;
      let popped = false;
      const m = this.mouth();
      const tgt = this.fx.bubble(m.x, m.y, () => { popped = true; this.voice.pop(); });
      this.pose({ mOpen: 0.05, eye: 1.25, mCurve: 0.9, blush: 0.5, sy: 1 });
      this.gaze = { mode: 'point', x: tgt.x, y: tgt.y }; this.gazeT = 99;
      let tw = 0;
      yield () => popped || (tw += this.dt) > 5;
      this.pose({ eye: 1.4, mOpen: 0.6, sy: 1.1, armL: 90, armR: 90 });
      if (this.grounded) this.hop(0, 16);
      yield 0.4;
      if (chance(0.6)) this.voice.giggle();
      this.gazeT = 0;
    }

    *b_bloom() {
      this.reset();
      this.pose({ bud: 1, mCurve: 0.8, eye: 1.1, blush: 0.5 });
      yield 0.5;
      this.pose({ bloom: 1, bud: 1, happy: 1, mCurve: 1, blush: 0.8 });
      this.voice.hum();
      for (let i = 0; i < 3; i++) { const h = this.head(); this.fx.spark(h.x, h.y - 24 * this.S); yield 0.2; }
      yield 1.2;
      const h = this.head(); this.fx.petal(h.x, h.y - 30 * this.S); yield 0.5; this.fx.petal(h.x, h.y - 30 * this.S);
      yield 1.2;
      this.pose({ bloom: 0, bud: 0.25 }); yield 0.8;
    }

    *b_peek() {
      this.reset();
      const side = this.x < this.W / 2 ? -1 : 1;
      this.allowOut = true;
      yield* this.walkTo(side < 0 ? 6 : this.W - 6, 70);
      const dur = rand(5, 9); let t = 0, hidden = false;
      this.pose({ rot: -side * 9, eye: 1.1, earL: 8, earR: 8 });
      this.pose(side < 0 ? { armL: 55 } : { armR: 55 });
      while (t < dur) {
        t += this.dt;
        const near = this.cur.dist < this.S * 260 && this.cur.speed > 200;
        if (near && !hidden) { hidden = true; this.vx = -side * 120; this.pose({ eye: 1.3 }); }
        if (hidden) { if (Math.abs(this.x - (side < 0 ? -50 : this.W + 50)) < 6) this.vx = 0; }
        if (hidden && !near && this.cur.dist > this.S * 380) { hidden = false; this.vx = 0; yield* this.walkTo(side < 0 ? 6 : this.W - 6, 80); this.pose({ eye: 1.1 }); }
        yield 0;
      }
      this.vx = 0;
      yield* this.walkTo(clamp(this.x, this.minX, this.maxX) + (side < 0 ? 90 : -90), 80);
      this.allowOut = false;
    }

    *b_seek() {
      this.reset();
      this.gaze = { mode: 'cursor' }; this.gazeT = 99;
      const c = this.cur, stop = this.S * (100 + (1 - this.pst.bond) * 90);
      let t = 0;
      while (t < 9) {
        const dx = c.x - this.x, want = Math.abs(dx) - stop;
        if (want < 8) break;
        this.vx = Math.sign(dx) * Math.min(115, want * 3 + 30);
        t += this.dt; yield 0;
      }
      this.vx = 0;
      this.voice.mrrp();
      for (let i = 0; i < 6; i++) { this.pose({ armL: i % 2 ? 150 : 100, happy: 0, mCurve: 0.8, blush: 0.5 }); yield 0.18; }
      this.reset(); this.pose(POSE.sit); this.pose({ mCurve: 0.7, blush: 0.4 });
      this.mood.lonely *= 0.5;
      yield rand(3, 7);
      this.gazeT = 0;
    }

    *b_curious() {
      this.reset();
      this.gaze = { mode: 'cursor' }; this.gazeT = 99;
      const side = Math.sign(this.cur.x - this.x) || 1;
      this.pose({ eye: 1.2, earL: 3, earR: 3, rot: side * 6, s1: side * 12, mCurve: 0.1, browOp: 1, browA: 10, browY: -2 });
      this.voice.hmm();
      const h = this.head(); this.fx.mark('?', h.x + side * 16, h.y - 8, '#9C97C9');
      yield 1.4;
      this.pose({ rot: -side * 6, s1: -side * 12 });
      yield 0.9;
      this.gazeT = 0;
    }

    *b_back() {
      this.reset();
      this.pose({ eye: 1.2, mOpen: 0.4, happy: 0, mCurve: 0.9, earL: 4, earR: 4, armL: 120, armR: 120 });
      this.voice.hello(); const h = this.head(); this.fx.mark('!', h.x, h.y - 8, '#E5A06B');
      yield 0.25;
      if (this.grounded) this.hop(0, 30);
      this.pose({ happy: 1, blush: 0.8, sy: 1.1, sx: 0.94 });
      yield* this.waitGround();
      this.voice.happy();
      for (let i = 0; i < 3; i++) { const hh = this.head(); this.fx.heart(hh.x, hh.y - 6); yield 0.25; }
      yield 0.4;
    }

    *b_startle(kind) {
      this.reset();
      const h = this.head();
      this.pose({ eye: 1.35, mOpen: 0.7, mCurve: 0, armL: 70, armR: 70, earL: 2, earR: 2, s1: -8, browOp: 1, browA: 16, browY: -3 });
      if (kind === 'flinch') { this.voice.huh(); this.fx.mark('!', h.x, h.y - 8); if (this.grounded) this.hop(rand(-20, 20), 12); }
      else if (kind === 'woken') { this.voice.poke(); this.fx.mark('!', h.x, h.y - 8); this.mood.sleepy = Math.max(0, this.mood.sleepy - 0.2); if (this.grounded) this.hop(0, 26); }
      else { this.voice.poke(); this.fx.mark('!', h.x, h.y - 8); if (this.grounded) this.hop(rand(-50, 50), 22); }
      yield 0.12;
      yield* this.waitGround();
      this.pose({ eye: 1.15, mOpen: 0, mCurve: 0.1, sy: 0.96 });
      yield 0.7;
      if (kind === 'woken') { this.pose({ lidL: 0.55, lidR: 0.55, mCurve: -0.2, browOp: 1, browA: -10 }); this.voice.hmph(); yield 0.9; }
      else if (chance(0.5)) { this.pose({ happy: 1, mCurve: 0.9, blush: 0.6 }); this.voice.chirp(); yield 0.7; }
    }

    *b_giggle() {
      this.reset();
      this.voice.giggle();
      for (let i = 0; i < 8; i++) {
        const o = i % 2;
        this.pose({ rot: o ? 9 : -9, sy: o ? 0.94 : 1.04, sx: o ? 1.05 : 0.97, happy: 1, mCurve: 1, mOpen: 0.35, blush: 1, armL: 60 + o * 20, armR: 80 - o * 20, earL: 30, earR: 30 });
        yield 0.09;
      }
      const h = this.head(); this.fx.heart(h.x, h.y - 6);
      yield 0.3;
    }

    *b_huff() {
      this.reset();
      this.pose({ sx: 1.12, sy: 1.1, lidL: 0.45, lidR: 0.45, mCurve: -0.8, browOp: 1, browA: -18, browY: 1, earL: 42, earR: 42, armL: 62, armR: 62, blush: 0 });
      this.voice.hmph();
      const h = this.head(); this.fx.mark('!', h.x, h.y - 8, '#E07C8A');
      yield 1.2;
      this.pose({ sx: 1, sy: 1, browOp: 0 });
      yield 0.6;
    }

    *b_sulk() {
      this.reset();
      this.voice.hmph();
      this.pose({ sx: -1, sy: 0.96, s1: -18, s2: -14, earL: 44, earR: 44, armL: 8, armR: 8, bud: 0.1 });
      this.sulking = true;
      const until = this.time + rand(8, 14);
      let sighT = rand(2, 4);
      while (this.time < until) {
        sighT -= this.dt;
        if (sighT < 0) { sighT = rand(3, 5); this.voice.sigh(); const h = this.head(); this.fx.mark('…', h.x, h.y - 8, '#9C97C9', 20); }
        yield 0;
      }
      this.pose({ sx: 1, s1: 0, s2: 0, bud: 0.25, earL: 14, earR: 14 });
      this.voice.chirp();
      yield 0.6;
    }

    *b_petted() {
      this.reset();
      this.voice.startPurr();
      const drowsy = this.petWasSleeping;
      let heartT = 0.35;
      while (this.petting) {
        const c = this.cur, tm = this.time;
        const lean = clamp((c.x - this.x) / (40 * this.S), -1, 1);
        const sleepyEyes = drowsy && this.petTime < 1.6;
        this.pose({
          happy: sleepyEyes ? 0 : 1, lidL: sleepyEyes ? 0.6 : 0, lidR: sleepyEyes ? 0.6 : 0,
          blush: 0.95, mCurve: 1, mOpen: 0,
          rot: lean * 7, sy: 0.965 + Math.sin(tm * 9) * 0.015, sx: 1.03 - Math.sin(tm * 9) * 0.01,
          dy: clamp(c.vy * 0.008, -3, 3),
          armL: 34 + Math.sin(tm * 5) * 10, armR: 34 - Math.sin(tm * 5) * 10,
          earL: 40 + Math.sin(tm * 7) * 6, earR: 40 - Math.sin(tm * 7) * 6,
          s1: Math.sin(tm * 6) * 14, bud: 0.9,
        });
        heartT -= this.dt;
        if (heartT < 0) { heartT = rand(0.9, 1.3); const h = this.head(); this.fx.heart(h.x + rand(-8, 8), h.y - 4); }
        yield 0;
      }
      this.voice.stopPurr();
      this.mood.sleepy = Math.max(0, this.mood.sleepy - 0.1 * Math.min(this.petTime, 4));
      if (this.petTime > 2.5) {
        this.reset(); this.pose({ happy: 1, blush: 0.95, mCurve: 1, sy: 1.1, sx: 0.95, armL: 100, armR: 100 });
        this.voice.happy();
        for (let i = 0; i < 3; i++) { const h = this.head(); this.fx.spark(h.x, h.y - 10); }
        if (this.grounded) this.hop(0, 18);
        yield* this.waitGround();
        yield 0.5;
      } else {
        this.reset(); this.pose({ happy: 1, blush: 0.8, mCurve: 1 }); yield 0.7;
      }
    }

    *b_sleep() {
      this.reset();
      const homeL = 110, homeR = this.W - 110;
      const nearest = this.x < this.W / 2 ? homeL : homeR;
      if (Math.abs(nearest - this.x) < 500 && Math.abs(nearest - this.x) > 12) yield* this.walkTo(nearest, 55);
      yield* this.b_yawn();
      this.reset(); this.pose(POSE.sit); yield 0.7;
      for (let i = 0; i < 4; i++) { this.pose({ lidL: 0.5 + i * 0.12, lidR: 0.5 + i * 0.12, earL: 20 + i * 9, earR: 20 + i * 9, s1: i * 7, s2: i * 5 }); yield 0.5; }
      this.voice.sigh();
      const minT = this.time + rand(40, 70);
      let zT = 0.4, snT = rand(2, 4), twT = rand(6, 14);
      while (this.mood.sleepy > 0.25 || this.time < minT) {
        this.reset(); this.pose(POSE.sleep);
        zT -= this.dt;
        if (zT < 0) { zT = 2.3; const h = this.head(); this.fx.zzz(h.x + 22 * this.S, h.y); }
        snT -= this.dt;
        if (snT < 0) { snT = rand(3, 5.5); this.voice.snore(); this.pose({ sy: 0.84 }); }
        twT -= this.dt;
        if (twT < 0) { twT = rand(6, 14); this.rig.kick(chance(0.5) ? 'earL' : 'earR', 420); this.rig.kick('footL', 120); if (chance(0.5)) this.voice.murmur(); }
        yield 0;
      }
      this.then(this.b_wake, 'wake');
    }

    *b_wake() {
      this.reset();
      this.pose({ lidL: 0.8, lidR: 0.8, ...POSE.sit });
      this.voice.sigh(); yield 0.8;
      yield* this.b_yawn();
      yield* this.b_stretch();
      this.mood.sleepy = Math.min(this.mood.sleepy, 0.1);
      if (this.cur.seen && chance(0.5)) { this.pose({ happy: 1, mCurve: 1, blush: 0.6 }); this.voice.chirp(); yield 0.7; }
    }

    *b_airborne(kind) {
      this.reset();
      this.pose({ armL: 150, armR: 150, eye: 1.3, mOpen: 0.5, mCurve: 0, browOp: 1, browA: 14, earL: 50, earR: 50, s1: -10 });
      if (kind === 'thrown') this.voice.whee();
      let t = 0;
      while (!this.grounded) { t += this.dt; yield 0; }
      const big = this.lastImpact > 1300;
      if (kind === 'thrown' && big) { yield* this.b_dizzy(); return; }
      this.reset();
      this.voice.oof();
      this.pose({ lidL: 1, lidR: 1, mCurve: 0, mOpen: 0.15, sy: 0.92, armL: 40, armR: 40 });
      yield 0.35;
      for (let i = 0; i < 4; i++) { this.pose({ rot: i % 2 ? 5 : -5, lidL: 0.3, lidR: 0.3 }); yield 0.09; }
      this.reset();
      if (kind === 'thrown' || chance(0.4)) { this.pose({ happy: 1, mCurve: 1, blush: 0.8 }); this.voice.giggle(); yield 0.6; }
      void t;
    }

    *b_hang() {
      this.reset();
      const dur = rand(4.5, 9), t0 = this.time;
      this.voice.eep();
      while (this.mode === 'hanging' && this.time - t0 < dur) {
        const w = this.time - t0, scared = w < 1.3;
        this.pose({
          armL: 176, armR: 176, armLen: HANG_ARM, sy: 1.08, sx: 0.95,
          rot: Math.sin(w * 2.2) * 6,
          footL: 6 + Math.sin(w * 5) * 5, footR: 6 + Math.sin(w * 5 + 1.7) * 5,
          eye: scared ? 1.25 : 1, mOpen: scared ? 0.5 : 0, mCurve: scared ? 0 : 0.15,
          browOp: scared ? 1 : 0, browA: 14, earL: 26, earR: 26, s1: -26, s2: -20, bud: 0.1,
        });
        if (w > 2.5 && chance(this.dt * 0.4)) { this.voice.hum(); }
        yield 0;
      }
      if (this.mode === 'hanging') this.letGo();
    }

    *b_goodbye() {
      this.reset();
      this.voice.stopPurr();
      this.pose({ happy: 1, mCurve: 1, blush: 0.8, armL: 150, armR: 20 });
      this.voice.bye();
      for (let i = 0; i < 6; i++) { this.pose({ armL: i % 2 ? 170 : 130 }); yield 0.2; }
      const h = this.head(); this.fx.heart(h.x, h.y - 6);
      yield 0.35;
      if (this.onGoodbyeDone) this.onGoodbyeDone();
    }

    /* it moves in: pops up from the bottom edge of the screen on the very first launch */
    *b_arrive() {
      this.reset();
      this.x = clamp(this.W * rand(0.35, 0.65), this.minX, this.maxX);
      this.y = this.floor + 135 * this.S; this.grounded = false;
      this.vy = -Math.sqrt(2 * G * (135 * this.S + 58)); this.vx = 0;
      this.pose({ eye: 1.25, mOpen: 0.5, mCurve: 0, armL: 130, armR: 130, earL: 4, earR: 4, sy: 1.15, sx: 0.9 });
      this.voice.hello();
      for (let i = 0; i < 7; i++) this.fx.spark(this.x + rand(-40, 40), this.floor - rand(0, 30));
      yield* this.waitGround();
      this.reset(); yield 0.5;
      yield* this.b_lookAround();
      this.reset(); this.voice.mrrp();
      for (let i = 0; i < 6; i++) { this.pose({ armL: i % 2 ? 150 : 100, happy: 1, mCurve: 1, blush: 0.7 }); yield 0.18; }
      const h = this.head(); this.fx.heart(h.x, h.y - 6);
      yield 0.6;
    }

    /* returning launches: a yawn, a stretch, a happy hello */
    *b_arriveAgain() {
      this.reset();
      this.pose({ lidL: 1, lidR: 1, ...POSE.sit });
      yield 0.6;
      yield* this.b_yawn();
      yield* this.b_stretch();
      if (this.pst.bond > 0.3) {
        this.pose({ happy: 1, blush: 0.8, mCurve: 1 }); this.voice.happy();
        const h = this.head(); this.fx.heart(h.x, h.y - 6);
        yield 1;
      }
    }

    startIntro() { this.start(this.first ? this.b_arrive : this.b_arriveAgain, 'arrive'); }
  }

  OD.Brain = Brain;
})();
