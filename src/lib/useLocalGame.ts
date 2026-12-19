import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {chooseMove, type Difficulty} from '../game/ai';
import {applyMove, evaluate, isLegal, newGame, other, type GameState, type Outcome} from '../game/logic';
import type {Mark, Variant} from '../shared/protocol';

interface Options {
  mode: 'ai' | 'local';
  enabled: boolean;
  variant: Variant;
  human: Mark;
  difficulty: Difficulty;
  onRoundEnd: (outcome: Outcome, human: Mark) => void;
}

const ZERO = {X: 0, O: 0, draws: 0};

export function useLocalGame(o: Options) {
  const [game, setGame] = useState<GameState>(() => newGame(o.variant));
  const [starter, setStarter] = useState<Mark>('X');
  const [score, setScore] = useState(ZERO);
  const outcome = useMemo(() => evaluate(game), [game]);
  const counted = useRef<GameState | null>(null);
  const onEnd = useRef(o.onRoundEnd);

  useEffect(() => {
    onEnd.current = o.onRoundEnd;
  });

  // A new mode, variant, side or difficulty starts a fresh session.
  useEffect(() => {
    setGame(newGame(o.variant));
    setStarter('X');
    setScore(ZERO);
    counted.current = null;
  }, [o.mode, o.variant, o.human, o.difficulty]);

  useEffect(() => {
    if (!o.enabled || outcome.status === 'playing' || counted.current === game) return;
    counted.current = game;
    setScore((s) =>
      outcome.status === 'won' ? {...s, [outcome.winner]: s[outcome.winner] + 1} : {...s, draws: s.draws + 1}
    );
    onEnd.current(outcome, o.human);
  }, [game, outcome, o.enabled, o.human]);

  const aiTurn = o.mode === 'ai' && o.enabled && outcome.status === 'playing' && game.turn !== o.human;
  useEffect(() => {
    if (!aiTurn) return;
    const timer = setTimeout(
      () => {
        const move = chooseMove(game, o.difficulty);
        if (move >= 0) setGame((g) => (g === game ? applyMove(g, move) : g));
      },
      o.difficulty === 'casual' ? 350 : 550
    );
    return () => clearTimeout(timer);
  }, [aiTurn, game, o.difficulty]);

  const play = useCallback(
    (index: number): boolean => {
      if (!o.enabled || outcome.status !== 'playing' || !isLegal(game, index)) return false;
      if (o.mode === 'ai' && game.turn !== o.human) return false;
      setGame(applyMove(game, index));
      return true;
    },
    [game, outcome.status, o.enabled, o.mode, o.human]
  );

  const nextRound = useCallback(() => {
    const s = other(starter);
    setStarter(s);
    setGame(newGame(o.variant, s));
  }, [starter, o.variant]);

  const restart = useCallback(() => setGame(newGame(o.variant, starter)), [o.variant, starter]);

  return {game, outcome, score, aiTurn, play, nextRound, restart};
}
