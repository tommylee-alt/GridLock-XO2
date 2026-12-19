import {useCallback, useEffect, useRef, useState} from 'react';
import type {ClientMsg, RoomState, ServerMsg, Variant} from '../shared/protocol';
import {wsUrl} from './config';
import type {Identity} from './state';

export interface Invite {
  fromId: string;
  fromName: string;
  variant: Variant;
  expiresAtMs: number;
}
export interface Outgoing {
  targetId: string;
  targetName: string;
  variant: Variant;
}
export interface RankUpdate {
  rankScore: number;
  delta: number;
  outcome: 'win' | 'loss' | 'draw';
}

export interface OnlineState {
  status: 'off' | 'connecting' | 'ready' | 'replaced' | 'error';
  online: number;
  room: RoomState | null;
  incoming: Invite | null;
  outgoing: Outgoing | null;
  queueing: Variant | null;
  opponentAway: boolean;
  rank: RankUpdate | null;
  toast: string | null;
  authFailed: boolean;
}

const INITIAL: OnlineState = {
  status: 'off',
  online: 0,
  room: null,
  incoming: null,
  outgoing: null,
  queueing: null,
  opponentAway: false,
  rank: null,
  toast: null,
  authFailed: false,
};

export function useOnline(identity: Identity | null) {
  const [state, setState] = useState<OnlineState>(INITIAL);
  const [nonce, setNonce] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);

  const patch = useCallback(
    (p: Partial<OnlineState> | ((s: OnlineState) => Partial<OnlineState>)) =>
      setState((s) => ({...s, ...(typeof p === 'function' ? p(s) : p)})),
    []
  );

  const send = useCallback((m: ClientMsg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
  }, []);

  const playerId = identity?.playerId;
  const token = identity?.token;

  useEffect(() => {
    if (!playerId || !token) {
      setState(INITIAL);
      return;
    }
    let stop = false;
    let retry = 0;
    let ws: WebSocket | null = null;
    let pingTimer: number | undefined;
    let retryTimer: number | undefined;

    const onMessage = (m: ServerMsg) => {
      switch (m.type) {
        case 'ready':
          retry = 0;
          patch({status: 'ready', online: m.online, authFailed: false});
          window.clearInterval(pingTimer);
          pingTimer = window.setInterval(() => ws?.send(JSON.stringify({type: 'ping'})), 25_000);
          break;
        case 'presence':
          patch({online: m.online});
          break;
        case 'error':
          if (m.code === 'auth_failed') {
            stop = true;
            patch({status: 'error', authFailed: true});
          } else {
            patch({toast: m.message});
          }
          break;
        case 'session:replaced':
          stop = true;
          patch({status: 'replaced', room: null, incoming: null, outgoing: null, queueing: null});
          break;
        case 'invite:incoming':
          patch({incoming: {fromId: m.fromId, fromName: m.fromName, variant: m.variant, expiresAtMs: m.expiresAtMs}});
          window.setTimeout(
            () => patch((s) => (s.incoming?.expiresAtMs === m.expiresAtMs ? {incoming: null} : {})),
            Math.max(0, m.expiresAtMs - Date.now())
          );
          break;
        case 'invite:sent':
          patch({outgoing: {targetId: m.targetId, targetName: m.targetName, variant: m.variant}});
          break;
        case 'invite:declined':
          patch({outgoing: null, toast: `${m.byName} declined your invite.`});
          break;
        case 'invite:cancelled':
          patch((s) => (s.incoming?.fromId === m.fromId ? {incoming: null} : {}));
          break;
        case 'queue:waiting':
          patch({queueing: m.variant});
          break;
        case 'match:state':
          patch((s) => ({
            room: m.room,
            incoming: null,
            outgoing: null,
            queueing: null,
            opponentAway: false,
            rank: m.room.phase === 'PLAYING' && m.room.history.length === 0 ? null : s.rank,
          }));
          break;
        case 'match:opponent_disconnected':
          patch({opponentAway: true});
          break;
        case 'match:opponent_back':
          patch({opponentAway: false});
          break;
        case 'match:ended':
          patch({room: null, opponentAway: false, toast: m.message});
          break;
        case 'rank':
          patch({rank: {rankScore: m.rankScore, delta: m.delta, outcome: m.outcome}});
          break;
        case 'notice':
          patch({toast: m.message});
          break;
        case 'pong':
          break;
      }
    };

    const connect = () => {
      patch({status: 'connecting'});
      const sock = new WebSocket(wsUrl());
      ws = sock;
      wsRef.current = sock;
      sock.onopen = () => sock.send(JSON.stringify({type: 'hello', playerId, token}));
      sock.onmessage = (ev) => {
        try {
          onMessage(JSON.parse(String(ev.data)) as ServerMsg);
        } catch {
          /* ignore malformed frames */
        }
      };
      sock.onclose = () => {
        window.clearInterval(pingTimer);
        if (wsRef.current === sock) wsRef.current = null;
        if (stop) return;
        patch({status: 'connecting', incoming: null, outgoing: null, queueing: null});
        retryTimer = window.setTimeout(connect, Math.min(15_000, 1000 * 2 ** retry++));
      };
    };
    connect();

    return () => {
      stop = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      ws?.close();
      wsRef.current = null;
    };
  }, [playerId, token, nonce, patch]);

  return {
    ...state,
    reconnect: () => setNonce((n) => n + 1),
    dismissToast: () => patch({toast: null}),
    invite: (targetId: string, variant: Variant) => send({type: 'invite:send', targetId, variant}),
    cancelInvite: () => {
      send({type: 'invite:cancel'});
      patch({outgoing: null});
    },
    respond: (fromId: string, accept: boolean) => {
      send({type: 'invite:respond', fromId, accept});
      patch({incoming: null});
    },
    findMatch: (variant: Variant) => send({type: 'queue:join', variant}),
    cancelQueue: () => {
      send({type: 'queue:leave'});
      patch({queueing: null});
    },
    move: (index: number) => send({type: 'match:move', index}),
    rematch: () => send({type: 'match:rematch'}),
    setVariant: (variant: Variant) => send({type: 'match:variant', variant}),
    leave: () => {
      send({type: 'match:leave'});
      patch({room: null, opponentAway: false});
    },
  };
}

export type Online = ReturnType<typeof useOnline>;
