export const GRID_SIZE = 16;
export const CELL_COUNT = GRID_SIZE * GRID_SIZE;

export function createEmptyBoard() {
  return Array(CELL_COUNT).fill('');
}

/**
 * Computes flood-fill cell indices using iterative BFS from startIdx.
 * Returns only cells whose color matches startColor and differs from targetColor.
 * @param {string[]} board
 * @param {number} startIdx
 * @param {string} targetColor
 * @returns {Array<{ index: number, prevColor: string, nextColor: string }>}
 */
export function computeFloodFillChanges(board, startIdx, targetColor) {
  if (startIdx < 0 || startIdx >= CELL_COUNT) return [];
  const startColor = board[startIdx] ?? '';
  if (startColor === targetColor) return [];

  const visited = new Uint8Array(CELL_COUNT);
  const queue = [startIdx];
  visited[startIdx] = 1;
  const changes = [];

  for (let head = 0; head < queue.length; head++) {
    const idx = queue[head];
    changes.push({ index: idx, prevColor: startColor, nextColor: targetColor });

    const row = Math.floor(idx / GRID_SIZE);
    const col = idx % GRID_SIZE;
    const neighbors = [];
    if (row > 0) neighbors.push(idx - GRID_SIZE);
    if (row < GRID_SIZE - 1) neighbors.push(idx + GRID_SIZE);
    if (col > 0) neighbors.push(idx - 1);
    if (col < GRID_SIZE - 1) neighbors.push(idx + 1);

    for (const nextIdx of neighbors) {
      if (!visited[nextIdx] && (board[nextIdx] ?? '') === startColor) {
        visited[nextIdx] = 1;
        queue.push(nextIdx);
      }
    }
  }

  return changes;
}

/**
 * Manages grouped-stroke Undo/Redo stacks and a separate chronological replayLog.
 */
export function createHistoryManager(initial = {}) {
  let undoStack = Array.isArray(initial.undoStack) ? initial.undoStack : [];
  let redoStack = Array.isArray(initial.redoStack) ? initial.redoStack : [];
  let replayLog = Array.isArray(initial.replayLog) ? initial.replayLog : [];

  function commitStroke(changes) {
    const clean = changes.filter((c) => c.prevColor !== c.nextColor);
    if (clean.length === 0) return null;

    const stroke = { changes: clean };
    undoStack.push(stroke);
    redoStack = []; // Clear redo branch whenever a new edit is made

    for (const c of clean) {
      replayLog.push({ index: c.index, color: c.nextColor });
    }
    return stroke;
  }

  function undo(board) {
    if (undoStack.length === 0) return null;
    const stroke = undoStack.pop();
    redoStack.push(stroke);

    for (let i = stroke.changes.length - 1; i >= 0; i--) {
      const { index, prevColor } = stroke.changes[i];
      board[index] = prevColor;
      replayLog.push({ index, color: prevColor });
    }
    return stroke;
  }

  function redo(board) {
    if (redoStack.length === 0) return null;
    const stroke = redoStack.pop();
    undoStack.push(stroke);

    for (const { index, nextColor } of stroke.changes) {
      board[index] = nextColor;
      replayLog.push({ index, color: nextColor });
    }
    return stroke;
  }

  function reset() {
    undoStack = [];
    redoStack = [];
    replayLog = [];
  }

  function snapshot() {
    return {
      undoStack,
      redoStack,
      replayLog,
    };
  }

  return {
    commitStroke,
    undo,
    redo,
    reset,
    snapshot,
  };
}
