# Arena brand

## Current: RRevX colours (Kelvin 8 Dec 2026, 04:43, #superapp-theme-rrevx)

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

To rebuild every file from the traced mark: `node scripts/make-icons.mjs`

## Before (7 Dec 2026)

`arena-logo-source.png` is the 1024×1024 logo Kelvin chose on 7 Dec: orange `#EF6617` on `#242426`/`#181818`. Its shape is still the source; its colours are no longer used.

The image is AI-generated: have a designer redraw it as a vector before registering a trademark.
