# Little Oddling

A tiny, quirky creature that lives on your desktop. It wanders along the bottom of your screen, naps, stretches,
watches your cursor, giggles when poked, purrs when petted, and does the occasional silly thing.
It is a real desktop app: a small transparent, frameless window that follows the creature around. Clicks pass
straight through everywhere except directly on the creature, so it never gets in your way.

## Run it

You need [Node.js](https://nodejs.org) (18 or newer). Works on **Linux** and **macOS**.

```bash
cd little-oddling
npm install      # downloads Electron (once)
npm start
```

Quit from the little tray icon (or right-click the creature) → **Say goodbye**.

## Install it like a normal app (optional)

```bash
npm run dist:linux   # on Linux → dist/Little Oddling-*.AppImage and a .deb
npm run dist:mac     # on a Mac  → dist/Little Oddling-*.dmg
```

Build for each system *on* that system (a Mac build needs a Mac). Notes:
- **Ubuntu .deb:** `sudo apt install ./dist/little-oddling_*.deb`, then run `little-oddling` or find it in your app menu.
  **AppImage:** `chmod +x Little*.AppImage` then run it (needs `libfuse2`, see troubleshooting below).
- **macOS:** the app isn't code-signed, so the first time use right-click → Open. It runs without a Dock icon (menu bar icon only).
- Change the `author` email / `homepage` in `package.json` if you want your own details in the package.

## Living with it

| You do | It does |
| --- | --- |
| Just work | wanders, sits, stretches, yawns, looks around, naps (more at night), hops, spins until dizzy, hiccups, sneezes, blows a bubble, blooms its sprout, dances |
| Move the cursor near it | looks at it, gets curious (`?`), flinches if you whip past |
| Hold the cursor still over it | ears perk up and it leans toward you, then asks for pets |
| Stroke it (move slowly over it) | purrs, blushes, hearts float up. The more you pet it the more it bonds with you |
| Click it | startles. Poke it again: giggles. Again: huffs. Keep going: turns its back and sulks |
| Click and hold, then drag | carries it (it is nervous at first, calmer once it trusts you). Let go to drop it, flick to throw it |
| Drag it to the very top edge | it hangs by its hands and dangles |
| Leave it alone for a while, then come back | it perks up and says hello |
| Go quiet for a long time | gets sleepy and curls up with little `z`s |

It has its own personality, rolled once on the first launch and remembered (playful vs. shy, how sleepy it
gets, its voice pitch), plus moods that drift through the day: sleepy, energetic, happy, lonely.
It remembers how much it likes you between launches.

The voice is synthesized live (no sound files). Mute it from the tray menu.

## If the installed app (AppImage / .deb) doesn't open

It's almost always one of these. Try them in order:

1. **It's already running.** Only one Oddling can run at a time. If you started one with `npm start` (VS Code), the
   installed one exits immediately (the running one waves hello instead). Quit it first, or run `pkill -f -i oddling`.
2. **AppImage needs FUSE** (Ubuntu doesn't ship it by default):
   `sudo apt install libfuse2t64` (Ubuntu 24.04) or `sudo apt install libfuse2` (22.04). Or skip FUSE entirely:
   `./Little*.AppImage --appimage-extract-and-run`.
3. **The Chromium sandbox** can stop Electron apps at startup on Ubuntu 23.10+. Builds from v1.2 start the app with
   `--no-sandbox` automatically. If you installed an older build, run it once by hand: `little-oddling --no-sandbox`
   (deb) or `./Little*.AppImage --no-sandbox`.
4. **Look at the log:** `cat "$HOME/.config/Little Oddling/oddling.log"` shows what happened on each start
   (a crash, a missing display, another instance...). Start it from a terminal (`little-oddling`) to see any message.
5. **Don't want an installer at all?** `npm run dist:linux` also produces a `.tar.gz`. Unpack it and run `./little-oddling`.

## Notes

- Sits on the bottom edge of your main display's work area (above the taskbar/dock).
- The menu is hidden on purpose: tray icon or right-click on the creature. Sound, nap, start-with-computer
  (Windows/macOS packaged builds), goodbye. That's all.
- **Memory:** it's an Electron app (a trimmed-down Chromium), so the honest floor is roughly 300 MB in total across its
  processes, not a few MB like a native app. System monitors often show far more because they add up each process'
  "RSS", which counts shared memory many times. Run `npm run mem` while it's running to see the real number (PSS).
  The window is only about 200x215 px, it idles at half frame rate when it's just sitting or sleeping, and it never
  steals keyboard focus.
- **Linux / Ubuntu:** the app forces X11 mode (works through XWayland on a Wayland session) because Wayland doesn't let
  apps position their own windows. Transparency needs a compositing desktop (GNOME, KDE etc. all have one).
  On a Wayland session the creature can only look at your cursor while it's near/over it (Wayland hides the global
  cursor from apps); choose "Ubuntu on Xorg" at the login screen if you want it to follow your cursor everywhere.
- If you ever want the window to take keyboard focus (normally it doesn't, so no focus outline appears): `ODDLING_FOCUSABLE=1 npm start`.
- Size: `ODDLING_SCALE=0.9 npm start` (default is picked from your screen size).
- Linux GPU: hardware acceleration is off by default for reliable transparency (`ODDLING_GPU=1 npm start` turns it on).
- To package a normal installer later, add [electron-builder](https://www.electron.build) or Electron Forge.

## Layout

```
src/main.js            tight follow-the-creature window, cursor feed, tray, persistence
tools/mem.js           `npm run mem`: real memory use of the running pet
src/preload.js         tiny safe bridge
src/renderer/rig.js    the body: SVG shapes driven by springs (squash & stretch, ears, sprout, eyes)
src/renderer/app.js    input + the "camera" that slides the little window over the screen-sized world
build/icon.png         app icon (drawn from the creature)
src/renderer/brain.js  moods, senses, physics and every behaviour
src/renderer/fx.js     hearts, zzz, sparkles, bubbles, dust
src/renderer/sound.js  WebAudio voice
test/                  headless checks (python3 test/render_check.py)
```
