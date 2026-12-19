export type Mark = 'X' | 'O';
export type Cell = Mark | null;
export type Variant = 'classic' | 'bolt';
export type Line = [number, number, number];

export interface Move {
  index: number;
  player: Mark;
}

export interface PlayerRef {
  id: string;
  name: string;
}

export interface RoomState {
  roomId: string;
  variant: Variant;
  board: Cell[];
  history: Move[];
  turn: Mark;
  starter: Mark;
  phase: 'PLAYING' | 'ROUND_END';
  winner: Mark | null;
  line: Line | null;
  draw: boolean;
  players: Record<Mark, PlayerRef>;
  score: {X: number; O: number; draws: number};
}

export interface PublicProfile {
  playerId: string;
  username: string;
  rankScore: number;
  wins: number;
  losses: number;
  draws: number;
  matches: number;
  currentStreak: number;
  bestStreak: number;
}

export type ClientMsg =
  | {type: 'hello'; playerId: string; token: string}
  | {type: 'ping'}
  | {type: 'invite:send'; targetId: string; variant: Variant}
  | {type: 'invite:cancel'}
  | {type: 'invite:respond'; fromId: string; accept: boolean}
  | {type: 'queue:join'; variant: Variant}
  | {type: 'queue:leave'}
  | {type: 'match:move'; index: number}
  | {type: 'match:rematch'}
  | {type: 'match:variant'; variant: Variant}
  | {type: 'match:leave'};

export type ServerMsg =
  | {type: 'ready'; playerId: string; name: string; online: number}
  | {type: 'pong'}
  | {type: 'presence'; online: number}
  | {type: 'error'; code: string; message: string}
  | {type: 'session:replaced'}
  | {type: 'invite:sent'; targetId: string; targetName: string; variant: Variant; expiresAtMs: number}
  | {type: 'invite:incoming'; fromId: string; fromName: string; variant: Variant; expiresAtMs: number}
  | {type: 'invite:declined'; byId: string; byName: string}
  | {type: 'invite:cancelled'; fromId: string}
  | {type: 'queue:waiting'; variant: Variant}
  | {type: 'match:state'; room: RoomState}
  | {type: 'match:opponent_disconnected'; graceMs: number}
  | {type: 'match:opponent_back'}
  | {type: 'match:ended'; reason: 'opponent_left' | 'forfeit_win' | 'forfeit_loss'; message: string}
  | {type: 'rank'; rankScore: number; delta: number; outcome: 'win' | 'loss' | 'draw'}
  | {type: 'notice'; message: string};
