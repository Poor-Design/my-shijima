"""Headless check of the renderer using a viewport the exact size of the real (tight) creature window.
The 'screen' is 1280x720; the page slides its world under the window like the real app does, so anything the real
window would cut off shows up here.   Usage: python3 test/render_check.py   (screenshots -> $OUT, default /tmp/oddling-test)"""
import os, sys, io, pathlib
from PIL import Image
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent / "src" / "renderer"
out = pathlib.Path(os.environ.get("OUT", "/tmp/oddling-test")); out.mkdir(parents=True, exist_ok=True)
SW, SH, S = 1280, 720, 0.72
hw, up, down = 62 * S + 55, 75 * S + 70, 62 * S + 45          # must match computeLayout() in src/main.js
WW, WH, AY = round(hw * 2), round(up + down), round(up)

MOCK = """
window.__last = null; window.__menu = 0;
window.oddling = {
  init: async () => ({ state: null, first: false, sound: false, bounds: {x: 0, y: 0, w: %d, h: %d}, scale: %s, win: {w: %d, h: %d, ay: %d} }),
  frame: (f) => { window.__last = f; }, save: () => {}, menu: () => { window.__menu++; },
  quitReady: () => { window.__quit = true; }, on: (c, cb) => { (window.__cb = window.__cb || {})[c] = cb; },
};
""" % (SW, SH, S, WW, WH, AY)

errors, fails = [], []
def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond: fails.append(msg)

def bbox(png):
    im = Image.open(io.BytesIO(png)).convert("RGBA")
    a = im.split()[3].point(lambda v: 255 if v > 110 else 0)
    return a.getbbox(), sum(1 for v in a.tobytes() if v)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files", "--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width": WW, "height": WH}, device_scale_factor=1)
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errors.append("console." + m.type + ": " + m.text) if m.type in ("error", "warning") else None)
    pg.add_init_script(MOCK)
    pg.goto("file://" + str(root / "index.html"))
    pg.wait_for_function("window.__oddling && window.__oddling.brain")
    print("window = %dx%d px (creature scale %.2f)" % (WW, WH, S))

    print("0. real-time loop: half-rate idle keeps correct time")
    r = pg.evaluate("""async () => {
      const { brain } = window.__oddling; let n = 0; const orig = brain.update.bind(brain);
      brain.update = (dt) => { n++; return orig(dt); };
      brain.mode='free'; brain.grounded=true; brain.y=brain.floor; brain.vx=0; brain.start(brain.b_idle,'idle',999);
      const t0 = brain.time, w0 = performance.now(); let f = 0;
      await new Promise(res => { const c = () => { f++; (performance.now()-w0 < 3000) ? requestAnimationFrame(c) : res(); }; requestAnimationFrame(c); });
      return { sim: brain.time - t0, real: (performance.now()-w0)/1000, updates: n, frames: f };
    }""")
    print("      simulated %.2fs over %.2fs real, %d updates for %d frames" % (r["sim"], r["real"], r["updates"], r["frames"]))
    check(abs(r["sim"] - r["real"]) < 0.5, "time stays in sync while idling at half rate")
    check(r["updates"] < 0.75 * r["frames"], "idle skips frames (%d updates / %d frames)" % (r["updates"], r["frames"]))

    pg.evaluate("() => { window.requestAnimationFrame = () => 0; }")   # we drive time by hand from here
    pg.wait_for_timeout(150)

    def tick(n, dt=1/60): pg.evaluate("([n,dt]) => { for (let i=0;i<n;i++) window.__oddling.tick(dt); }", [n, dt])
    def shot(name=None, decor=False):
        if not decor: pg.evaluate("() => { fx.style.display = 'none'; shadow.style.display = 'none'; }")
        png = pg.screenshot(omit_background=True)
        if not decor: pg.evaluate("() => { fx.style.display = ''; shadow.style.display = ''; }")
        if name: (out / (name + ".png")).write_bytes(png)
        return png
    def cam(): return pg.evaluate("() => window.__oddling.cam")
    def ev(type, x, y, button=0):
        pg.evaluate("([t,x,y,b]) => dispatchEvent(new PointerEvent(t, {screenX:x, screenY:y, clientX:x-window.__oddling.cam.x, clientY:y-window.__oddling.cam.y, button:b, bubbles:true}))", [type, x, y, button])
    def body(): return pg.evaluate("() => { const h = window.__oddling.brain.hitbox(); return [h.x, h.y]; }")
    def brain(expr): return pg.evaluate("() => { const brain = window.__oddling.brain; return " + expr + "; }")
    def clipped(bb):
        """True if the body touches a window edge that is NOT also a screen edge (i.e. the window cut it off)."""
        c = cam(); l, t, r_, b_ = bb
        return ((l <= 0 and c["x"] > 0) or (r_ >= WW and c["x"] < SW - WW) or (t <= 0 and c["y"] > 0))
    def reset(x=640):
        pg.evaluate("(x) => { const {brain}=window.__oddling; brain.mode='free'; brain.grounded=true; brain.x=x; brain.y=brain.floor; brain.vx=0; brain.vy=0; brain.pending=null; brain.petting=false; brain.start(brain.b_idle,'idle',999); }", x)

    print("1. every behaviour runs without errors")
    res = pg.evaluate("""() => {
      const { brain, tick } = window.__oddling; const out = {};
      const names = Object.getOwnPropertyNames(Object.getPrototypeOf(brain)).filter(n => n.startsWith('b_') && n !== 'b_hang');
      brain.onCursor(640, 360);
      for (const n of names) {
        brain.mode = 'free'; brain.grounded = true; brain.y = brain.floor; brain.petting = false;
        brain.start(brain[n], n.slice(2));
        let f = 0; while (brain.tag === n.slice(2) && brain.gen && f < 1500) { tick(1/60); f++; }
        out[n] = f;
      }
      return out;
    }""")
    check(len(res) >= 30, "ran %d behaviours" % len(res))

    print("2. creature visible and never cut off by its window")
    reset(); tick(40); png = shot("idle"); bb, n = bbox(png); c = cam()
    check(bb is not None and n > 3000, "creature visible (%s px)" % n)
    check(bb and not clipped(bb), "not cut off at rest, bbox=%s in %dx%d" % (bb, WW, WH))
    check(0 <= c["x"] <= SW - WW and 0 <= c["y"] <= SH - WH, "window on-screen at (%d,%d)" % (c["x"], c["y"]))
    # extreme poses inside the window: arms out, stretched, hands up
    worst = 0
    for pose in ["{armL:176,armR:176,armLen:1.6,sy:1.2,earL:60,earR:60}", "{armL:80,armR:80,sx:1.25,sy:.8}", "{sy:1.25,sx:.9,armL:172,armR:172,armLen:1.3,s1:30}"]:
        pg.evaluate("() => { const {brain}=window.__oddling; brain.start(brain.b_idle,'idle',999); brain.pose(%s); }" % pose); tick(30)
        bb, n = bbox(shot())
        if bb: worst = max(worst, 1 if clipped(bb) else 0)
    check(worst == 0, "extreme poses (arms out, big stretch) still fit in the window")

    print("3. walking across the screen")
    reset(300); pg.evaluate("() => { const {brain}=window.__oddling; brain.start(function*(){ yield* this.walkTo(1100, 90); }, 'wander'); }")
    ok, xs = True, set()
    for i in range(10):
        tick(55); bb, n = bbox(shot()); xs.add(cam()["x"])
        if not bb or clipped(bb): ok = False
    check(ok and len(xs) > 5, "never cut off while the window moved over %d positions" % len(xs))

    print("4. hover, pet, poke, menu")
    reset(); tick(30); bx, by = body()
    for i in range(70): ev("pointermove", bx + (i % 14) * 4 - 28, by - 8); tick(2)
    check(brain("brain.petting"), "stroking over it starts petting (tag=%s)" % brain("brain.tag"))
    shot("petted", decor=True); tick(150); reset(); tick(20)
    bx, by = body(); ev("pointermove", bx, by); ev("pointerdown", bx, by); ev("pointerup", bx, by); tick(8)
    check(brain("brain.tag") in ("startle", "giggle"), "click pokes it (tag=%s)" % brain("brain.tag"))
    ev("pointerdown", bx, by, 2); check(pg.evaluate("() => window.__menu") == 1, "right-click opens the tray menu")

    print("5. carry, throw, land")
    tick(240); reset(500); tick(20); bx, by = body(); ev("pointermove", bx, by); ev("pointerdown", bx, by)
    for i in range(1, 26): ev("pointermove", bx + i * 16, by - i * 11); tick(1)
    check(brain("brain.mode") == "carried", "dragging picks it up")
    tick(3); bb, n = bbox(shot("carried")); check(bb is not None and not clipped(bb), "window follows it while carried (cam=%s)" % cam())
    for i in range(26, 34): ev("pointermove", bx + i * 16, by - 11 * i + (i - 25) * 3); tick(1)
    ev("pointerup", bx + 33 * 16, by - 300)
    vis = []
    for i in range(30):
        tick(4)
        if brain("brain.mode") != "free" or brain("brain.grounded"): break
        bb, n = bbox(shot()); vis.append(bool(bb and not clipped(bb)))
    check(len(vis) > 3 and all(vis), "never cut off through the throw (%d airborne samples)" % len(vis))
    tick(400); check(brain("brain.grounded"), "lands again"); shot("landed")

    print("6. hang from the top edge")
    reset(700); tick(20); bx, by = body(); ev("pointermove", bx, by); ev("pointerdown", bx, by)
    for i in range(1, 30): ev("pointermove", bx, max(20, by - i * 25)); tick(1)
    ev("pointerup", bx, 20); tick(30)
    check(brain("brain.mode") == "hanging", "dropped at the top edge, it hangs")
    bb, n = bbox(shot("hang")); check(bb is not None and cam()["y"] == 0, "window pinned to the top edge, creature visible")

    print("7. goodbye")
    pg.evaluate("() => window.__cb.goodbye()"); tick(600); pg.wait_for_timeout(700)
    check(pg.evaluate("() => !!window.__quit"), "goodbye asks the app to quit")
    b.close()

print("JS errors:", errors if errors else "none")
print("FAILED: %d" % len(fails) if fails else "ALL CHECKS PASSED")
sys.exit(1 if (errors or fails) else 0)
