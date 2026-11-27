"""Render the creature rig in a few static poses so the design can be eyeballed.
Usage: python3 test/look.py <out_dir>
"""
import sys, pathlib
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent / "src" / "renderer"
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/look")
out.mkdir(parents=True, exist_ok=True)

POSES = {
    "neutral": {},
    "happy": {"happy": 1, "blush": .9, "mCurve": 1, "earL": 6, "earR": 6, "armL": 40, "armR": 40},
    "surprised": {"eye": 1.35, "mOpen": .7, "mCurve": 0, "armL": 70, "armR": 70, "earL": 2, "earR": 2, "browOp": 1, "browA": 16, "browY": -3},
    "sleep": {"sx": 1.16, "sy": .8, "lidL": 1, "lidR": 1, "earL": 52, "earR": 52, "armL": 4, "armR": 4, "s1": 30, "s2": 25, "bud": .05, "blush": .45, "mW": .7, "mCurve": .1},
    "yawn": {"lidL": 1, "lidR": 1, "mOpen": 1, "mCurve": 0, "armL": 150, "armR": 150, "sy": 1.12, "sx": .94, "earL": 40, "earR": 40},
    "blep": {"tongue": 1, "happy": .6, "blush": .8, "mCurve": .8},
    "hang": {"py": 113, "armL": 176, "armR": 176, "armLen": 1.6, "sy": 1.08, "sx": .95, "eye": 1.25, "mOpen": .5, "mCurve": 0, "browOp": 1, "browA": 14, "footL": 6, "footR": 2},
    "grumpy": {"lidL": .4, "lidR": .4, "mCurve": -1, "browOp": 1, "browA": -18, "browY": 1, "sx": 1.08, "sy": .95, "earL": 40, "earR": 40, "armL": 60, "armR": 60},
    "bloom": {"bloom": 1, "bud": 1, "happy": 1, "blush": .8, "mCurve": 1},
    "back": {"sx": -1},
}

html = """<!doctype html><html><body style='margin:0;background:#dfe6f0'>
<div id=row style='display:flex;gap:6px;padding:10px;flex-wrap:wrap;width:1180px'></div>
<script src='file://%s/util.js'></script><script src='file://%s/rig.js'></script>
<script>
const POSES = %s;
const row = document.getElementById('row');
window.rigs = {};
for (const name in POSES) {
  const cell = document.createElement('div');
  cell.style.cssText='position:relative;width:220px;height:230px;background:#e8edf5;border-radius:8px';
  cell.innerHTML = `<div style='position:absolute;left:8px;top:6px;font:12px sans-serif;color:#667'>${name}</div>`;
  const shadow = document.createElement('div'); shadow.style.cssText='position:absolute;left:0;top:0;border-radius:50%%;background:radial-gradient(closest-side,rgba(60,40,60,.3),rgba(60,40,60,0))';
  const host = document.createElement('div'); host.style.cssText='position:absolute;left:0;top:0';
  cell.appendChild(shadow); cell.appendChild(host); row.appendChild(cell);
  const rig = new OD.Rig(host, shadow, {scale: 1});
  const P = POSES[name];
  for (const k in P) rig.snap(k, P[k]);
  rig.render(110, 205, {fy: 207, a: .9, k: 1});
}
</script></body></html>""" % (root, root, __import__("json").dumps(POSES))

page_file = out / "look.html"
page_file.write_text(html)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width": 1200, "height": 520}, device_scale_factor=1.5)
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto("file://" + str(page_file))
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(out / "poses.png"))
    b.close()
print("errors:", errs)
print("saved", out / "poses.png")
