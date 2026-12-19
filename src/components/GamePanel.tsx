import type {ReactNode} from 'react';
import {vanishingIndex} from '../game/logic';
import type {Cell, Line, Mark, Move, Variant} from '../shared/protocol';
import {Board} from './Board';
import {Button} from './ui';

interface Props {
  board: Cell[];
  history: Move[];
  turn: Mark;
  variant: Variant;
  line: Line | null;
  ended: boolean;
  canPlay: boolean;
  onPlay: (index: number) => void;
  status: string;
  tone?: 'neutral' | 'good' | 'bad';
  score: [string, number][]; // left, draws, right
  primary?: {label: string; onClick: () => void};
  secondary?: {label: string; onClick: () => void};
  children?: ReactNode;
}

export function GamePanel(p: Props) {
  const vanishing = p.ended ? null : vanishingIndex({board: p.board, history: p.history, turn: p.turn, variant: p.variant});
  const tone = p.tone === 'good' ? 'text-good' : p.tone === 'bad' ? 'text-bad' : 'text-ink';
  return (
    <section className="flex flex-col gap-5">
      <p role="status" aria-live="polite" className={`text-center font-display text-3xl font-bold tracking-tight ${tone}`}>
        {p.status}
      </p>
      <Board board={p.board} vanishing={vanishing} line={p.line} disabled={!p.canPlay} onPlay={p.onPlay} />
      {p.variant === 'bolt' && (
        <p className="text-center text-sm text-muted">Bolt: each player keeps 3 marks. Your oldest fades when you place a fourth.</p>
      )}
      <dl className="grid grid-cols-3 text-center">
        {p.score.map(([label, value]) => (
          <div key={label}>
            <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
            <dt className="truncate px-1 text-sm text-muted">{label}</dt>
          </div>
        ))}
      </dl>
      <div className="flex gap-3">
        {p.secondary && (
          <Button className="flex-1" onClick={p.secondary.onClick}>
            {p.secondary.label}
          </Button>
        )}
        {p.primary && (
          <Button variant="primary" className="flex-1" onClick={p.primary.onClick}>
            {p.primary.label}
          </Button>
        )}
      </div>
      {p.children}
    </section>
  );
}
