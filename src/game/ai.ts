import type {Cell, Mark} from '../shared/protocol';
import {applyMove, evaluate, legalMoves, other, WIN_LINES, type GameState} from './logic';

export type Difficulty = 'casual' | 'clever' | 'tactician' | 'grandmaster';
export const DIFFICULTIES: readonly Difficulty[] = ['casual', 'clever', 'tactician', 'grandmaster'];

const WIN = 1000;

function heuristic(board: readonly Cell[], side: Mark): number {
  const foe = other(side);
  let s = 0;
  for (const [a, b, c] of WIN_LINES) {
    const cells = [board[a], board[b], board[c]];
    const mine = cells.filter((x) => x === side).length;
    const theirs = cells.filter((x) => x === foe).length;
    if (mine && !theirs) s += mine === 2 ? 10 : 1;
    else if (theirs && !mine) s -= theirs === 2 ? 10 : 1;
  }
  if (board[4] === side) s += 2;
  else if (board[4] === foe) s -= 2;
  return s;
}

/** Value of `state` for the player whose turn it is. */
function negamax(state: GameState, depth: number, alpha: number, beta: number, ply: number): number {
  const out = evaluate(state);
  if (out.status === 'won') return -(WIN - ply); // the previous mover just won
  if (out.status === 'draw') return 0;
  if (depth === 0) return heuristic(state.board, state.turn);
  let best = -Infinity;
  for (const m of legalMoves(state)) {
    const v = -negamax(applyMove(state, m), depth - 1, -beta, -alpha, ply + 1);
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function rankMoves(state: GameState, depth: number): {move: number; score: number}[] {
  return legalMoves(state).map((move) => ({
    move,
    score: -negamax(applyMove(state, move), depth - 1, -Infinity, Infinity, 1),
  }));
}

function bestOf(ranked: {move: number; score: number}[], rng: () => number): number {
  const top = Math.max(...ranked.map((r) => r.score));
  const ties = ranked.filter((r) => r.score === top);
  return ties[Math.floor(rng() * ties.length)].move;
}

function winningMove(state: GameState, side: Mark): number | null {
  const probe = {...state, turn: side};
  for (const m of legalMoves(probe)) {
    const out = evaluate(applyMove(probe, m));
    if (out.status === 'won' && out.winner === side) return m;
  }
  return null;
}

/** Picks a move for `state.turn`. Returns -1 when the board is full. */
export function chooseMove(state: GameState, difficulty: Difficulty, rng: () => number = Math.random): number {
  const moves = legalMoves(state);
  if (moves.length === 0) return -1;
  const pick = (xs: number[]) => xs[Math.floor(rng() * xs.length)];
  const me = state.turn;
  const bolt = state.variant === 'bolt';
  const win = winningMove(state, me);
  const block = winningMove(state, other(me));

  switch (difficulty) {
    case 'casual':
      if (win !== null && rng() < 0.5) return win;
      if (block !== null && rng() < 0.3) return block;
      return pick(moves);
    case 'clever': {
      if (win !== null) return win;
      if (block !== null) return block;
      if (bolt) return bestOf(rankMoves(state, 2), rng);
      if (moves.includes(4)) return 4;
      const corners = moves.filter((m) => [0, 2, 6, 8].includes(m));
      return pick(corners.length ? corners : moves);
    }
    case 'tactician':
      if (rng() < 0.1) return pick(moves);
      return bestOf(rankMoves(state, 4), rng);
    case 'grandmaster':
      return bestOf(rankMoves(state, bolt ? 6 : 9), rng);
  }
}
