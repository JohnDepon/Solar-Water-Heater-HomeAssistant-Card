# Home Assistant Solar Water Heater Temperature Card

A Home Assistant dashboard card that shows a solar water heater's temperatures.

## Stack

- Home Assistant custom Lovelace card: plain Web Components and SVG, no build step, no dependencies
- Distributed through HACS (category: plugin / Dashboard)

## Layout

- `dist/solar-water-heater-card.js`: the whole card. It contains the card, the `ha-form` based editor and the hot-water model (`computeModel`, `zoneFractions`).
- `hacs.json`: HACS metadata. `filename` must match the file in `dist/`.
- `images/`: README screenshots.
- `.github/workflows/`: HACS validation and a release workflow that attaches the JS file to the release.

## Conventions

- Keep it to one file with no dependencies. Do not import Lit or anything else from a CDN.
- The SVG is built once in `_build()`. `_update()` only changes attributes and text, so CSS animations don't restart on every state change.
- Bump `CARD_VERSION` when releasing.
