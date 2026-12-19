import {useEffect, useState} from 'react';
import type {PublicProfile} from '../shared/protocol';
import {api, errorMessage} from '../lib/api';
import {serverAvailable} from '../lib/config';
import {BOARD_THEMES, randomToken, type Identity, type Settings, type SoloStats} from '../lib/state';
import {OMark, XMark} from './Board';
import {Button, Field, inputClass, Segmented, Sheet} from './ui';

export function LeaderboardSheet({me, onClose}: {me: string | null; onClose: () => void}) {
  const [rows, setRows] = useState<PublicProfile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .leaderboard()
      .then((r) => alive && setRows(r.players))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [tick]);

  return (
    <Sheet title="Leaderboard" onClose={onClose}>
      {error && (
        <div className="text-center">
          <p className="mb-3 text-bad">{error}</p>
          <Button onClick={() => setTick((t) => t + 1)}>Try again</Button>
        </div>
      )}
      {!error && rows === null && <p className="text-center text-muted">Loading…</p>}
      {rows && rows.length === 0 && (
        <p className="text-center text-muted">No ranked games yet. Win an online match to claim the top spot.</p>
      )}
      {rows && rows.length > 0 && (
        <ol className="flex flex-col gap-1.5">
          {rows.map((p, i) => (
            <li
              key={p.playerId}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${p.playerId === me ? 'bg-accent text-on-accent' : 'bg-surface-2'}`}
            >
              <span className="w-6 text-right font-display font-bold tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{p.username}</span>
                <span className="block text-xs opacity-75">
                  {p.wins}W {p.losses}L {p.draws}D · best streak {p.bestStreak}
                </span>
              </span>
              <span className="font-display text-lg font-bold tabular-nums">{p.rankScore}</span>
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

export function ProfileSheet({
  identity,
  lost,
  onSaved,
  onClose,
}: {
  identity: Identity | null;
  lost: boolean;
  onSaved: (i: Identity) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(identity?.username ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (identity) {
        const r = await api.rename(identity, name);
        onSaved({...identity, username: r.username});
      } else {
        const token = randomToken();
        const r = await api.register(name, token);
        onSaved({playerId: r.playerId, username: r.username, token});
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={identity ? 'Your profile' : 'Choose a name'} onClose={onClose}>
      {!serverAvailable() ? (
        <p className="text-muted">Online play isn't configured in this build. Solo and pass-and-play still work.</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {lost && <p className="rounded-xl bg-surface-2 p-3 text-sm">Your saved profile wasn't found on the server. Create it again to keep playing online.</p>}
          <Field label="Display name">
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={16}
              autoComplete="off"
              placeholder="e.g. Tommy"
            />
          </Field>
          {identity && (
            <p className="text-sm text-muted">
              Player ID <span className="font-mono font-semibold text-ink">{identity.playerId}</span>. Friends use it to challenge you.
            </p>
          )}
          {error && <p className="text-sm text-bad">{error}</p>}
          <Button variant="primary" type="submit" disabled={busy || name.trim().length < 2}>
            {busy ? 'Saving…' : identity ? 'Save name' : 'Create player'}
          </Button>
        </form>
      )}
    </Sheet>
  );
}

export function SettingsSheet({
  settings,
  patch,
  stats,
  identity,
  onResetStats,
  onProfile,
  onFeedback,
  onClose,
}: {
  settings: Settings;
  patch: (p: Partial<Settings>) => void;
  stats: SoloStats;
  identity: Identity | null;
  onResetStats: () => void;
  onProfile: () => void;
  onFeedback: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="flex flex-col gap-5">
        <Field label="Appearance">
          <Segmented
            label="Appearance"
            value={settings.theme}
            onChange={(theme) => patch({theme})}
            options={[
              {value: 'system', label: 'System'},
              {value: 'light', label: 'Light'},
              {value: 'dark', label: 'Dark'},
            ]}
          />
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-muted">Board colours</span>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Board colours">
            {BOARD_THEMES.map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={settings.board === t}
                aria-label={t}
                data-board={t}
                onClick={() => patch({board: t})}
                className={`flex h-16 items-center justify-center gap-1.5 rounded-xl bg-cell ${settings.board === t ? 'outline-2 outline-offset-2 outline-accent' : 'border border-line'}`}
              >
                <span className="h-6 w-6 text-x"><XMark /></span>
                <span className="h-6 w-6 text-o"><OMark /></span>
              </button>
            ))}
          </div>
        </div>
        <Field label="Play as (solo)">
          <Segmented
            label="Play as"
            value={settings.human}
            onChange={(human) => patch({human})}
            options={[
              {value: 'X', label: 'X (moves first)'},
              {value: 'O', label: 'O'},
            ]}
          />
        </Field>
        <label className="flex min-h-11 items-center justify-between">
          <span className="font-semibold">Vibrate on moves</span>
          <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={settings.haptics} onChange={(e) => patch({haptics: e.target.checked})} />
        </label>
        <div className="flex gap-3">
          <Button className="flex-1" onClick={onProfile}>{identity ? 'Profile' : 'Create profile'}</Button>
          <Button className="flex-1" onClick={onFeedback} disabled={!identity}>Send feedback</Button>
        </div>
        <div className="flex items-center justify-between border-t border-line pt-4 text-sm text-muted">
          <span>Solo record {stats.wins}–{stats.losses}–{stats.draws} · best streak {stats.best}</span>
          <button type="button" className="font-semibold underline" onClick={onResetStats}>Reset</button>
        </div>
        <p className="text-center text-xs text-muted">Gridlock XO v{__APP_VERSION__}</p>
      </div>
    </Sheet>
  );
}

export function FeedbackSheet({identity, onClose}: {identity: Identity; onClose: () => void}) {
  const [category, setCategory] = useState('general');
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('busy');
    setError(null);
    try {
      await api.feedback(identity, category, rating, message);
      setState('done');
    } catch (err) {
      setError(errorMessage(err));
      setState('idle');
    }
  };

  return (
    <Sheet title="Send feedback" onClose={onClose}>
      {state === 'done' ? (
        <div className="text-center">
          <p className="mb-4">Thanks, your feedback was sent.</p>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Topic">
            <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="general">General</option>
              <option value="gameplay">Gameplay</option>
              <option value="bug">Bug</option>
              <option value="feature">Feature idea</option>
              <option value="theme">Look and feel</option>
            </select>
          </Field>
          <Field label="Rating">
            <Segmented
              label="Rating"
              value={String(rating)}
              onChange={(v) => setRating(Number(v))}
              options={['1', '2', '3', '4', '5'].map((v) => ({value: v, label: v}))}
            />
          </Field>
          <Field label="Message">
            <textarea className={`${inputClass} min-h-28 py-2.5`} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} />
          </Field>
          {error && <p className="text-sm text-bad">{error}</p>}
          <Button variant="primary" type="submit" disabled={state === 'busy' || message.trim().length < 3}>
            {state === 'busy' ? 'Sending…' : 'Send'}
          </Button>
        </form>
      )}
    </Sheet>
  );
}
