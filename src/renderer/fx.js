/*
 * Tiny floating bits that make little moments readable: hearts when petted,
 * zzz when asleep, a "!" when startled, bubbles, dust, dizzy stars...
 * Everything is a short-lived DOM element driven by the Web Animations API.
 */
(() => {
  const OD = (window.OD = window.OD || {});
  const { rand, pick } = OD.util;

  const HEART = '<svg width="{s}" height="{s}" viewBox="0 0 24 24"><path fill="{c}" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
  const SPARK = '<svg width="{s}" height="{s}" viewBox="0 0 24 24"><path fill="{c}" d="M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5z"/></svg>';
  const DROP = '<svg width="{s}" height="{s}" viewBox="0 0 24 24"><path fill="{c}" d="M12 2C12 2 5 10.5 5 15.2 5 19 8.1 22 12 22s7-3 7-6.8C19 10.5 12 2 12 2z"/></svg>';

  const fill = (tpl, s, c) => tpl.replace(/\{s\}/g, s).replace('{c}', c);

  class FX {
    constructor(layer) {
      this.layer = layer;
      this.orbiters = [];
      this.live = 0;
    }

    _el(html, x, y) {
      const e = document.createElement('div');
      e.className = 'p';
      e.style.left = x + 'px';
      e.style.top = y + 'px';
      e.innerHTML = html;
      this.layer.appendChild(e);
      return e;
    }

    _go(e, frames, opts, after) {
      if (this.live > 70) { e.remove(); return null; }   // never let effects pile up
      this.live++;
      const a = e.animate(frames, Object.assign({ fill: 'forwards' }, opts));
      a.onfinish = () => { this.live--; e.remove(); if (after) after(); };
      return a;
    }

    heart(x, y) {
      const e = this._el(fill(HEART, Math.round(rand(13, 19)), pick(['#F2879A', '#F5A3B0', '#EE7C93'])), x + rand(-10, 10), y);
      const dx = rand(-16, 16);
      this._go(e, [
        { transform: 'translate(-50%,-50%) translate(0,0) scale(.3)', opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${dx * 0.4}px,-18px) scale(1)`, opacity: 1, offset: 0.25 },
        { transform: `translate(-50%,-50%) translate(${dx}px,-58px) scale(.9)`, opacity: 0 },
      ], { duration: rand(1300, 1700), easing: 'ease-out' });
    }

    zzz(x, y) {
      const e = this._el('z', x, y);
      e.style.color = '#8F8BB8';
      e.style.fontSize = '13px';
      this._go(e, [
        { transform: 'translate(-50%,-50%) translate(0,0) scale(.6) rotate(-8deg)', opacity: 0 },
        { transform: 'translate(-50%,-50%) translate(8px,-14px) scale(1) rotate(6deg)', opacity: 0.95, offset: 0.3 },
        { transform: 'translate(-50%,-50%) translate(22px,-46px) scale(1.5) rotate(-6deg)', opacity: 0 },
      ], { duration: 2800, easing: 'ease-in-out' });
    }

    note(x, y) {
      const e = this._el(pick(['♪', '♫']), x + rand(-8, 8), y);
      e.style.color = pick(['#D99AAE', '#9C97C9', '#86BFA0']);
      e.style.fontSize = '18px';
      const dx = rand(-26, 26);
      this._go(e, [
        { transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${dx * 0.3}px,-14px) scale(1)`, opacity: 1, offset: 0.2 },
        { transform: `translate(-50%,-50%) translate(${dx}px,-60px) rotate(${rand(-20, 20)}deg)`, opacity: 0 },
      ], { duration: 1500, easing: 'ease-out' });
    }

    spark(x, y, size) {
      const e = this._el(fill(SPARK, Math.round(size || rand(9, 15)), pick(['#FFE6A8', '#FFF3CF', '#FFD98A'])), x, y);
      const dx = rand(-24, 24), dy = rand(-26, 4);
      this._go(e, [
        { transform: 'translate(-50%,-50%) scale(0) rotate(0deg)', opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${dx * 0.5}px,${dy * 0.5}px) scale(1.1) rotate(45deg)`, opacity: 1, offset: 0.4 },
        { transform: `translate(-50%,-50%) translate(${dx}px,${dy}px) scale(0) rotate(90deg)`, opacity: 0 },
      ], { duration: rand(700, 1100), easing: 'ease-out' });
    }

    mark(text, x, y, color, size) {
      const e = this._el(text, x, y);
      e.style.color = color || '#D98C98';
      e.style.fontSize = (size || 22) + 'px';
      e.style.fontWeight = '800';
      this._go(e, [
        { transform: 'translate(-50%,-50%) scale(0) rotate(-12deg)', opacity: 0 },
        { transform: 'translate(-50%,-50%) translate(0,-6px) scale(1.35) rotate(6deg)', opacity: 1, offset: 0.22 },
        { transform: 'translate(-50%,-50%) translate(0,-8px) scale(1) rotate(0deg)', opacity: 1, offset: 0.4 },
        { transform: 'translate(-50%,-50%) translate(0,-20px) scale(1)', opacity: 0 },
      ], { duration: 1100, easing: 'ease-out' });
    }

    sweat(x, y) {
      const e = this._el(fill(DROP, 11, '#A9D5F2'), x, y);
      this._go(e, [
        { transform: 'translate(-50%,-50%) scale(.2)', opacity: 0 },
        { transform: 'translate(-50%,-50%) translate(2px,2px) scale(1)', opacity: 1, offset: 0.25 },
        { transform: 'translate(-50%,-50%) translate(6px,22px) scale(.9)', opacity: 0 },
      ], { duration: 900, easing: 'ease-in' });
    }

    puff(x, y, n) {
      for (let i = 0; i < (n || 5); i++) {
        const r = rand(4, 8);
        const e = this._el(`<div style="width:${r * 2}px;height:${r * 2}px;border-radius:50%;background:rgba(238,222,214,.9)"></div>`, x + rand(-14, 14), y - rand(0, 4));
        const dir = i % 2 ? 1 : -1;
        this._go(e, [
          { transform: 'translate(-50%,-50%) scale(.3)', opacity: 0.9 },
          { transform: `translate(-50%,-50%) translate(${dir * rand(12, 34)}px,${-rand(4, 16)}px) scale(1.2)`, opacity: 0 },
        ], { duration: rand(450, 700), easing: 'ease-out' });
      }
    }

    droplets(x, y, dir) {
      for (let i = 0; i < 6; i++) {
        const e = this._el(`<div style="width:4px;height:4px;border-radius:50%;background:#BFE0F5"></div>`, x, y);
        this._go(e, [
          { transform: 'translate(-50%,-50%)', opacity: 1 },
          { transform: `translate(-50%,-50%) translate(${dir * rand(18, 46)}px,${rand(-12, 18)}px)`, opacity: 0 },
        ], { duration: rand(260, 420), easing: 'ease-out' });
      }
    }

    petal(x, y) {
      const e = this._el(`<div style="width:7px;height:10px;border-radius:50%;background:#FFF3F0;box-shadow:0 0 0 1px rgba(240,170,180,.5)"></div>`, x, y);
      const dx = rand(-30, 30);
      this._go(e, [
        { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 },
        { transform: `translate(-50%,-50%) translate(${dx * 0.5}px,26px) rotate(160deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(-50%,-50%) translate(${dx}px,70px) rotate(320deg)`, opacity: 0 },
      ], { duration: 2000, easing: 'ease-in-out' });
    }

    /* a bubble you can watch rise; calls onPop when it bursts */
    bubble(x, y, onPop) {
      const e = this._el('<div style="width:26px;height:26px;border-radius:50%;background:radial-gradient(circle at 32% 30%,rgba(255,255,255,.95) 0 9%,rgba(255,255,255,.28) 12%,rgba(190,215,245,.28) 70%);box-shadow:inset 0 0 0 1.5px rgba(170,200,235,.85)"></div>', x, y);
      const dx = rand(-30, 30);
      this._go(e, [
        { transform: 'translate(-50%,-50%) scale(.15)', opacity: 0.9 },
        { transform: 'translate(-50%,-50%) translate(0,-10px) scale(.8)', opacity: 1, offset: 0.12 },
        { transform: `translate(-50%,-50%) translate(${dx * 0.6}px,-58px) scale(1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(-50%,-50%) translate(${dx}px,-95px) scale(1.08)`, opacity: 1, offset: 0.95 },
        { transform: `translate(-50%,-50%) translate(${dx}px,-97px) scale(1.5)`, opacity: 0 },
      ], { duration: 3200, easing: 'ease-in-out' }, onPop);
      return { x: x + dx, y: y - 95 };
    }

    /* three little stars circling a spot (dizzy). Call dizzy(null) to stop. */
    dizzy(on) {
      if (!on) { this.orbiters.forEach((o) => o.el.remove()); this.orbiters = []; return; }
      if (this.orbiters.length) return;
      for (let i = 0; i < 3; i++) {
        const el = this._el(fill(SPARK, 12, '#FFD76A'), -100, -100);
        this.orbiters.push({ el, ph: (i * Math.PI * 2) / 3 });
      }
    }

    update(dt, head) {
      if (!this.orbiters.length || !head) return;
      for (const o of this.orbiters) {
        o.ph += dt * 6;
        const x = head.x + Math.cos(o.ph) * 30;
        const y = head.y + Math.sin(o.ph) * 8;
        o.el.style.transform = `translate(-50%,-50%) translate(${(x - parseFloat(o.el.style.left)).toFixed(1)}px,${(y - parseFloat(o.el.style.top)).toFixed(1)}px) rotate(${(o.ph * 40).toFixed(0)}deg)`;
        o.el.style.opacity = Math.sin(o.ph) > -0.2 ? 1 : 0.55;
      }
    }
  }

  OD.FX = FX;
})();
