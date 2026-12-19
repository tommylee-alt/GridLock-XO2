import {useState} from 'react';
import type {PublicProfile, Variant} from '../shared/protocol';
import {shareBase} from '../lib/config';
import type {Identity} from '../lib/state';
import type {Online} from '../lib/useOnline';
import {Button, inputClass} from './ui';

interface Props {
  identity: Identity | null;
  profile: PublicProfile | null;
  online: Online;
  variant: Variant;
  onCreateProfile: () => void;
}

export function Lobby({identity, profile, online, variant, onCreateProfile}: Props) {
  const [target, setTarget] = useState('');
  const [copied, setCopied] = useState<'id' | 'link' | null>(null);

  if (!identity) {
    return (
      <section className="flex flex-col items-center gap-4 rounded-3xl bg-surface p-6 text-center">
        <h2 className="font-display text-2xl font-bold">Play ranked online</h2>
        <p className="text-muted">Pick a name to get your player ID, join the leaderboard, and challenge friends.</p>
        <Button variant="primary" onClick={onCreateProfile}>
          Choose a name
        </Button>
      </section>
    );
  }

  const link = `${shareBase()}/?challenge=${identity.playerId}`;
  const copy = async (what: 'id' | 'link') => {
    try {
      if (what === 'link' && navigator.share) {
        await navigator.share({title: 'Gridlock XO', text: `Play me on Gridlock XO (${identity.playerId})`, url: link});
      } else {
        await navigator.clipboard.writeText(what === 'id' ? identity.playerId : link);
        setCopied(what);
        setTimeout(() => setCopied(null), 1800);
      }
    } catch {
      /* user cancelled share or clipboard blocked */
    }
  };

  const ready = online.status === 'ready';
  const statusText =
    online.status === 'ready'
      ? `${online.online} online`
      : online.status === 'replaced'
        ? 'Opened on another device'
        : online.status === 'error'
          ? 'Connection error'
          : 'Connecting…';

  return (
    <section className="flex flex-col gap-4">
      <div className="rounded-3xl bg-surface p-5">
        <div className="flex items-baseline justify-between">
          <p className="font-display text-xl font-bold">{identity.username}</p>
          <p className={`text-sm font-semibold ${ready ? 'text-good' : 'text-muted'}`}>{statusText}</p>
        </div>
        <p className="mt-1 text-sm text-muted">
          Player ID <span className="font-mono font-semibold text-ink">{identity.playerId}</span>
          {profile && (
            <>
              {' · '}Rank <span className="font-semibold text-ink">{profile.rankScore}</span>
              {' · '}
              {profile.wins}W {profile.losses}L {profile.draws}D
            </>
          )}
        </p>
        <div className="mt-3 flex gap-2">
          <Button className="flex-1 !min-h-10 text-sm" onClick={() => copy('id')}>
            {copied === 'id' ? 'Copied' : 'Copy ID'}
          </Button>
          <Button className="flex-1 !min-h-10 text-sm" onClick={() => copy('link')}>
            {copied === 'link' ? 'Link copied' : 'Share invite link'}
          </Button>
        </div>
        {online.status === 'replaced' && (
          <Button variant="primary" className="mt-3 w-full" onClick={online.reconnect}>
            Reconnect here
          </Button>
        )}
      </div>

      {online.incoming && (
        <div className="rounded-3xl border-2 border-accent bg-surface p-5" role="alert">
          <p className="font-display text-lg font-bold">{online.incoming.fromName} challenges you</p>
          <p className="text-sm text-muted">{online.incoming.variant === 'bolt' ? 'Bolt' : 'Classic'} · {online.incoming.fromId}</p>
          <div className="mt-3 flex gap-3">
            <Button className="flex-1" onClick={() => online.respond(online.incoming!.fromId, false)}>
              Decline
            </Button>
            <Button variant="primary" className="flex-1" onClick={() => online.respond(online.incoming!.fromId, true)}>
              Accept
            </Button>
          </div>
        </div>
      )}

      <div className="rounded-3xl bg-surface p-5">
        <h2 className="font-display text-lg font-bold">Quick match</h2>
        <p className="mb-3 text-sm text-muted">Get paired with the next player looking for a {variant} game.</p>
        {online.queueing ? (
          <Button className="w-full" onClick={online.cancelQueue}>
            Searching… tap to cancel
          </Button>
        ) : (
          <Button variant="primary" className="w-full" disabled={!ready || online.outgoing !== null} onClick={() => online.findMatch(variant)}>
            Find an opponent
          </Button>
        )}
      </div>

      <form
        className="rounded-3xl bg-surface p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (target.trim()) online.invite(target.trim(), variant);
        }}
      >
        <h2 className="font-display text-lg font-bold">Challenge a friend</h2>
        <p className="mb-3 text-sm text-muted">Enter their player ID. They must be online.</p>
        <div className="flex gap-2">
          <input
            className={`${inputClass} font-mono uppercase`}
            placeholder="XO-4K7M"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            maxLength={7}
            autoCapitalize="characters"
            autoCorrect="off"
            aria-label="Friend's player ID"
          />
          {online.outgoing ? (
            <Button onClick={online.cancelInvite}>Cancel</Button>
          ) : (
            <Button variant="primary" type="submit" disabled={!ready || !target.trim()}>
              Invite
            </Button>
          )}
        </div>
        {online.outgoing && <p className="mt-2 text-sm text-muted">Waiting for {online.outgoing.targetName} to accept…</p>}
      </form>
    </section>
  );
}
