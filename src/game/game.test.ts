import {describe, expect, it} from 'vitest';
import {chooseMove, type Difficulty} from './ai';
import {applyMove, evaluate, newGame, other, vanishingIndex, type GameState} from './logic';
import type {Mark, Variant} from '../shared/protocol';

function play(moves: number[], variant: Variant = 'classic'): GameState {
  return moves.reduce((g, m) => applyMove(g, m), newGame(variant));
}

describe('logic', () => {
  it('detects wins and draws', () => {
    expect(evaluate(play([0, 3, 1, 4, 2]))).toMatchObject({status: 'won', winner: 'X', line: [0, 1, 2]});
    expect(evaluate(play([0, 1, 2, 4, 3, 5, 7, 6, 8]))).toEqual({status: 'draw'});
  });
  it('ignores illegal moves', () => {
    const g = play([4]);
    expect(applyMove(g, 4)).toBe(g);
    expect(applyMove(g, 9)).toBe(g);
  });
  it('bolt removes the oldest mark on the 4th placement and never draws', () => {
    // X: 0,1,5 then 4th X mark; O: 3,8,6
    const g = play([0, 3, 1, 8, 5, 6], 'bolt');
    expect(vanishingIndex(g, 'X')).toBe(0);
    const next = applyMove(g, 7);
    expect(next.board[0]).toBeNull();
    expect(next.board[7]).toBe('X');
    expect(next.history.filter((m) => m.player === 'X')).toHaveLength(3);
    expect(evaluate(next).status).toBe('playing');
  });
});

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function playGame(variant: Variant, x: Difficulty, o: Difficulty, rng: () => number, cap = 60): Mark | 'draw' {
  let g = newGame(variant);
  for (let i = 0; i < cap; i++) {
    const out = evaluate(g);
    if (out.status === 'won') return out.winner;
    if (out.status === 'draw') return 'draw';
    g = applyMove(g, chooseMove(g, g.turn === 'X' ? x : o, rng));
  }
  return 'draw';
}

describe('ai', () => {
  it('grandmaster never loses classic vs casual (both sides)', () => {
    const rng = seeded(7);
    for (let i = 0; i < 30; i++) {
      expect(playGame('classic', 'grandmaster', 'casual', rng)).not.toBe('O');
      expect(playGame('classic', 'casual', 'grandmaster', rng)).not.toBe('X');
    }
  });
  it('grandmaster vs grandmaster draws classic', () => {
    expect(playGame('classic', 'grandmaster', 'grandmaster', seeded(3))).toBe('draw');
  });
  it('grandmaster beats casual in bolt most of the time', () => {
    const rng = seeded(11);
    let wins = 0;
    for (let i = 0; i < 20; i++) if (playGame('bolt', 'grandmaster', 'casual', rng) === 'X') wins++;
    expect(wins).toBeGreaterThanOrEqual(17);
  });
  it('picks a legal move on a full-ish board', () => {
    const g = play([0, 1, 2, 4, 3, 5, 7, 6]);
    expect(chooseMove(g, 'tactician')).toBe(8);
    expect(other('X')).toBe('O');
  });
});
