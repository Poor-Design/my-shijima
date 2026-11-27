/*
 * The Oddling's body: a soft little vector blob built from plain SVG shapes,
 * animated entirely through springs (squash & stretch, ears, sprout, eyes...).
 * Nothing here decides *what* the creature does — brain.js sets targets,
 * the springs make every movement feel soft and alive.
 */
(() => {
  const OD = (window.OD = window.OD || {});
  const { clamp } = OD.util;
  const NS = 'http://www.w3.org/2000/svg';
  const GROUND = 185;   // y (in the 200x200 design box) where the feet touch the floor
  const CY = 125;       // vertical centre of the body

  const PAL = {
    bodyHi: '#FFEEE5', bodyMid: '#F7D3C8', bodyLo: '#E9ADA7',
    ear: '#EBB0A9', earIn: '#F8D5CF',
    arm: '#EDB8B0', foot: '#E4A39F',
    tummy: '#FFF4EC', cheek: '#F28E9A',
    eye: '#3B2A3E', mouth: '#6E3B4C', tongue: '#F08C9B',
    stem: '#7FB08F', leaf: '#A6D0B2', bud: '#FFD184', glow: '#FFE4AE', petal: '#FFF3F0',
  };

  class Spring {
    constructor(x, k, d) { this.x = x; this.t = x; this.v = 0; this.k = k; this.d = d; }
    step(dt) {
      const a = this.k * (this.t - this.x) - this.d * this.v;
      this.v += a * dt;
      this.x += this.v * dt;
    }
  }

  //          start  stiffness damping
  const SPRINGS = {
    sx: [1, 300, 17], sy: [1, 300, 17], rot: [0, 130, 12], dy: [0, 260, 22],
    lidL: [0, 520, 42], lidR: [0, 520, 42], happy: [0, 300, 26], eye: [1, 320, 24],
    lookX: [0, 420, 34], lookY: [0, 420, 34],
    mOpen: [0, 320, 26], mCurve: [0.35, 260, 24], mW: [1, 260, 24], tongue: [0, 300, 24],
    armL: [12, 260, 17], armR: [12, 260, 17], armLen: [1, 200, 20],
    earL: [14, 220, 12], earR: [14, 220, 12],
    s1: [0, 90, 5], s2: [0, 70, 4], bud: [0.25, 80, 12], bloom: [0, 120, 14],
    blush: [0.25, 60, 12], spread: [0, 200, 20], footL: [0, 400, 28], footR: [0, 400, 28],
    browA: [0, 300, 26], browY: [0, 300, 26], browOp: [0, 200, 22],
    py: [0, 1000, 60],
  };

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  class Rig {
    constructor(host, shadowEl, opts) {
      opts = opts || {};
      this.S = opts.scale || 0.72;
      this.host = host;
      this.shadowEl = shadowEl;
      this.s = {};
      for (const k in SPRINGS) this.s[k] = new Spring(SPRINGS[k][0], SPRINGS[k][1], SPRINGS[k][2]);
      this.e = {};
      this.build();
      const px = Math.round(200 * this.S);
      host.style.width = px + 'px';
      host.style.height = px + 'px';
      shadowEl.style.width = Math.round(104 * this.S) + 'px';
      shadowEl.style.height = Math.round(20 * this.S) + 'px';
    }

    get GROUND() { return GROUND; }

    build() {
      const S = this.S;
      const px = Math.round(200 * S);
      const svg = el('svg', { viewBox: '0 0 200 200', width: px, height: px, style: 'overflow:visible; display:block' });
      const defs = el('defs', null, svg);
      const grad = el('radialGradient', { id: 'od-body', cx: '0.38', cy: '0.28', r: '0.95' }, defs);
      el('stop', { offset: '0', 'stop-color': PAL.bodyHi }, grad);
      el('stop', { offset: '0.5', 'stop-color': PAL.bodyMid }, grad);
      el('stop', { offset: '1', 'stop-color': PAL.bodyLo }, grad);
      const e = this.e;

      e.root = el('g', null, svg);
      e.bodyG = el('g', null, e.root);

      // ears (behind the body)
      for (const side of ['L', 'R']) {
        const g = el('g', null, e.bodyG);
        el('ellipse', { cx: 0, cy: -14, rx: 12, ry: 19, fill: PAL.ear }, g);
        el('ellipse', { cx: 0, cy: -13, rx: 6, ry: 11, fill: PAL.earIn }, g);
        e['ear' + side] = g;
      }

      // the sprout (behind the body so its base is tucked in)
      e.sprout = el('g', { transform: 'translate(100 74)' }, e.bodyG);
      e.stem = el('path', { fill: 'none', stroke: PAL.stem, 'stroke-width': 3.4, 'stroke-linecap': 'round' }, e.sprout);
      e.leaves = el('g', null, e.sprout);
      el('ellipse', { cx: -6.5, cy: -1.5, rx: 7.5, ry: 3.4, fill: PAL.leaf, transform: 'rotate(-28 -6.5 -1.5)' }, e.leaves);
      el('ellipse', { cx: 6.5, cy: -1.5, rx: 7.5, ry: 3.4, fill: PAL.leaf, transform: 'rotate(28 6.5 -1.5)' }, e.leaves);
      e.tip = el('g', null, e.sprout);
      e.halo = el('circle', { r: 11, fill: PAL.glow, opacity: 0.2 }, e.tip);
      e.petals = el('g', null, e.tip);
      for (let i = 0; i < 5; i++) {
        el('ellipse', { cx: 0, cy: -6.5, rx: 3.8, ry: 5.8, fill: PAL.petal, transform: `rotate(${i * 72})` }, e.petals);
      }
      e.bud = el('circle', { r: 5, fill: PAL.bud }, e.tip);
      el('circle', { cx: -1.6, cy: -1.8, r: 1.5, fill: '#FFF', opacity: 0.7 }, e.tip);

      // feet (peeking out from under the body)
      e.footL = el('ellipse', { cx: 78, cy: 179.5, rx: 13, ry: 6, fill: PAL.foot }, e.bodyG);
      e.footR = el('ellipse', { cx: 122, cy: 179.5, rx: 13, ry: 6, fill: PAL.foot }, e.bodyG);

      // body
      el('path', {
        d: 'M100 68 C134 68 158 92 160 128 C162 160 138 181 100 181 C62 181 38 160 40 128 C42 92 66 68 100 68 Z',
        fill: 'url(#od-body)',
      }, e.bodyG);

      // arms (little stubby flippers, drawn over the body edge)
      for (const side of ['L', 'R']) {
        const g = el('g', null, e.bodyG);
        el('ellipse', { cx: 0, cy: 17, rx: 6.6, ry: 17, fill: PAL.arm }, g);
        e['arm' + side] = g;
      }

      // everything that only exists on the front (hidden when it turns its back)
      e.front = el('g', null, e.bodyG);
      el('ellipse', { cx: 100, cy: 152, rx: 34, ry: 22, fill: PAL.tummy, opacity: 0.85 }, e.front);
      el('ellipse', { cx: 74, cy: 92, rx: 15, ry: 8, fill: '#FFF', opacity: 0.26, transform: 'rotate(-30 74 92)' }, e.front);
      e.face = el('g', null, e.front);
      e.cheekL = el('ellipse', { cx: 62, cy: 138, rx: 9, ry: 5.5, fill: PAL.cheek, opacity: 0.25 }, e.face);
      e.cheekR = el('ellipse', { cx: 138, cy: 138, rx: 9, ry: 5.5, fill: PAL.cheek, opacity: 0.25 }, e.face);

      // eyes
      for (const [side, x] of [['L', 76], ['R', 124]]) {
        const outer = el('g', { transform: `translate(${x} 122)` }, e.face);
        const look = el('g', null, outer);
        const ball = el('g', null, look);
        el('ellipse', { cx: 0, cy: 0, rx: 5.8, ry: 7.4, fill: PAL.eye }, ball);
        const hl = el('g', null, look);
        el('circle', { cx: -1.9, cy: -2.7, r: 2.1, fill: '#FFF' }, hl);
        el('circle', { cx: 2.2, cy: 2.3, r: 1, fill: '#FFF', opacity: 0.8 }, hl);
        const happyArc = el('path', { d: 'M -7 2.5 Q 0 -6.5 7 2.5', fill: 'none', stroke: PAL.eye, 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0 }, look);
        const closedArc = el('path', { d: 'M -6.5 0 Q 0 5 6.5 0', fill: 'none', stroke: PAL.eye, 'stroke-width': 2.8, 'stroke-linecap': 'round', opacity: 0 }, look);
        e['eye' + side] = { outer, look, ball, hl, happyArc, closedArc };
        const brow = el('path', { d: 'M -6 0 L 6 0', fill: 'none', stroke: PAL.eye, 'stroke-width': 2.4, 'stroke-linecap': 'round', opacity: 0 }, e.face);
        e['brow' + side] = brow;
      }

      // mouth
      e.mouth = el('g', { transform: 'translate(100 138)' }, e.face);
      e.tongueOut = el('ellipse', { cx: 2.6, cy: 2, rx: 3.2, ry: 0.01, fill: PAL.tongue, opacity: 0 }, e.mouth);
      e.mOpen = el('ellipse', { cx: 0, cy: 0, rx: 4, ry: 0.01, fill: PAL.mouth, opacity: 0 }, e.mouth);
      e.mTongue = el('ellipse', { cx: 0, cy: 0, rx: 2.4, ry: 0.01, fill: PAL.tongue, opacity: 0 }, e.mouth);
      e.mLine = el('path', { d: 'M -6 0 L 6 0', fill: 'none', stroke: PAL.mouth, 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, e.mouth);

      this.svg = svg;
      this.host.appendChild(svg);
    }

    /* ---- helpers for the brain ---- */
    snap(name, v) { const s = this.s[name]; s.x = v; s.t = v; s.v = 0; }
    kick(name, v) { this.s[name].v += v; }
    step(dt) {
      const n = Math.max(1, Math.ceil(dt / 0.008));
      const h = dt / n;
      for (let i = 0; i < n; i++) for (const k in this.s) this.s[k].step(h);
    }

    /* screen position of the body's centre, given the feet anchor (x, y) */
    center(x, y) {
      const s = this.s, S = this.S;
      const r = (s.rot.x * Math.PI) / 180;
      const dy = (s.py.x + CY - GROUND) * s.sy.x * S;
      return { x: x - Math.sin(r) * dy, y: y - s.py.x * S + Math.cos(r) * dy };
    }

    /* clickable ellipse around the body */
    hitbox(x, y) {
      const c = this.center(x, y);
      const S = this.S, s = this.s;
      return { x: c.x, y: c.y, rx: 62 * S * Math.max(0.6, Math.abs(s.sx.x)) + 8, ry: 60 * S * Math.max(0.7, s.sy.x) + 8 };
    }

    /* paint the current spring values */
    render(x, y, sh) {
      const s = this.s, e = this.e, S = this.S;
      const v = (n) => s[n].x;

      // placement of the whole creature in the world
      this.host.style.transform = `translate3d(${(x - 100 * S).toFixed(2)}px, ${(y - GROUND * S).toFixed(2)}px, 0)`;
      if (sh) {
        const k = sh.k;
        this.shadowEl.style.opacity = sh.a.toFixed(3);
        // size is fixed (104*S x 20*S); scale around its own centre so it stays under the feet
        this.shadowEl.style.transformOrigin = '50% 50%';
        this.shadowEl.style.transform =
          `translate3d(${(x - 52 * S).toFixed(2)}px, ${(sh.fy - 10 * S - 1).toFixed(2)}px, 0) scale(${k.toFixed(3)})`;
      }

      const py = v('py');
      const pivY = GROUND - py;
      e.root.setAttribute('transform',
        `translate(100 ${pivY}) rotate(${v('rot').toFixed(2)}) scale(${v('sx').toFixed(3)} ${v('sy').toFixed(3)}) translate(-100 ${-pivY})`);
      e.bodyG.setAttribute('transform', `translate(0 ${v('dy').toFixed(2)})`);
      e.front.style.display = v('sx') < 0.02 ? 'none' : '';

      // ears (outward is positive)
      e.earL.setAttribute('transform', `translate(70 80) rotate(${(-v('earL')).toFixed(2)})`);
      e.earR.setAttribute('transform', `translate(130 80) rotate(${v('earR').toFixed(2)})`);

      // arms (outward is positive; ~175 = straight up)
      const al = v('armLen').toFixed(3);
      e.armL.setAttribute('transform', `translate(46 126) rotate(${v('armL').toFixed(2)}) scale(1 ${al})`);
      e.armR.setAttribute('transform', `translate(154 126) rotate(${(-v('armR')).toFixed(2)}) scale(1 ${al})`);

      // feet
      const sp = v('spread');
      e.footL.setAttribute('transform', `translate(${(-sp).toFixed(2)} ${(-v('footL')).toFixed(2)})`);
      e.footR.setAttribute('transform', `translate(${sp.toFixed(2)} ${(-v('footR')).toFixed(2)})`);

      // sprout: two soft segments
      const a1 = (v('s1') * Math.PI) / 180;
      const a2 = a1 + (v('s2') * Math.PI) / 180;
      const L1 = 15, L2 = 14;
      const mx = Math.sin(a1) * L1, my = -Math.cos(a1) * L1;
      const tx = mx + Math.sin(a2) * L2, ty = my - Math.cos(a2) * L2;
      e.stem.setAttribute('d', `M 0 0 Q ${mx.toFixed(2)} ${my.toFixed(2)} ${tx.toFixed(2)} ${ty.toFixed(2)}`);
      const lx = 0.5 * mx + 0.25 * tx, ly = 0.5 * my + 0.25 * ty;
      e.leaves.setAttribute('transform', `translate(${lx.toFixed(2)} ${ly.toFixed(2)}) rotate(${(((v('s1') + v('s2') * 0.5)) ).toFixed(2)})`);
      const bl = clamp(v('bloom'), 0, 1.2);
      e.tip.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) rotate(${(v('s1') + v('s2')).toFixed(2)})`);
      e.halo.setAttribute('opacity', clamp(v('bud') * 0.55, 0, 0.7).toFixed(3));
      e.halo.setAttribute('r', (9 + v('bud') * 6).toFixed(2));
      e.petals.setAttribute('transform', `scale(${bl.toFixed(3)})`);
      e.petals.setAttribute('opacity', clamp(bl * 2, 0, 1).toFixed(3));
      e.bud.setAttribute('r', (4.6 + bl * 0.6).toFixed(2));

      // eyes
      const eyeS = v('eye');
      const happy = clamp(v('happy'), 0, 1);
      const lookX = v('lookX'), lookY = v('lookY');
      e.face.setAttribute('transform', `translate(${(lookX * 2.6).toFixed(2)} ${(lookY * 1.7).toFixed(2)})`);
      for (const [side, lid] of [['L', v('lidL')], ['R', v('lidR')]]) {
        const E = e['eye' + side];
        const closedAmt = clamp((lid - 0.55) / 0.35, 0, 1);
        const open = Math.max(0.06, 1 - lid);
        // sharp crossfade so a half-happy eye never looks like a ghosted double exposure
        const ballFade = clamp(1 - (happy - 0.15) / 0.3, 0, 1);
        const arcFade = clamp((happy - 0.4) / 0.3, 0, 1);
        const ballOp = (1 - closedAmt) * ballFade;
        E.look.setAttribute('transform', `translate(${(lookX * 3.3).toFixed(2)} ${(lookY * 2.6).toFixed(2)})`);
        E.ball.setAttribute('transform', `scale(${eyeS.toFixed(3)} ${(eyeS * open).toFixed(3)})`);
        E.ball.setAttribute('opacity', ballOp.toFixed(3));
        E.hl.setAttribute('opacity', ballOp.toFixed(3));
        E.happyArc.setAttribute('opacity', arcFade.toFixed(3));
        E.closedArc.setAttribute('opacity', (closedAmt * (1 - arcFade)).toFixed(3));
      }
      const bo = clamp(v('browOp'), 0, 1);
      e.browL.setAttribute('transform', `translate(76 ${(107 + v('browY')).toFixed(2)}) rotate(${(-v('browA')).toFixed(2)})`);
      e.browR.setAttribute('transform', `translate(124 ${(107 + v('browY')).toFixed(2)}) rotate(${v('browA').toFixed(2)})`);
      e.browL.setAttribute('opacity', bo.toFixed(3));
      e.browR.setAttribute('opacity', bo.toFixed(3));

      // cheeks
      const bl2 = clamp(v('blush'), 0, 1);
      e.cheekL.setAttribute('opacity', bl2.toFixed(3));
      e.cheekR.setAttribute('opacity', bl2.toFixed(3));

      // mouth
      const w = 6.2 * v('mW');
      const m = v('mCurve');
      const ctrl = m * 7, mid = m * 2.4;
      e.mLine.setAttribute('d', `M ${(-w).toFixed(2)} 0 Q ${(-w / 2).toFixed(2)} ${ctrl.toFixed(2)} 0 ${mid.toFixed(2)} Q ${(w / 2).toFixed(2)} ${ctrl.toFixed(2)} ${w.toFixed(2)} 0`);
      const open = clamp(v('mOpen'), 0, 1.3);
      const ry = open * 9 + 0.01, rx = 4 * v('mW') + open * 1.6;
      e.mOpen.setAttribute('rx', rx.toFixed(2));
      e.mOpen.setAttribute('ry', ry.toFixed(2));
      e.mOpen.setAttribute('cy', (ry * 0.55).toFixed(2));
      e.mOpen.setAttribute('opacity', clamp(open * 6, 0, 1).toFixed(3));
      e.mLine.setAttribute('opacity', (1 - clamp(open * 5, 0, 1)).toFixed(3));
      e.mTongue.setAttribute('rx', (rx * 0.6).toFixed(2));
      e.mTongue.setAttribute('ry', (ry * 0.34).toFixed(2));
      e.mTongue.setAttribute('cy', (ry * 1.0).toFixed(2));
      e.mTongue.setAttribute('opacity', open > 0.35 ? '1' : '0');
      const tg = clamp(v('tongue'), 0, 1.2);
      e.tongueOut.setAttribute('ry', (tg * 4.6 + 0.01).toFixed(2));
      e.tongueOut.setAttribute('cy', (1.2 + tg * 2.6).toFixed(2));
      e.tongueOut.setAttribute('opacity', tg > 0.05 ? '1' : '0');
    }
  }

  OD.Rig = Rig;
  OD.GROUND = GROUND;
  OD.CY = CY;
})();
