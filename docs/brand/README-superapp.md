# Arena brand

## Current: logo v3 (Kelvin 9 Dec 2026, 22:51, "ใช้โลโก้ตัวใหม่", #arena-logo-v3)

Source: `arena-logo-v3-source.jpg` (1024×1024, black background, md5 `9d59239c9e207bbe238667c2c20b9805`). An A of
curved strokes with a tail and a lower arc, shaded blue → green.

These are the shared files: every Arena chat, document and post uses them. Nobody makes their own version.

| File | What |
|---|---|
| `arena-logo-v3-1024.png` | **the logo, transparent**, centred on 1024×1024 (also `-2048.png`, upscaled for print) |
| `arena-logo-v3-mark.png` | the same, trimmed tight (749×686, source resolution) |
| `arena-logo-v3-navy-1024.png` | the app icon: the logo on a navy `#0A1020` rounded tile, transparent corners |
| `arena-logo-v3-navy-square-1024.png` | the logo on full-bleed navy (for places that round the corners themselves) |
| `arena-logo-v3.svg` | vector: the traced outline in one blue → green gradient (= `public/_shell/arena-mark.svg`) |
| `arena-logo-v3-navy.svg` | vector on the navy tile (= `public/_shell/icon.svg`) |
| `arena-lockup-v3-{horizontal,stacked,tile}-{navy,light}.png` | A + "Arena": side by side · stacked · app icon + word, on `#0A1020` and `#F5F6F1` |
| `public/_shell/arena-mark.svg` / `arena-mark.png` (512) / `arena-mark-256.png` | the A alone, transparent (fixed paths: Ride, Delivery and the chat link them) |
| `public/_shell/icon*.png`, `favicon-*.png`, `apple-touch-icon-180.png`, `icon.svg`, `manifest.webmanifest` | app icons |

- The PNG icons and lockups keep the logo's own shading. The SVGs are the outline in one fitted gradient
  (`#1E4DD4` → `#119BCC` → `#6ED78B`), small and sharp at 24px; the shading is lost there, which only shows large.
- Black taken out: an edge pixel's colour is the A's own (from the nearest inside pixel) and its alpha how much of
  it shows, so no dark rim is left on light backgrounds.
- Contrast of the gradient: blue end 2.8:1 on navy / 6.3:1 on light · middle 5.9 / 2.9 · green end 10.6 / 1.6 —
  each background has one strong end, so the A reads on both (see `docs/review/arena-logo-v3/lockups.png`).
- Every link to the icons carries `?v=` = the icons' own hash (`src/icon-version.ts`, written by the build), so
  browsers, home screens and installed apps fetch the new ones.
- The Christmas hat (#xmas) sits on the A's tip — the tip is where it was (17.8 / 35 px across, at the top).

To rebuild everything: `python3 scripts/brand/extract-mark-v3.py && node scripts/make-icons.mjs && node scripts/brand/make-lockups.mjs`
(Pillow, numpy, potracer; Playwright's Chromium).

The image is AI-generated: have a designer redraw it as a vector before registering a trademark.

## Before: RRevX colours (8 Dec 2026, #superapp-theme-rrevx) — replaced by v3

Kelvin 04:55: "ใช้โลโก้เดิม เปลี่ยนแค่สี" (keep the logo, change only the colours). So these are the **same files as before, with only the colours changed**:
- orange `#EF6617` → gradient
- tile `#242426` → `#0A1020`

The path, viewBox, transform, size and corner radius are identical to the 7 Dec files (checked against `main`). Every PNG is rendered from the recoloured SVG. Old vs new: `brand/arena-logo-old-vs-new.png`.

These are the shared files: every Arena chat, document and post uses them. Nobody makes their own version.

| File | What |
|---|---|
| `brand/arena-logo-rrevx-1024.png` | 1024×1024 logo = `icon.svg` rendered at 1024 (navy rounded tile, transparent corners) |
| `brand/arena-logo-rrevx.svg` | the same logo as a vector (identical to `public/_shell/icon.svg`) |
| `brand/arena-logo-old-vs-new.png` | old / new comparison |
| `public/_shell/arena-mark.svg` / `arena-mark.png` (512) / `arena-mark-256.png` | the A alone, transparent, for dark backgrounds |
| `public/_shell/icon*.png`, `favicon-*.png`, `apple-touch-icon-180.png`, `icon.svg` | app icons |

| Colour | Hex |
|---|---|
| Logo / icon background (navy) | `#0A1020` |
| A gradient | `#22D3EE` → `#7DF0C0` (55%) → `#A3E635` (left → right) |

The full theme is in the planning chat's knowledge base, `kb/superapp-theme`.

(The 8 Dec files `arena-logo-rrevx-*` are kept for reference; `make-icons.mjs` now builds v3.)

## Before (7 Dec 2026)

`arena-logo-source.png` is the 1024×1024 logo Kelvin chose on 7 Dec: orange `#EF6617` on `#242426`/`#181818`. Its shape is still the source; its colours are no longer used.

The image is AI-generated: have a designer redraw it as a vector before registering a trademark.
