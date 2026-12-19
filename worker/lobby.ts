import {applyMove, evaluate, isLegal, newGame, other, type GameState} from '../src/game/logic';
import type {ClientMsg, Line, Mark, PlayerRef, RoomState, ServerMsg, Variant} from '../src/shared/protocol';
import type {Env} from './env';
import {normalizeId, PLAYER_ID_RE, safeEqual, sha256Hex, TOKEN_RE} from './util';

const INVITE_TTL_MS = 120_000;
const GRACE_MS = 30_000;
const IDLE_MS = 75_000;
const PAIR_LIMIT = 8; // ranked rounds per pair of players per hour
const OPEN = 1;

interface Conn {
  ws: WebSocket;
  id: string;
  name: string;
  seen: number;
}

interface Room {
  id: string;
  variant: Variant;
  game: GameState;
  starter: Mark;
  phase: 'PLAYING' | 'ROUND_END';
  winner: Mark | null;
  line: Line | null;
  draw: boolean;
  players: Record<Mark, PlayerRef>;
  score: {X: number; O: number; draws: number};
  recorded: boolean;
  grace: Partial<Record<Mark, ReturnType<typeof setTimeout>>>;
}

interface Invite {
  fromId: string;
  variant: Variant;
  expiresAtMs: number;
}

const isVariant = (v: unknown): v is Variant => v === 'classic' || v === 'bolt';
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Single global lobby: presence, invites, quick-match queue and live rooms.
 * Rooms are authoritative here: moves are validated server-side and ranked
 * results are written to D1 only from this class.
 */
export class Lobby implements DurableObject {
  private conns = new Map<string, Conn>();
  private rooms = new Map<string, Room>();
  private playerRoom = new Map<string, string>();
  private invites = new Map<string, Invite>(); // targetId -> invite
  private queue: {id: string; variant: Variant}[] = [];
  private pairLog = new Map<string, number[]>();
  private sweeper: ReturnType<typeof setInterval> | null = null;

  constructor(
    _state: DurableObjectState,
    private env: Env
  ) {}

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', {status: 426});
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.accept(server);
    return new Response(null, {status: 101, webSocket: client});
  }

  // ---------- socket plumbing ----------

  private accept(ws: WebSocket) {
    ws.accept();
    let conn: Conn | null = null;
    let authing = false;
    let windowStart = Date.now();
    let count = 0;
    const helloTimer = setTimeout(() => {
      if (!conn) ws.close(1008, 'hello timeout');
    }, 10_000);

    ws.addEventListener('message', (ev: MessageEvent) => {
      const now = Date.now();
      if (now - windowStart > 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > 20) return; // flood protection
      if (typeof ev.data !== 'string' || ev.data.length > 2048) return;
      let msg: ClientMsg;
      try {
        msg = JSON.parse(ev.data) as ClientMsg;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'hello') {
        if (authing || conn) return;
        authing = true;
        void this.hello(ws, msg).then((c) => {
          conn = c;
          authing = false;
          if (c) clearTimeout(helloTimer);
        });
        return;
      }
      if (!conn) return;
      conn.seen = now;
      this.handle(conn, msg);
    });

    ws.addEventListener('close', () => {
      clearTimeout(helloTimer);
      if (conn) this.drop(conn, ws);
    });
  }

  private send(ws: WebSocket | undefined, msg: ServerMsg) {
    if (ws && ws.readyState === OPEN) ws.send(JSON.stringify(msg));
  }

  private sendTo(id: string, msg: ServerMsg) {
    this.send(this.conns.get(id)?.ws, msg);
  }

  private broadcastPresence() {
    const msg: ServerMsg = {type: 'presence', online: this.conns.size};
    for (const c of this.conns.values()) this.send(c.ws, msg);
  }

  private async hello(ws: WebSocket, msg: Extract<ClientMsg, {type: 'hello'}>): Promise<Conn | null> {
    const reject = () => {
      this.send(ws, {type: 'error', code: 'auth_failed', message: 'Your player profile could not be verified.'});
      ws.close(1008, 'auth');
      return null;
    };
    if (
      typeof msg.playerId !== 'string' ||
      !PLAYER_ID_RE.test(msg.playerId) ||
      typeof msg.token !== 'string' ||
      !TOKEN_RE.test(msg.token)
    ) {
      return reject();
    }
    const row = await this.env.DB.prepare('SELECT username, token_hash FROM players WHERE player_id = ?1')
      .bind(msg.playerId)
      .first<{username: string; token_hash: string}>();
    if (!row || !safeEqual(row.token_hash, await sha256Hex(msg.token))) return reject();
    if (ws.readyState !== OPEN) return null;

    const old = this.conns.get(msg.playerId);
    if (old) {
      this.conns.delete(msg.playerId);
      this.send(old.ws, {type: 'session:replaced'});
      try {
        old.ws.close(1000, 'replaced');
      } catch {
        /* already closed */
      }
    }

    const conn: Conn = {ws, id: msg.playerId, name: row.username, seen: Date.now()};
    this.conns.set(conn.id, conn);
    this.send(ws, {type: 'ready', playerId: conn.id, name: conn.name, online: this.conns.size});
    this.broadcastPresence();
    this.ensureSweeper();

    const room = this.roomOf(conn.id);
    if (room) {
      const sym = this.symbolOf(room, conn.id);
      if (sym) {
        const timer = room.grace[sym];
        if (timer) clearTimeout(timer);
        delete room.grace[sym];
        this.send(ws, {type: 'match:state', room: this.toState(room)});
        this.sendTo(room.players[other(sym)].id, {type: 'match:opponent_back'});
      }
    }
    return conn;
  }

  private drop(conn: Conn, ws: WebSocket) {
    if (this.conns.get(conn.id)?.ws !== ws) return; // replaced by a newer session
    this.conns.delete(conn.id);
    this.queue = this.queue.filter((q) => q.id !== conn.id);
    this.cancelOutgoing(conn.id);
    this.invites.delete(conn.id);

    const room = this.roomOf(conn.id);
    if (room) {
      const sym = this.symbolOf(room, conn.id);
      if (sym && room.phase === 'PLAYING' && room.game.history.length >= 2) {
        this.sendTo(room.players[other(sym)].id, {type: 'match:opponent_disconnected', graceMs: GRACE_MS});
        room.grace[sym] = setTimeout(() => void this.forfeit(room, sym), GRACE_MS);
      } else {
        this.dissolve(room, conn.id, `${conn.name} disconnected.`);
      }
    }
    this.broadcastPresence();
  }

  private ensureSweeper() {
    if (this.sweeper) return;
    this.sweeper = setInterval(() => {
      const now = Date.now();
      for (const [target, inv] of this.invites) if (inv.expiresAtMs <= now) this.invites.delete(target);
      for (const [key, log] of this.pairLog) {
        const fresh = log.filter((t) => now - t < 3_600_000);
        if (fresh.length) this.pairLog.set(key, fresh);
        else this.pairLog.delete(key);
      }
      for (const c of this.conns.values()) if (now - c.seen > IDLE_MS) c.ws.close(1001, 'idle');
      if (this.conns.size === 0 && this.sweeper) {
        clearInterval(this.sweeper);
        this.sweeper = null;
      }
    }, 20_000);
  }

  // ---------- message handling ----------

  private handle(conn: Conn, msg: ClientMsg) {
    switch (msg.type) {
      case 'ping':
        return this.send(conn.ws, {type: 'pong'});
      case 'invite:send':
        return this.onInviteSend(conn, msg);
      case 'invite:cancel':
        return this.cancelOutgoing(conn.id);
      case 'invite:respond':
        return this.onInviteRespond(conn, msg);
      case 'queue:join':
        return this.onQueueJoin(conn, msg.variant);
      case 'queue:leave':
        this.queue = this.queue.filter((q) => q.id !== conn.id);
        return;
      case 'match:move':
        return this.onMove(conn, msg.index);
      case 'match:rematch':
        return this.onRematch(conn);
      case 'match:variant':
        return this.onVariant(conn, msg.variant);
      case 'match:leave':
        return this.onLeave(conn);
    }
  }

  private err(conn: Conn, code: string, message: string) {
    this.send(conn.ws, {type: 'error', code, message});
  }

  private onInviteSend(conn: Conn, msg: Extract<ClientMsg, {type: 'invite:send'}>) {
    const targetId = normalizeId(msg.targetId);
    const variant: Variant = isVariant(msg.variant) ? msg.variant : 'classic';
    if (!targetId) return this.err(conn, 'bad_id', 'Enter a valid player ID, like XO-4K7M.');
    if (targetId === conn.id) return this.err(conn, 'self', 'You cannot invite yourself.');
    if (this.playerRoom.has(conn.id)) return this.err(conn, 'busy', 'Finish or leave your current match first.');
    const target = this.conns.get(targetId);
    if (!target) return this.err(conn, 'offline', `${targetId} is not online right now.`);
    if (this.playerRoom.has(targetId)) return this.err(conn, 'busy', `${target.name} is in another match.`);

    this.queue = this.queue.filter((q) => q.id !== conn.id);
    this.cancelOutgoing(conn.id);
    const expiresAtMs = Date.now() + INVITE_TTL_MS;
    this.invites.set(targetId, {fromId: conn.id, variant, expiresAtMs});
    this.send(conn.ws, {type: 'invite:sent', targetId, targetName: target.name, variant, expiresAtMs});
    this.send(target.ws, {type: 'invite:incoming', fromId: conn.id, fromName: conn.name, variant, expiresAtMs});
  }

  private cancelOutgoing(fromId: string) {
    for (const [target, inv] of this.invites) {
      if (inv.fromId === fromId) {
        this.invites.delete(target);
        this.sendTo(target, {type: 'invite:cancelled', fromId});
      }
    }
  }

  private onInviteRespond(conn: Conn, msg: Extract<ClientMsg, {type: 'invite:respond'}>) {
    const fromId = normalizeId(msg.fromId);
    const inv = this.invites.get(conn.id);
    if (!inv || inv.fromId !== fromId || inv.expiresAtMs < Date.now()) {
      this.invites.delete(conn.id);
      return this.err(conn, 'invite_gone', 'That invite is no longer active.');
    }
    this.invites.delete(conn.id);
    const challenger = this.conns.get(fromId);
    if (!challenger) return this.err(conn, 'offline', 'That player went offline.');
    if (!msg.accept) {
      return this.send(challenger.ws, {type: 'invite:declined', byId: conn.id, byName: conn.name});
    }
    if (this.playerRoom.has(conn.id) || this.playerRoom.has(fromId)) {
      return this.err(conn, 'busy', 'One of you is already in a match.');
    }
    this.createRoom(challenger, conn, inv.variant);
  }

  private onQueueJoin(conn: Conn, variantRaw: Variant) {
    const variant: Variant = isVariant(variantRaw) ? variantRaw : 'classic';
    if (this.playerRoom.has(conn.id)) return this.err(conn, 'busy', 'Finish or leave your current match first.');
    this.queue = this.queue.filter((q) => q.id !== conn.id);
    const idx = this.queue.findIndex((q) => q.variant === variant && this.conns.has(q.id) && !this.playerRoom.has(q.id));
    if (idx >= 0) {
      const [mate] = this.queue.splice(idx, 1);
      const first = this.conns.get(mate.id)!;
      return this.createRoom(first, conn, variant);
    }
    this.queue.push({id: conn.id, variant});
    this.send(conn.ws, {type: 'queue:waiting', variant});
  }

  // ---------- rooms ----------

  private roomOf(id: string): Room | undefined {
    const roomId = this.playerRoom.get(id);
    return roomId ? this.rooms.get(roomId) : undefined;
  }

  private symbolOf(room: Room, id: string): Mark | null {
    return room.players.X.id === id ? 'X' : room.players.O.id === id ? 'O' : null;
  }

  private toState(room: Room): RoomState {
    return {
      roomId: room.id,
      variant: room.variant,
      board: room.game.board,
      history: room.game.history,
      turn: room.game.turn,
      starter: room.starter,
      phase: room.phase,
      winner: room.winner,
      line: room.line,
      draw: room.draw,
      players: room.players,
      score: room.score,
    };
  }

  private broadcast(room: Room) {
    const msg: ServerMsg = {type: 'match:state', room: this.toState(room)};
    this.sendTo(room.players.X.id, msg);
    this.sendTo(room.players.O.id, msg);
  }

  private createRoom(x: Conn, o: Conn, variant: Variant) {
    for (const c of [x, o]) {
      this.queue = this.queue.filter((q) => q.id !== c.id);
      this.invites.delete(c.id);
      this.cancelOutgoing(c.id);
    }
    const room: Room = {
      id: crypto.randomUUID(),
      variant,
      game: newGame(variant, 'X'),
      starter: 'X',
      phase: 'PLAYING',
      winner: null,
      line: null,
      draw: false,
      players: {X: {id: x.id, name: x.name}, O: {id: o.id, name: o.name}},
      score: {X: 0, O: 0, draws: 0},
      recorded: false,
      grace: {},
    };
    this.rooms.set(room.id, room);
    this.playerRoom.set(x.id, room.id);
    this.playerRoom.set(o.id, room.id);
    this.broadcast(room);
  }

  private deleteRoom(room: Room) {
    for (const t of Object.values(room.grace)) clearTimeout(t);
    room.grace = {};
    this.rooms.delete(room.id);
    for (const p of [room.players.X.id, room.players.O.id]) {
      if (this.playerRoom.get(p) === room.id) this.playerRoom.delete(p);
    }
  }

  private dissolve(room: Room, leaverId: string, message: string) {
    const sym = this.symbolOf(room, leaverId);
    if (sym) this.sendTo(room.players[other(sym)].id, {type: 'match:ended', reason: 'opponent_left', message});
    this.deleteRoom(room);
  }

  private resetRound(room: Room, variant: Variant, starter: Mark) {
    room.variant = variant;
    room.starter = starter;
    room.game = newGame(variant, starter);
    room.phase = 'PLAYING';
    room.winner = null;
    room.line = null;
    room.draw = false;
    room.recorded = false;
  }

  private onMove(conn: Conn, index: unknown) {
    const room = this.roomOf(conn.id);
    if (!room || room.phase !== 'PLAYING') return;
    const sym = this.symbolOf(room, conn.id);
    if (!sym || room.game.turn !== sym) return;
    if (typeof index !== 'number' || !isLegal(room.game, index)) return;

    room.game = applyMove(room.game, index);
    const out = evaluate(room.game);
    if (out.status === 'won') {
      room.phase = 'ROUND_END';
      room.winner = out.winner;
      room.line = out.line;
      room.score[out.winner]++;
    } else if (out.status === 'draw') {
      room.phase = 'ROUND_END';
      room.draw = true;
      room.score.draws++;
    }
    this.broadcast(room);
    if (room.phase === 'ROUND_END') void this.record(room, room.draw ? 'draw' : room.winner!);
  }

  private onRematch(conn: Conn) {
    const room = this.roomOf(conn.id);
    if (!room || room.phase !== 'ROUND_END') return;
    this.resetRound(room, room.variant, other(room.starter));
    this.broadcast(room);
  }

  private onVariant(conn: Conn, variant: Variant) {
    const room = this.roomOf(conn.id);
    if (!room || !isVariant(variant) || variant === room.variant) return;
    if (room.phase === 'PLAYING' && room.game.history.length > 0) return; // no mid-round changes
    this.resetRound(room, variant, 'X');
    this.broadcast(room);
  }

  private onLeave(conn: Conn) {
    const room = this.roomOf(conn.id);
    if (!room) return;
    const sym = this.symbolOf(room, conn.id);
    if (sym && room.phase === 'PLAYING' && room.game.history.length >= 2) {
      void this.forfeit(room, sym);
    } else {
      this.dissolve(room, conn.id, `${conn.name} left the match.`);
    }
  }

  private async forfeit(room: Room, loser: Mark) {
    if (!this.rooms.has(room.id)) return;
    const winner = other(loser);
    for (const t of Object.values(room.grace)) clearTimeout(t);
    room.grace = {};
    room.phase = 'ROUND_END';
    room.winner = winner;
    room.score[winner]++;
    await this.record(room, winner);
    this.sendTo(room.players[winner].id, {
      type: 'match:ended',
      reason: 'forfeit_win',
      message: `${room.players[loser].name} left the match. You win this round.`,
    });
    this.sendTo(room.players[loser].id, {
      type: 'match:ended',
      reason: 'forfeit_loss',
      message: 'You left a round in progress, so it counts as a loss.',
    });
    this.deleteRoom(room);
  }

  // ---------- ranking ----------

  private async record(room: Room, result: Mark | 'draw') {
    if (room.recorded) return;
    room.recorded = true;
    const x = room.players.X.id;
    const o = room.players.O.id;
    const key = [x, o].sort().join('|');
    const now = Date.now();
    const log = (this.pairLog.get(key) ?? []).filter((t) => now - t < 3_600_000);
    if (log.length >= PAIR_LIMIT) {
      const notice: ServerMsg = {
        type: 'notice',
        message: 'Rank not updated: too many rounds against the same opponent this hour.',
      };
      this.sendTo(x, notice);
      this.sendTo(o, notice);
      return;
    }
    log.push(now);
    this.pairLog.set(key, log);

    try {
      const {results} = await this.env.DB.prepare('SELECT player_id, rank_score FROM players WHERE player_id IN (?1, ?2)')
        .bind(x, o)
        .all<{player_id: string; rank_score: number}>();
      const rx = results.find((r) => r.player_id === x)?.rank_score ?? 1000;
      const ro = results.find((r) => r.player_id === o)?.rank_score ?? 1000;
      const sx = result === 'draw' ? 0.5 : result === 'X' ? 1 : 0;
      const ex = 1 / (1 + Math.pow(10, (ro - rx) / 400));
      const deltas: Record<Mark, number> = {
        X: clamp(Math.round(32 * (sx - ex)), -40, 50),
        O: clamp(Math.round(32 * (1 - sx - (1 - ex))), -40, 50),
      };

      const stmts: D1PreparedStatement[] = [];
      for (const sym of ['X', 'O'] as const) {
        const id = room.players[sym].id;
        const opp = room.players[other(sym)].id;
        const outcome = result === 'draw' ? 'draw' : result === sym ? 'win' : 'loss';
        const w = outcome === 'win' ? 1 : 0;
        const l = outcome === 'loss' ? 1 : 0;
        const d = outcome === 'draw' ? 1 : 0;
        stmts.push(
          this.env.DB.prepare(
            `UPDATE players SET
               rank_score = MAX(100, rank_score + ?2),
               wins = wins + ?3, losses = losses + ?4, draws = draws + ?5,
               matches = matches + 1,
               current_streak = CASE WHEN ?3 = 1 THEN current_streak + 1 ELSE 0 END,
               best_streak = MAX(best_streak, CASE WHEN ?3 = 1 THEN current_streak + 1 ELSE 0 END),
               updated_at = ?6
             WHERE player_id = ?1 RETURNING rank_score`
          ).bind(id, deltas[sym], w, l, d, now),
          this.env.DB.prepare(
            `INSERT INTO matches (player_id, opponent_id, variant, outcome, rank_delta, rank_after, created_at)
             SELECT ?1, ?2, ?3, ?4, ?5, rank_score, ?6 FROM players WHERE player_id = ?1`
          ).bind(id, opp, room.variant, outcome, deltas[sym], now)
        );
      }
      const res = await this.env.DB.batch<{rank_score: number}>(stmts);
      (['X', 'O'] as const).forEach((sym, i) => {
        const after = res[i * 2]?.results?.[0]?.rank_score;
        const before = sym === 'X' ? rx : ro;
        if (typeof after !== 'number') return;
        this.sendTo(room.players[sym].id, {
          type: 'rank',
          rankScore: after,
          delta: after - before,
          outcome: result === 'draw' ? 'draw' : result === sym ? 'win' : 'loss',
        });
      });
    } catch (e) {
      console.error('record failed', e);
    }
  }
}
