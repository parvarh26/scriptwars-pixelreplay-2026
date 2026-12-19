import {
  CELL_COUNT,
  GRID_SIZE,
  computeFloodFillChanges,
  createEmptyBoard,
  createHistoryManager,
} from './pixel-engine.js';

const STORAGE_KEY = 'pixelreplay.state.v1';
const BASE_REPLAY_STEP_MS = 90;

const PALETTE = [
  '#0f172a', '#ffffff', '#ef4444', '#f97316',
  '#facc15', '#22c55e', '#14b8a6', '#38bdf8',
  '#3b82f6', '#6366f1', '#a855f7', '#ec4899',
  '#fb7185', '#94a3b8', '#78350f', '#065f46',
];

const els = {
  grid: document.getElementById('pixelGrid'),
  paletteGrid: document.getElementById('paletteGrid'),
  customColorInput: document.getElementById('customColorInput'),
  activeColorSwatch: document.getElementById('activeColorSwatch'),
  activeColorLabel: document.getElementById('activeColorLabel'),
  toolButtons: Array.from(document.querySelectorAll('.tool-btn')),
  speedButtons: Array.from(document.querySelectorAll('.speed-btn')),
  undoBtn: document.getElementById('undoBtn'),
  redoBtn: document.getElementById('redoBtn'),
  replayBtn: document.getElementById('replayBtn'),
  stopReplayBtn: document.getElementById('stopReplayBtn'),
  clearBoardBtn: document.getElementById('clearBoardBtn'),
  exportPngBtn: document.getElementById('exportPngBtn'),
  stackStats: document.getElementById('stackStats'),
  statusPill: document.getElementById('statusPill'),
  replayProgressBar: document.getElementById('replayProgressBar'),
};

function loadSavedState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.board) || parsed.board.length !== CELL_COUNT) return null;
    return parsed;
  } catch {
    return null;
  }
}

const saved = loadSavedState();
const history = createHistoryManager(saved ?? {});

const state = {
  board: saved ? [...saved.board] : createEmptyBoard(),
  tool: 'brush',
  color: '#38bdf8',
  isDrawing: false,
  activeStroke: new Map(),
  isReplaying: false,
  replaySpeed: 1,
  replayTimer: null,
  replayIndex: 0,
  cells: [],
};

function persistState() {
  try {
    const snap = history.snapshot();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        board: state.board,
        undoStack: snap.undoStack,
        redoStack: snap.redoStack,
        replayLog: snap.replayLog,
      }),
    );
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

function buildGridDOM() {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < CELL_COUNT; i++) {
    const cell = document.createElement('div');
    cell.className = 'pixel-cell';
    cell.dataset.index = String(i);
    cell.setAttribute('role', 'gridcell');
    const row = Math.floor(i / GRID_SIZE) + 1;
    const col = (i % GRID_SIZE) + 1;
    cell.setAttribute('aria-label', `Row ${row}, Column ${col}`);
    frag.appendChild(cell);
    state.cells.push(cell);
  }
  els.grid.appendChild(frag);
}

function buildPaletteDOM() {
  const frag = document.createDocumentFragment();
  for (const hex of PALETTE) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch-btn';
    btn.dataset.color = hex;
    btn.style.backgroundColor = hex;
    btn.setAttribute('aria-label', `Color ${hex}`);
    frag.appendChild(btn);
  }
  els.paletteGrid.appendChild(frag);
}

function renderBoard() {
  for (let i = 0; i < CELL_COUNT; i++) {
    state.cells[i].style.backgroundColor = state.board[i] || '';
  }
}

function renderControls() {
  const snap = history.snapshot();
  const locked = state.isReplaying;

  els.grid.classList.toggle('is-locked', locked);
  els.undoBtn.disabled = locked || snap.undoStack.length === 0;
  els.redoBtn.disabled = locked || snap.redoStack.length === 0;
  els.replayBtn.disabled = locked || snap.replayLog.length === 0;
  els.stopReplayBtn.hidden = !locked;
  els.exportPngBtn.disabled = locked;
  els.customColorInput.disabled = locked;

  els.toolButtons.forEach((btn) => {
    btn.disabled = locked;
    const active = btn.dataset.tool === state.tool;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  els.speedButtons.forEach((btn) => {
    const active = Number(btn.dataset.speed) === state.replaySpeed;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  Array.from(els.paletteGrid.children).forEach((btn) => {
    btn.disabled = locked;
    btn.classList.toggle('is-active', btn.dataset.color === state.color && state.tool !== 'eraser');
  });

  const displayColor = state.tool === 'eraser' ? 'ERASER' : state.color;
  els.activeColorSwatch.style.backgroundColor = state.tool === 'eraser' ? 'transparent' : state.color;
  els.activeColorLabel.textContent = displayColor;

  els.stackStats.textContent = `Undo: ${snap.undoStack.length} strokes | Redo: ${snap.redoStack.length} | Actions: ${snap.replayLog.length}`;
  els.statusPill.classList.toggle('is-playing', locked);
  if (!locked) {
    els.statusPill.textContent = `Tool: ${state.tool}`;
  }
}

function getPaintColor() {
  return state.tool === 'eraser' ? '' : state.color;
}

/**
 * Applies a color to a single cell during an active drag stroke.
 * Preserves the cell's original color on first visit in activeStroke so
 * dragging over the same cell multiple times never corrupts prevColor.
 */
function paintCellInStroke(index) {
  if (index < 0 || index >= CELL_COUNT) return;
  const nextColor = getPaintColor();
  const currentColor = state.board[index];

  if (!state.activeStroke.has(index)) {
    if (currentColor === nextColor) return;
    state.activeStroke.set(index, {
      index,
      prevColor: currentColor,
      nextColor,
    });
  } else {
    const existing = state.activeStroke.get(index);
    existing.nextColor = nextColor;
  }

  state.board[index] = nextColor;
  state.cells[index].style.backgroundColor = nextColor || '';
}

function finalizeStroke() {
  if (!state.isDrawing) return;
  state.isDrawing = false;
  if (state.activeStroke.size > 0) {
    history.commitStroke(Array.from(state.activeStroke.values()));
    state.activeStroke.clear();
    persistState();
    renderControls();
  }
}

function handleCellPointerDown(index) {
  if (state.isReplaying || index < 0 || index >= CELL_COUNT) return;

  if (state.tool === 'bucket') {
    const changes = computeFloodFillChanges(state.board, index, getPaintColor());
    if (changes.length > 0) {
      for (const c of changes) {
        state.board[c.index] = c.nextColor;
        state.cells[c.index].style.backgroundColor = c.nextColor || '';
      }
      history.commitStroke(changes);
      persistState();
      renderControls();
    }
    return;
  }

  state.isDrawing = true;
  state.activeStroke.clear();
  paintCellInStroke(index);
}

function cellIndexFromEvent(event) {
  const hit = document.elementFromPoint(event.clientX, event.clientY);
  const cell = hit?.closest?.('.pixel-cell');
  if (!cell || !els.grid.contains(cell)) return -1;
  return Number(cell.dataset.index);
}

function stopReplay({ restoreBoard = true } = {}) {
  if (state.replayTimer !== null) {
    window.clearTimeout(state.replayTimer);
    state.replayTimer = null;
  }
  if (!state.isReplaying) return;

  state.isReplaying = false;
  state.replayIndex = 0;
  els.replayProgressBar.style.width = '0%';
  if (restoreBoard) {
    renderBoard();
  }
  renderControls();
}

function startReplay() {
  const { replayLog } = history.snapshot();
  if (state.isReplaying || replayLog.length === 0) return;

  state.isDrawing = false;
  state.activeStroke.clear();
  state.isReplaying = true;
  state.replayIndex = 0;

  // Clear DOM cells visually without mutating saved state.board
  for (let i = 0; i < CELL_COUNT; i++) {
    state.cells[i].style.backgroundColor = '';
  }
  els.replayProgressBar.style.width = '0%';
  renderControls();

  const step = () => {
    if (!state.isReplaying) return;
    const log = history.snapshot().replayLog;
    if (state.replayIndex >= log.length) {
      stopReplay({ restoreBoard: true });
      els.statusPill.textContent = 'Replay complete';
      return;
    }

    const action = log[state.replayIndex];
    state.cells[action.index].style.backgroundColor = action.color || '';
    state.replayIndex += 1;

    const pct = Math.round((state.replayIndex / log.length) * 100);
    els.replayProgressBar.style.width = `${pct}%`;
    els.statusPill.textContent = `Replaying ${state.replayIndex}/${log.length} (${state.replaySpeed}x)`;

    const delay = Math.max(12, Math.round(BASE_REPLAY_STEP_MS / state.replaySpeed));
    state.replayTimer = window.setTimeout(step, delay);
  };

  step();
}

function handleUndo() {
  if (state.isReplaying) return;
  if (history.undo(state.board)) {
    renderBoard();
    persistState();
    renderControls();
  }
}

function handleRedo() {
  if (state.isReplaying) return;
  if (history.redo(state.board)) {
    renderBoard();
    persistState();
    renderControls();
  }
}

function clearBoard() {
  stopReplay({ restoreBoard: false });
  state.isDrawing = false;
  state.activeStroke.clear();
  state.board = createEmptyBoard();
  history.reset();
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
  renderBoard();
  renderControls();
  els.statusPill.textContent = 'Board cleared';
}

function exportPng() {
  const scale = 16;
  const canvas = document.createElement('canvas');
  canvas.width = GRID_SIZE * scale;
  canvas.height = GRID_SIZE * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  for (let i = 0; i < CELL_COUNT; i++) {
    const color = state.board[i];
    if (!color) continue;
    const x = (i % GRID_SIZE) * scale;
    const y = Math.floor(i / GRID_SIZE) * scale;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, scale, scale);
  }

  const link = document.createElement('a');
  link.download = 'pixelreplay-art.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}

function init() {
  buildGridDOM();
  buildPaletteDOM();
  renderBoard();
  renderControls();

  // Event delegation on parent grid container
  els.grid.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    const index = cellIndexFromEvent(event);
    handleCellPointerDown(index);
  });

  window.addEventListener('pointermove', (event) => {
    if (!state.isDrawing || state.isReplaying) return;
    const index = cellIndexFromEvent(event);
    if (index !== -1) paintCellInStroke(index);
  });

  window.addEventListener('pointerup', finalizeStroke);
  window.addEventListener('pointercancel', finalizeStroke);

  els.paletteGrid.addEventListener('click', (event) => {
    if (state.isReplaying) return;
    const btn = event.target.closest('.swatch-btn');
    if (!btn) return;
    state.color = btn.dataset.color;
    els.customColorInput.value = state.color;
    if (state.tool === 'eraser') state.tool = 'brush';
    renderControls();
  });

  els.customColorInput.addEventListener('input', () => {
    if (state.isReplaying) return;
    state.color = els.customColorInput.value;
    if (state.tool === 'eraser') state.tool = 'brush';
    renderControls();
  });

  els.toolButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.isReplaying) return;
      state.tool = btn.dataset.tool || 'brush';
      renderControls();
    });
  });

  els.speedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.replaySpeed = Number(btn.dataset.speed) || 1;
      renderControls();
    });
  });

  els.undoBtn.addEventListener('click', handleUndo);
  els.redoBtn.addEventListener('click', handleRedo);
  els.replayBtn.addEventListener('click', startReplay);
  els.stopReplayBtn.addEventListener('click', () => stopReplay({ restoreBoard: true }));
  els.clearBoardBtn.addEventListener('click', clearBoard);
  els.exportPngBtn.addEventListener('click', exportPng);

  window.addEventListener('keydown', (event) => {
    if (state.isReplaying) return;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) return;

    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      finalizeStroke();
      handleUndo();
    } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
      event.preventDefault();
      finalizeStroke();
      handleRedo();
    }
  });
}

init();
