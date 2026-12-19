import {useCallback, useEffect, useRef, useState} from 'react';
import {DIFFICULTIES, type Difficulty} from './game/ai';
import {other, type Outcome} from './game/logic';
import {GamePanel} from './components/GamePanel';
import {Lobby} from './components/Lobby';
import {FeedbackSheet, LeaderboardSheet, ProfileSheet, SettingsSheet} from './components/Sheets';
import {GearIcon, Segmented, TrophyIcon} from './components/ui';
import {api, ApiError} from './lib/api';
import {serverAvailable} from './lib/config';
import {useIdentity, useSettings, useSoloStats} from './lib/state';
import {useLocalGame} from './lib/useLocalGame';
import {useOnline} from './lib/useOnline';
import type {Mark, PublicProfile, Variant} from './shared/protocol';

type Mode = 'ai' | 'local' | 'online';
type SheetName = 'leaderboard' | 'settings' | 'profile' | 'feedback' | null;

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function App() {
  const [settings, patchSettings] = useSettings();
  const [identity, setIdentity] = useIdentity();
  const [stats, recordSolo, resetStats] = useSoloStats();
  const [mode, setMode] = useState<Mode>('ai');
  const [sheet, setSheet] = useState<SheetName>(null);
  const [lost, setLost] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const online = useOnline(identity);

  const buzz = useCallback(() => {
    if (settings.haptics) navigator.vibrate?.(12);
  }, [settings.haptics]);

  const onRoundEnd = useCallback(
    (o: Outcome, human: Mark) => {
      if (mode !== 'ai') return;
      recordSolo(o.status === 'draw' ? 'draw' : o.status === 'won' && o.winner === human ? 'win' : 'loss');
    },
    [mode, recordSolo]
  );

  const local = useLocalGame({
    mode: mode === 'local' ? 'local' : 'ai',
    enabled: mode !== 'online',
    variant: settings.variant,
    human: settings.human,
    difficulty: settings.difficulty,
    onRoundEnd,
  });

  // Fetch the ranked profile; a 401 means the server no longer knows this player.
  useEffect(() => {
    if (!identity) {
      setProfile(null);
      return;
    }
    let alive = true;
    api
      .me(identity)
      .then((p) => alive && setProfile(p))
      .catch((e) => {
        if (alive && e instanceof ApiError && e.status === 401) {
          setIdentity(null);
          setLost(true);
          setSheet('profile');
        }
      });
    return () => {
      alive = false;
    };
  }, [identity, online.rank, setIdentity]);

  useEffect(() => {
    if (online.authFailed) {
      setIdentity(null);
      setLost(true);
      setSheet('profile');
    }
  }, [online.authFailed, setIdentity]);

  // ?challenge=XO-XXXX deep link: open the Online tab and invite once connected.
  const challenge = useRef<string | null>(new URLSearchParams(window.location.search).get('challenge'));
  useEffect(() => {
    if (challenge.current) {
      setMode('online');
      if (!identity) setSheet('profile');
    }
  }, [identity]);
  useEffect(() => {
    const target = challenge.current;
    if (target && identity && online.status === 'ready') {
      challenge.current = null;
      window.history.replaceState(null, '', window.location.pathname);
      if (target.toUpperCase() !== identity.playerId) online.invite(target, settings.variant);
    }
  }, [identity, online, settings.variant]);

  useEffect(() => {
    if (!online.toast) return;
    const t = setTimeout(online.dismissToast, 4500);
    return () => clearTimeout(t);
  }, [online.toast, online.dismissToast]);

  const play = (i: number) => {
    if (local.play(i)) buzz();
  };

  // ---------- solo / pass-and-play panel ----------
  const {game, outcome, score} = local;
  const ended = outcome.status !== 'playing';
  const humanWon = outcome.status === 'won' && outcome.winner === settings.human;
  let status: string;
  if (outcome.status === 'draw') status = "It's a draw";
  else if (outcome.status === 'won')
    status = mode === 'ai' ? (humanWon ? 'You win!' : 'AI wins') : `${outcome.winner} wins!`;
  else status = mode === 'ai' ? (local.aiTurn ? 'AI is thinking…' : 'Your move') : `${game.turn} to move`;
  const aiLabel = mode === 'ai';
  const leftMark: Mark = aiLabel ? settings.human : 'X';
  const rightMark = other(leftMark);

  // ---------- online panel ----------
  const room = online.room;
  const mySym: Mark | null = room && identity ? (room.players.X.id === identity.playerId ? 'X' : 'O') : null;

  return (
    <div className="stage mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 pb-8 pt-4">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-extrabold tracking-tight">
          Gridlock <span className="text-x">XO</span>
        </h1>
        <div className="flex gap-1">
          <button type="button" aria-label="Leaderboard" onClick={() => setSheet('leaderboard')} disabled={!serverAvailable()} className="grid h-11 w-11 place-items-center rounded-xl text-muted hover:text-ink disabled:opacity-40">
            <TrophyIcon />
          </button>
          <button type="button" aria-label="Settings" onClick={() => setSheet('settings')} className="grid h-11 w-11 place-items-center rounded-xl text-muted hover:text-ink">
            <GearIcon />
          </button>
        </div>
      </header>

      <Segmented
        label="Game mode"
        value={mode}
        onChange={(m) => setMode(m)}
        disabled={room !== null}
        options={[
          {value: 'ai', label: 'Solo'},
          {value: 'local', label: 'Pass & Play'},
          {value: 'online', label: 'Online'},
        ]}
      />

      {mode !== 'online' && (
        <>
          <GamePanel
            board={game.board}
            history={game.history}
            turn={game.turn}
            variant={settings.variant}
            line={outcome.status === 'won' ? outcome.line : null}
            ended={ended}
            canPlay={!ended && (mode === 'local' || game.turn === settings.human)}
            onPlay={play}
            status={status}
            tone={mode === 'ai' && ended ? (humanWon ? 'good' : outcome.status === 'won' ? 'bad' : 'neutral') : 'neutral'}
            score={[
              [aiLabel ? 'You' : 'X', score[leftMark]],
              ['Draws', score.draws],
              [aiLabel ? 'AI' : 'O', score[rightMark]],
            ]}
            primary={ended ? {label: 'Next round', onClick: local.nextRound} : undefined}
            secondary={!ended && game.history.length > 0 ? {label: 'Restart', onClick: local.restart} : undefined}
          />
          <VariantRow variant={settings.variant} onChange={(variant) => patchSettings({variant})} />
          {mode === 'ai' && (
            <Segmented
              label="AI difficulty"
              value={settings.difficulty}
              onChange={(difficulty: Difficulty) => patchSettings({difficulty})}
              options={DIFFICULTIES.map((d) => ({value: d, label: cap(d)}))}
            />
          )}
        </>
      )}

      {mode === 'online' && !room && (
        <>
          <VariantRow variant={settings.variant} onChange={(variant) => patchSettings({variant})} />
          <Lobby identity={identity} profile={profile} online={online} variant={settings.variant} onCreateProfile={() => setSheet('profile')} />
        </>
      )}

      {mode === 'online' && room && mySym && (
        <OnlineMatch online={online} room={room} mySym={mySym} onPlayBuzz={buzz} />
      )}

      {online.toast && (
        <button type="button" onClick={online.dismissToast} role="status" className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 mx-auto max-w-md rounded-2xl bg-ink px-4 py-3 text-left text-sm font-semibold text-bg shadow-xl">
          {online.toast}
        </button>
      )}

      {sheet === 'leaderboard' && <LeaderboardSheet me={identity?.playerId ?? null} onClose={() => setSheet(null)} />}
      {sheet === 'profile' && (
        <ProfileSheet
          identity={identity}
          lost={lost}
          onSaved={(i) => {
            setIdentity(i);
            setLost(false);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'feedback' && identity && <FeedbackSheet identity={identity} onClose={() => setSheet(null)} />}
      {sheet === 'settings' && (
        <SettingsSheet
          settings={settings}
          patch={patchSettings}
          stats={stats}
          identity={identity}
          onResetStats={resetStats}
          onProfile={() => setSheet('profile')}
          onFeedback={() => setSheet('feedback')}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

function VariantRow({variant, onChange, disabled}: {variant: Variant; onChange: (v: Variant) => void; disabled?: boolean}) {
  return (
    <Segmented
      label="Variant"
      value={variant}
      disabled={disabled}
      onChange={onChange}
      options={[
        {value: 'classic', label: 'Classic'},
        {value: 'bolt', label: 'Bolt'},
      ]}
    />
  );
}

function OnlineMatch({online, room, mySym, onPlayBuzz}: {online: ReturnType<typeof useOnline>; room: NonNullable<ReturnType<typeof useOnline>['room']>; mySym: Mark; onPlayBuzz: () => void}) {
  const opp = room.players[other(mySym)];
  const ended = room.phase === 'ROUND_END';
  const myTurn = !ended && room.turn === mySym;
  let status: string;
  let tone: 'neutral' | 'good' | 'bad' = 'neutral';
  if (ended) {
    if (room.draw) status = "It's a draw";
    else if (room.winner === mySym) (status = 'You win!'), (tone = 'good');
    else (status = `${opp.name} wins`), (tone = 'bad');
  } else if (online.opponentAway) status = `${opp.name} lost connection…`;
  else status = myTurn ? 'Your move' : `${opp.name} is moving`;

  return (
    <>
      <GamePanel
        board={room.board}
        history={room.history}
        turn={room.turn}
        variant={room.variant}
        line={room.line}
        ended={ended}
        canPlay={myTurn}
        onPlay={(i) => {
          onPlayBuzz();
          online.move(i);
        }}
        status={status}
        tone={tone}
        score={[
          ['You', room.score[mySym]],
          ['Draws', room.score.draws],
          [opp.name, room.score[other(mySym)]],
        ]}
        primary={ended ? {label: 'Rematch', onClick: online.rematch} : undefined}
        secondary={{label: ended || room.history.length < 2 ? 'Leave' : 'Forfeit round', onClick: online.leave}}
      >
        {ended && online.rank && (
          <p className="text-center text-sm font-semibold text-muted">
            Rank {online.rank.rankScore} ({online.rank.delta >= 0 ? '+' : ''}
            {online.rank.delta})
          </p>
        )}
      </GamePanel>
      {(ended || room.history.length === 0) && (
        <VariantRow variant={room.variant} onChange={online.setVariant} />
      )}
    </>
  );
}
