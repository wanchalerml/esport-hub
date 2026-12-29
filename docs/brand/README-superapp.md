# AaiixZ brand

> **#aaiixz-logo (issue #124 · Kelvin 27 Dec 2026, 16:52 · logo "A นำทาง"):** the logo is now the **navigation-arrow A**
> from the AaiixZ brand page (claude.ai artifact `KgLg2TdAMSbSSAeoUE5oQf`). Its files sit **as they are** in
> [`aaiixz/`](aaiixz/) — `Logos/` · `AppIcons/` · `Social/` · `Map/` · `Android/` — checked against the brand page's sha256
> ([`aaiixz/SHA256SUMS`](aaiixz/SHA256SUMS)). **Never draw, trace or retype the logo:** take the files from there (or from the
> brand page). `node scripts/make-icons.mjs` copies them into the app and renders only the sizes the set does not have.
>
> | Need | File |
> |---|---|
> | logo + name, dark / light background | `aaiixz/Logos/aaiixz-logo-dark.svg` · `-light.svg` (stacked: `aaiixz-logo-stacked-*`) |
> | the A alone | `aaiixz/Logos/aaiixz-mark.svg` (gradient) · `-white.svg` · `-navy.svg` |
> | logo + service | `aaiixz/Logos/aaiixz-{superapps,ride,chat,entertainment}-{dark,light}.svg` |
> | app icon | `aaiixz/AppIcons/` (web, PWA, Play) · `aaiixz/Android/res/` (launcher) |
> | link picture · Play feature graphic | `aaiixz/Social/` |
> | car / rider on the map | `aaiixz/Map/` |
>
> PNG pictures for other repos (rendered from those SVGs, 4×, on `#0A1020` / `#F5F6F1`):
> `aaiixz-lockup-{horizontal,stacked}-{navy,light}.png` · `aaiixz-{super-apps,ride,chat,entertainment}-horizontal-{navy,light}.png`.
> The old `aaiixz-lockup-tile-*` is gone (the brand set has no tile; use the app icon).
>
> **Retired — history only, do not use:** every `arena-logo-v3*` / `arena-lockup-v3-*` / `arena-logo-*` file below,
> `scripts/brand/extract-mark-v3.py`, and the old A that #brand-aaiixz put beside "AaiixZ". `make-lockups.mjs` was removed.

---

# Before #aaiixz-logo (history)

> **#brand-aaiixz (Kelvin 27 Dec 2026, 01:43–01:45):** the app is now **AaiixZ Super Apps** ("AaiixZ" where room is short) · Arena Ride → **AaiixZ Ride** · the chat → **AaiixZ Chat**. The A is the same file; only the word beside it changed. New pictures: `aaiixz-lockup-*` (A + AaiixZ) and `aaiixz-{super-apps,ride,chat,entertainment}-horizontal-{navy,light}.png` — the shared set every AaiixZ repo copies. Words in pictures: **Poppins 700**, service name **Poppins 500** in the second colour (`#A9B4C8` on navy, `#475569` on light). Poppins (SIL OFL, `scripts/brand/fonts/`) is only used by `make-lockups.mjs` to draw pictures — no web page loads it. The link picture `public/_shell/og-arena.png` was redrawn at the same address (links already shared point at it). File names (`arena-logo-v3*`, `arena-mark.svg`) stay: other repos and installed apps link them. The old `arena-lockup-v3-*` pictures are kept for history; do not use them.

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
  each background has one strong end, so the A reads on both (see [lockups.png](https://github.com/wanchalerml/arena-superapp/releases/download/review-assets/arena-logo-v3--lockups.png), release `review-assets`).
- Every link to the icons carries `?v=` = the icons' own hash (`src/icon-version.ts`, written by the build), so
  browsers, home screens and installed apps fetch the new ones.
- The Christmas hat (#xmas) sits on the A's tip — the tip is where it was (17.8 / 35 px across, at the top).

(Retired.) It was rebuilt with `extract-mark-v3.py`, the old `make-icons.mjs` and `make-lockups.mjs`.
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
