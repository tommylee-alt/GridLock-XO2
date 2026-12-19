import type {Cell, Line} from '../shared/protocol';

export function XMark() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full" fill="none" stroke="currentColor" strokeWidth={13} strokeLinecap="round">
      <path className="mark-stroke" pathLength={1} d="M26 26L74 74" />
      <path className="mark-stroke" pathLength={1} d="M74 26L26 74" />
    </svg>
  );
}

export function OMark() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full" fill="none" stroke="currentColor" strokeWidth={13} strokeLinecap="round">
      <circle className="mark-stroke" pathLength={1} cx="50" cy="50" r="27" />
    </svg>
  );
}

const centre = (i: number) => ({x: ((i % 3) + 0.5) * (100 / 3), y: (Math.floor(i / 3) + 0.5) * (100 / 3)});
const name = (i: number) => `row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}`;

interface Props {
  board: Cell[];
  /** Index of the mark that disappears on the next move (Bolt). */
  vanishing: number | null;
  line: Line | null;
  disabled: boolean;
  onPlay: (index: number) => void;
}

export function Board({board, vanishing, line, disabled, onPlay}: Props) {
  const a = line ? centre(line[0]) : null;
  const c = line ? centre(line[2]) : null;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[26rem] rounded-[2rem] bg-grid p-2.5">
      <div className="grid h-full grid-cols-3 gap-2.5">
        {board.map((cell, i) => {
          const dim = line !== null && !line.includes(i);
          const empty = cell === null;
          return (
            <button
              key={i}
              type="button"
              disabled={disabled || !empty}
              onClick={() => onPlay(i)}
              aria-label={`${name(i)}, ${cell ?? 'empty'}${i === vanishing ? ', fades on your next move' : ''}`}
              className={`flex items-center justify-center rounded-2xl bg-cell p-[18%] transition-colors ${
                empty && !disabled ? 'hover:bg-cell-hover active:bg-cell-hover' : ''
              } ${dim ? 'opacity-45' : ''}`}
            >
              {cell && (
                <span className={`block h-full w-full ${cell === 'X' ? 'text-x' : 'text-o'} ${i === vanishing ? 'is-vanishing' : ''}`}>
                  {cell === 'X' ? <XMark /> : <OMark />}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {a && c && (
        <svg className="pointer-events-none absolute inset-2.5 h-[calc(100%-1.25rem)] w-[calc(100%-1.25rem)]" viewBox="0 0 100 100" aria-hidden="true">
          <line className="win-stroke" pathLength={1} x1={a.x} y1={a.y} x2={c.x} y2={c.y} stroke="var(--accent)" strokeWidth={4.5} strokeLinecap="round" />
        </svg>
      )}
    </div>
  );
}
