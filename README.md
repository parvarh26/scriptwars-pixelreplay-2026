# PixelReplay - 16x16 Pixel Art Studio with Time-Lapse Replay

A pure Vanilla HTML5, CSS3, and ES6+ JavaScript 16x16 DOM-grid pixel art studio with event-delegated click-and-drag painting, branching Undo/Redo stroke history, flood fill, PNG export, `localStorage` persistence, and animated Time-Lapse Replay.

## Preview

### Desktop (`1280x800`)
![PixelReplay Desktop](./screenshots/desktop.png)

### Mobile (`390x844`)
![PixelReplay Mobile](./screenshots/mobile.png)

## Features Implemented

- **16x16 CSS Grid & Event Delegation:** Renders 256 `.pixel-cell` `<div>` nodes inside `#pixelGrid` (`grid-template-columns: repeat(16, 1fr)`), handling pointer interaction via a single delegated `pointerdown` listener on `#pixelGrid` paired with `window`-level `pointermove`, `pointerup`, and `pointercancel` listeners so releasing the pointer outside the grid cleanly ends the stroke.
- **Tools & Palette:** Preset 16-color palette (`PALETTE`), custom `<input type="color">` picker (`#customColorInput`), Eraser tool, and an iterative BFS Fill Bucket tool (`computeFloodFillChanges` in `pixel-engine.js`).
- **Grouped Undo / Redo (`Ctrl+Z` / `Ctrl+Y` or `Cmd+Z` / `Cmd+Shift+Z`):** Drag strokes are batched into a single undoable stroke object, and committing any new edit after undoing automatically clears `redoStack`.
- **Time-Lapse Replay Mode (`1x` / `2x` / `4x`):** Visually clears `.pixel-cell` nodes without erasing `state.board`, replays actions sequentially from `replayLog`, locks all grid/tool/undo/export controls (`is-locked` class), and supports Stop or Clear Board mid-replay.
- **Persistence & Export:** Auto-saves `board`, `undoStack`, `redoStack`, and `replayLog` to `localStorage` (`pixelreplay.state.v1`), and exports the artwork as `pixelreplay-art.png`.

## Architecture & Data Structures

- `board`: `string[256]` where each index (`0..255`) holds either `''` (empty) or a hex color string.
- `undoStack` / `redoStack` (inside `createHistoryManager` in `pixel-engine.js`): Arrays of stroke records `{ changes: Array<{ index: number, prevColor: string, nextColor: string }> }`.
- `replayLog`: Independent chronological append-only array of `{ index: number, color: string }` entries emitted during `commitStroke`, `undo`, and `redo`.

---

## README Questions

### Question 01
> When I drag across 5 cells in one go, what exact data are you pushing to `undoStack`? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?

1. **Exact data pushed to `undoStack`:**
   On `pointerup` / `pointercancel`, `finalizeStroke()` in `app.js` converts `Array.from(state.activeStroke.values())` and passes it to `history.commitStroke(changes)` in `pixel-engine.js`. After filtering out no-ops (`c.prevColor !== c.nextColor`), a single grouped stroke object is pushed onto `undoStack`:
   ```js
   {
     changes: [
       { index: 12, prevColor: '', nextColor: '#ef4444' },
       // ... up to 5 entries for the 5 cells painted during the drag
     ]
   }
   ```
   Pressing `Ctrl+Z` / `Undo` once then reverses that entire array from back to front and restores all 5 cells as one logical stroke.

2. **Preventing `prevColor` overwrite when revisiting a cell in the same drag:**
   While dragging, `paintCellInStroke(index)` in `app.js` tracks modified cells in a `Map` (`state.activeStroke`, keyed by cell `index`):
   - **First visit (`!state.activeStroke.has(index)`):** It captures the cell's pre-stroke color (`prevColor: currentColor`) and inserts `{ index, prevColor: currentColor, nextColor }`.
   - **Subsequent visits during the same drag (`else` branch):** It does NOT insert a new record or replace `prevColor`; it only updates `existing.nextColor = nextColor` on the existing map entry. Therefore, the cell's original color before the drag started is always preserved for Undo.

---

### Question 02
> For the replay feature, are you reading from `undoStack` or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running.

1. **Separate `replayLog` vs. `undoStack`:**
   `startReplay()` in `app.js` reads from `history.snapshot().replayLog`, a separate append-only array managed inside `createHistoryManager()` (`pixel-engine.js`). Whenever `commitStroke()`, `undo()`, or `redo()` executes, individual `{ index, color }` events are appended chronologically to `replayLog`. Keeping `replayLog` separate ensures that undoing or redoing strokes remains preserved as part of the full artistic time-lapse history without mutating `undoStack`.

2. **Changing speed mid-replay:**
   The `.speed-btn` click handler updates `state.replaySpeed = Number(btn.dataset.speed) || 1` and re-renders active button states. Inside `startReplay()`, each step schedules only the *next* single timer via `window.setTimeout(step, delay)` using:
   ```js
   const delay = Math.max(12, Math.round(BASE_REPLAY_STEP_MS / state.replaySpeed));
   state.replayTimer = window.setTimeout(step, delay);
   ```
   Because `delay` is recalculated dynamically from `state.replaySpeed` on every frame step, clicking `2x` or `4x` takes effect immediately on the very next scheduled step without restarting playback.

3. **Hitting Clear Board while a replay is running:**
   `clearBoardBtn` is kept enabled during replay and calls `clearBoard()` in `app.js`, which immediately runs:
   1. `stopReplay({ restoreBoard: false })`: clears `state.replayTimer` via `window.clearTimeout(...)`, sets `state.isReplaying = false`, resets `state.replayIndex = 0`, and resets `#replayProgressBar` width to `0%` without restoring the old pre-replay board.
   2. Resets `state.isDrawing = false`, clears `state.activeStroke`, sets `state.board = createEmptyBoard()`, calls `history.reset()` (emptying `undoStack`, `redoStack`, and `replayLog`), removes `STORAGE_KEY` from `localStorage`, and re-renders the blank grid and unlocked controls.

---

## Local Verification

Serve the repository root over any static HTTP server (because ES modules require HTTP rather than `file://`):

```bash
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080/` in your browser.
