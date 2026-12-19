import type {Cell, Line, Mark, Move, Variant} from '../shared/protocol';

/** In the Bolt variant each player keeps at most this many marks on the board. */
export const BOLT_LIMIT = 3;

export const WIN_LINES: readonly Line[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export interface GameState {
  board: Cell[];
  history: Move[];
  turn: Mark;
  variant: Variant;
}

export type Outcome =
  | {status: 'playing'}
  | {status: 'won'; winner: Mark; line: Line}
  | {status: 'draw'};

export const other = (m: Mark): Mark => (m === 'X' ? 'O' : 'X');

export function newGame(variant: Variant, starter: Mark = 'X'): GameState {
  return {board: Array<Cell>(9).fill(null), history: [], turn: starter, variant};
}

export function findWin(board: readonly Cell[]): {winner: Mark; line: Line} | null {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    const mark = board[a];
    if (mark && mark === board[b] && mark === board[c]) return {winner: mark, line};
  }
  return null;
}

export function legalMoves(state: GameState): number[] {
  const out: number[] = [];
  for (let i = 0; i < 9; i++) if (state.board[i] === null) out.push(i);
  return out;
}

export function isLegal(state: GameState, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index <= 8 && state.board[index] === null;
}

/** Bolt only: the cell whose mark disappears when `player` next places a piece. */
export function vanishingIndex(state: GameState, player: Mark = state.turn): number | null {
  if (state.variant !== 'bolt') return null;
  const mine = state.history.filter((m) => m.player === player);
  return mine.length >= BOLT_LIMIT ? mine[0].index : null;
}

/** Returns the same state object if the move is illegal. */
export function applyMove(state: GameState, index: number): GameState {
  if (!isLegal(state, index)) return state;
  const board = state.board.slice();
  let history = state.history.slice();
  const gone = vanishingIndex(state);
  if (gone !== null) {
    board[gone] = null;
    history = history.filter((m) => m.index !== gone);
  }
  board[index] = state.turn;
  history.push({index, player: state.turn});
  return {board, history, variant: state.variant, turn: other(state.turn)};
}

export function evaluate(state: GameState): Outcome {
  const win = findWin(state.board);
  if (win) return {status: 'won', ...win};
  if (state.variant === 'classic' && state.board.every((c) => c !== null)) return {status: 'draw'};
  return {status: 'playing'};
}
