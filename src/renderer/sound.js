/*
 * The Oddling's voice. Everything is synthesized with WebAudio — no sound files.
 * Soft sine/triangle blips with a little vibrato and a lowpass so it never
 * sounds shrill. Each emotion is a few notes; pitch is jittered a bit every time
 * so repeated sounds never feel like a sample.
 */
(() => {
  const OD = (window.OD = window.OD || {});
  const { rand, pick } = OD.util;

  class Voice {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.muted = false;
      this.volume = 0.5;
      this.base = 1.0;          // the Oddling's natural pitch
      this._noise = null;
      this._purr = null;
      this._lastSoft = 0;
    }

    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        try { this.ctx = new AC(); } catch (_) { return false; }
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        const comp = this.ctx.createDynamicsCompressor();
        this.master.connect(comp);
        comp.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
      if (this.muted) this.stopPurr(true);
    }

    /* one pitched blip. f = pitch keyframes spread evenly across the duration */
    tone(o) {
      if (this.muted || !this.ensure()) return;
      const c = this.ctx;
      const t0 = c.currentTime + (o.delay || 0);
      const dur = o.t || 0.2;
      const a = Math.min(o.a || 0.012, dur * 0.5);
      const r = Math.min(o.r || 0.07, dur - a);
      const jit = 1 + (Math.random() - 0.5) * 0.06;
      const fs = o.f.map((x) => x * this.base * jit);
      const osc = c.createOscillator();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(fs[0], t0);
      for (let i = 1; i < fs.length; i++) osc.frequency.exponentialRampToValueAtTime(fs[i], t0 + (dur * i) / (fs.length - 1));
      if (o.vib) {
        const lfo = c.createOscillator();
        const lg = c.createGain();
        lfo.frequency.value = o.vibHz || 6;
        lg.gain.value = o.vib;
        lfo.connect(lg); lg.connect(osc.frequency);
        lfo.start(t0); lfo.stop(t0 + dur + 0.05);
      }
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = o.lp || 3200; lp.Q.value = 0.4;
      const g = c.createGain();
      const peak = o.gain || 0.25;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + a);
      g.gain.setValueAtTime(peak, t0 + Math.max(a, dur - r));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(lp); lp.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
    }

    /* filtered noise: breaths, sneezes, pops */
    noise(o) {
      if (this.muted || !this.ensure()) return;
      const c = this.ctx;
      if (!this._noise) {
        const len = c.sampleRate;
        const buf = c.createBuffer(1, len, c.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this._noise = buf;
      }
      const t0 = c.currentTime + (o.delay || 0);
      const dur = o.t || 0.2;
      const src = c.createBufferSource();
      src.buffer = this._noise; src.loop = true;
      const f = c.createBiquadFilter();
      f.type = o.type || 'bandpass';
      f.Q.value = o.q || 0.9;
      const sw = o.sweep || [o.f || 1200, o.f || 1200];
      f.frequency.setValueAtTime(sw[0], t0);
      f.frequency.exponentialRampToValueAtTime(sw[1], t0 + dur);
      const g = c.createGain();
      const peak = o.gain || 0.1;
      const a = Math.min(o.a || 0.02, dur * 0.5);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
    }

    /* ---------- the emotions ---------- */
    poke()    { this.tone({ f: [520, 920, 640], t: 0.17, type: 'triangle', gain: 0.30, lp: 3600 }); }
    eep()     { this.tone({ f: [650, 1080], t: 0.10, type: 'triangle', gain: 0.26 }); this.tone({ f: [720, 1180], t: 0.12, type: 'triangle', gain: 0.26, delay: 0.11 }); }
    oof()     { this.tone({ f: [300, 190], t: 0.13, type: 'triangle', gain: 0.25, lp: 1400 }); }
    huh()     { this.noise({ sweep: [500, 1700], t: 0.16, gain: 0.12, q: 0.8 }); this.tone({ f: [480, 820], t: 0.14, type: 'sine', gain: 0.14, delay: 0.04 }); }
    hmm()     { this.tone({ f: [380, 540], t: 0.2, type: 'sine', gain: 0.22, vib: 6, vibHz: 7 }); this.tone({ f: [540, 500], t: 0.12, type: 'sine', gain: 0.18, delay: 0.2 }); }
    mrrp()    { this.tone({ f: [330, 470, 420], t: 0.2, type: 'triangle', gain: 0.2, vib: 10, vibHz: 22, lp: 1800 }); }
    chirp()   { const b = rand(760, 980); this.tone({ f: [b, b * 1.25], t: 0.085, type: 'sine', gain: 0.15 }); }
    hello()   { this.tone({ f: [600, 940], t: 0.09, gain: 0.24 }); this.tone({ f: [900, 1250], t: 0.11, gain: 0.24, delay: 0.1 }); }
    happy()   { [523, 659, 784].forEach((n, i) => this.tone({ f: [n, n * 1.01], t: 0.1, gain: 0.2, vib: 8, vibHz: 9, delay: i * 0.085 })); this.tone({ f: [988, 1040], t: 0.22, gain: 0.2, vib: 10, vibHz: 8, delay: 0.27 }); }
    giggle()  { for (let i = 0; i < 5; i++) { const hi = i % 2; this.tone({ f: [700 + hi * 130, 790 + hi * 150], t: 0.06, type: 'triangle', gain: 0.2, delay: i * 0.075 }); } }
    yawn()    { this.tone({ f: [620, 540, 300], t: 0.85, type: 'triangle', gain: 0.17, lp: 1700, vib: 6, vibHz: 5, a: 0.2, r: 0.35 }); this.noise({ f: 900, t: 0.85, gain: 0.05, q: 0.6, a: 0.25 }); }
    sigh()    { this.noise({ type: 'lowpass', f: 700, sweep: [900, 300], t: 0.6, gain: 0.07, a: 0.2 }); this.tone({ f: [420, 300], t: 0.5, gain: 0.08, a: 0.12 }); }
    snore()   { this.tone({ f: [115, 85], t: 0.7, type: 'sawtooth', gain: 0.045, lp: 360, vib: 4, vibHz: 3, a: 0.25, r: 0.3 }); this.noise({ type: 'lowpass', f: 420, t: 0.7, gain: 0.05, a: 0.25 }); }
    murmur()  { this.tone({ f: [300, 380, 320], t: 0.28, gain: 0.08, vib: 6, vibHz: 6, lp: 1200 }); }
    sneeze()  { this.tone({ f: [300, 540], t: 0.38, type: 'triangle', gain: 0.17, lp: 2000 }); this.noise({ sweep: [2600, 900], t: 0.13, gain: 0.3, q: 0.7, delay: 0.4 }); this.tone({ f: [760, 380], t: 0.11, type: 'triangle', gain: 0.22, delay: 0.4 }); }
    hic()     { this.tone({ f: [360, 560], t: 0.07, type: 'triangle', gain: 0.24 }); }
    thud(p)   { p = p || 0.6; this.tone({ f: [170, 70], t: 0.13, gain: 0.34 * p + 0.06, lp: 800 }); }
    pop()     { this.noise({ type: 'highpass', f: 2200, sweep: [3000, 5000], t: 0.045, gain: 0.22, a: 0.004 }); this.tone({ f: [1500, 520], t: 0.06, gain: 0.14, a: 0.004 }); }
    whee()    { this.tone({ f: [500, 1100, 700], t: 0.45, gain: 0.2, vib: 14, vibHz: 9 }); }
    dizzy()   { this.tone({ f: [400, 300, 410, 300, 400], t: 1.0, gain: 0.15, vib: 25, vibHz: 5 }); }
    hmph()    { this.tone({ f: [330, 250], t: 0.24, type: 'triangle', gain: 0.2, lp: 900 }); this.noise({ type: 'lowpass', f: 600, t: 0.15, gain: 0.07 }); }
    bye()     { [784, 659, 523].forEach((n, i) => this.tone({ f: [n, n * 0.99], t: 0.13, gain: 0.2, vib: 6, delay: i * 0.12 })); }
    hum()     { const n = pick([392, 440, 523, 587, 659, 784]); this.tone({ f: [n, n * 1.01], t: 0.16, gain: 0.12, vib: 8, vibHz: 7 }); }
    note(i)   { const sc = [523, 587, 659, 784, 880, 1047]; const n = sc[i % sc.length]; this.tone({ f: [n, n], t: 0.14, gain: 0.11, vib: 6, vibHz: 7 }); }

    /* continuous purr while being petted */
    startPurr() {
      if (this.muted || !this.ensure() || this._purr) return;
      const c = this.ctx;
      const now = c.currentTime;
      const carrier = c.createOscillator(); carrier.type = 'triangle'; carrier.frequency.value = 88;
      const am = c.createGain(); am.gain.value = 0.5;
      const lfo = c.createOscillator(); lfo.frequency.value = 23;
      const lfoGain = c.createGain(); lfoGain.gain.value = 0.5;
      lfo.connect(lfoGain); lfoGain.connect(am.gain);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
      const out = c.createGain(); out.gain.setValueAtTime(0.0001, now); out.gain.exponentialRampToValueAtTime(0.16, now + 0.35);
      carrier.connect(am); am.connect(lp); lp.connect(out); out.connect(this.master);
      // a soft "coo" on top
      const coo = c.createOscillator(); coo.type = 'sine'; coo.frequency.value = 330 * this.base;
      const vib = c.createOscillator(); vib.frequency.value = 5.5;
      const vg = c.createGain(); vg.gain.value = 9;
      vib.connect(vg); vg.connect(coo.frequency);
      const cg = c.createGain(); cg.gain.setValueAtTime(0.0001, now); cg.gain.exponentialRampToValueAtTime(0.035, now + 0.6);
      coo.connect(cg); cg.connect(this.master);
      [carrier, lfo, coo, vib].forEach((n) => n.start(now));
      this._purr = { nodes: [carrier, lfo, coo, vib], gains: [out, cg] };
    }

    stopPurr(now) {
      const p = this._purr;
      if (!p) return;
      this._purr = null;
      const c = this.ctx;
      const t = c.currentTime;
      p.gains.forEach((g) => { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, now ? 0.01 : 0.12); });
      setTimeout(() => p.nodes.forEach((n) => { try { n.stop(); } catch (_) { /* already stopped */ } }), now ? 60 : 700);
    }
  }

  OD.Voice = Voice;
})();
