# FictionVisuals v5

Browser visual-novel player + studio (HTML/CSS/JS only). Open `index.html` to play, `editor.html` for the Studio.

## What's new in v5
- Renamed from Stagelight to **FictionVisuals** (old projects auto-migrate from the previous storage key).
- **Studio:** undo/redo (Ctrl+Z / Ctrl+Y), debounced auto-save with quota warnings, Ctrl+S, drag-and-drop step reordering, Alt+Up/Down to move steps.
- Renaming a scene now updates every choice/jump that points to it.
- **Check story** validates links, unreachable scenes, missing characters/backgrounds/expressions.
- Asset manager with thumbnails, edit and delete for backgrounds, characters and single expressions; backgrounds also accept colors and gradients.
- Uploads are resized before saving so local storage lasts much longer.
- **PNG cutout tool:** edge-connected background removal (keeps interior colors), shrink-edge, crop-to-content export, brush color, drop/paste images.
- **Player:** fixed Back button (previously worked only once) and dialogue-log loss, text-speed toggle, background cross-fade, sprite preloading, fullscreen, Right Arrow advances, extra positions `farleft` / `farright`.

Add a Website return URL in the Studio to show a "Back to Website" button.

## Also in v5
- **Flags:** `+ Set flag`, `+ If flag → jump` steps, and per-choice "only show if" / "sets flag" fields. Flags are saved with bookmarks and slots. The sample story shows a "brave" branch.
- **Audio:** an Audio panel in the Cast tab (path or upload up to 2.5 MB), `+ Music` and `+ Sound FX` steps, and a Sound on/off button in the player.
- **Save slots:** three slots (Slots button) alongside the quick Save/Load bookmark.

## v6 — interface refresh
- New warm cream/amber look with **light and dark mode** (toggle button; remembers your choice), matching the FictionTale site.
- Local font stacks only (no external fonts). Display headings use a serif stack.
- **Placeholders:** logos, banner and the light/dark button icons are placeholders (`.logo-ph`, `.banner-ph`, inline SVG in `.theme-toggle`). Search the HTML for `PLACEHOLDER` to swap in real artwork.
- Redesigned Studio header (sticky top bar + hero), pill tabs, cleaner panels, and warm player title/end/log/slot screens.
