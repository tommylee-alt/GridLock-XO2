// End-to-end test against a running `wrangler dev` (default http://localhost:8787).
// Usage: npm run dev:api (in another terminal), then: node scripts/e2e.mjs
import {randomBytes} from 'node:crypto';
import WebSocket from 'ws';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const WS = BASE.replace(/^http/, 'ws') + '/ws';
let failed = 0;
const ok = (cond, label) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
  if (!cond) failed++;
};
const post = async (path, body) => {
  const r = await fetch(BASE + path, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  return {status: r.status, data: await r.json()};
};
const suffix = randomBytes(2).toString('hex');

async function player(label) {
  const token = randomBytes(32).toString('hex');
  const reg = await post('/api/register', {username: `${label}${suffix}`, token});
  return {token, ...reg.data, status: reg.status};
}

function connect(p, token = p.token) {
  const ws = new WebSocket(WS);
  const buf = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    const i = waiters.findIndex((w) => w.type === m.type && (!w.pred || w.pred(m)));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
    else buf.push(m);
  });
  const api = {
    ws,
    send: (m) => ws.send(JSON.stringify(m)),
    next(type, pred, ms = 4000) {
      const i = buf.findIndex((m) => m.type === type && (!pred || pred(m)));
      if (i >= 0) return Promise.resolve(buf.splice(i, 1)[0]);
      return new Promise((resolve, reject) => {
        const w = {type, pred, resolve};
        waiters.push(w);
        setTimeout(() => {
          const j = waiters.indexOf(w);
          if (j >= 0) {
            waiters.splice(j, 1);
            reject(new Error(`timeout waiting for ${type}`));
          }
        }, ms);
      });
    },
    closed: new Promise((r) => ws.on('close', r)),
  };
  return new Promise((resolve) => ws.on('open', () => {
    api.send({type: 'hello', playerId: p.playerId, token});
    resolve(api);
  }));
}

try {
  const A = await player('alice');
  const B = await player('bob');
  ok(A.status === 200 && /^XO-[A-Z0-9]{4}$/.test(A.playerId), 'register returns XO-XXXX id');
  const dup = await post('/api/register', {username: A.username.toUpperCase(), token: randomBytes(32).toString('hex')});
  ok(dup.status === 409, 'duplicate username rejected (case-insensitive)');
  ok((await post('/api/register', {username: 'x', token: 'nope'})).status === 400, 'bad input rejected');
  ok((await post('/api/me', {playerId: A.playerId, token: randomBytes(32).toString('hex')})).status === 401, 'wrong token -> 401');

  const bad = await connect(A, randomBytes(32).toString('hex'));
  const authErr = await bad.next('error');
  ok(authErr.code === 'auth_failed', 'websocket rejects wrong token');

  const a = await connect(A);
  const b = await connect(B);
  await a.next('ready');
  await b.next('ready');
  ok(true, 'both players authenticated');

  b.send({type: 'invite:respond', fromId: A.playerId, accept: true});
  ok((await b.next('error')).code === 'invite_gone', 'cannot accept a non-existent invite');

  a.send({type: 'invite:send', targetId: B.playerId, variant: 'classic'});
  const inc = await b.next('invite:incoming');
  ok(inc.fromId === A.playerId, 'invite delivered');
  b.send({type: 'invite:respond', fromId: A.playerId, accept: true});
  let st = (await a.next('match:state')).room;
  await b.next('match:state');
  ok(st.players.X.id === A.playerId && st.phase === 'PLAYING', 'room created, inviter is X');

  b.send({type: 'match:move', index: 4}); // O moving out of turn
  a.send({type: 'match:move', index: 0});
  st = (await a.next('match:state')).room;
  ok(st.board[4] === null && st.board[0] === 'X', 'out-of-turn move ignored');
  b.send({type: 'match:move', index: 0}); // occupied
  b.send({type: 'match:move', index: 3});
  st = (await a.next('match:state', (m) => m.room.board[3] === 'O')).room;
  ok(st.board[0] === 'X' && st.board[3] === 'O', 'occupied cell rejected, legal move accepted');
  a.send({type: 'match:move', index: 1});
  b.send({type: 'match:move', index: 4});
  a.send({type: 'match:move', index: 2});
  st = (await a.next('match:state', (m) => m.room.phase === 'ROUND_END')).room;
  ok(st.winner === 'X' && st.line.join() === '0,1,2' && st.score.X === 1, 'X wins the round, score updated');
  const ra = await a.next('rank');
  const rb = await b.next('rank');
  ok(ra.outcome === 'win' && ra.delta === 16 && ra.rankScore === 1016, `winner rank +16 (got ${ra.delta})`);
  ok(rb.outcome === 'loss' && rb.delta === -16 && rb.rankScore === 984, `loser rank -16 (got ${rb.delta})`);

  a.send({type: 'match:move', index: 5});
  await new Promise((r) => setTimeout(r, 200));
  const lb = await (await fetch(BASE + '/api/leaderboard')).json();
  ok(lb.players[0]?.playerId === A.playerId || lb.players.some((p) => p.playerId === A.playerId), 'leaderboard lists played players');
  const me = (await post('/api/me', {playerId: A.playerId, token: A.token})).data;
  ok(me.wins === 1 && me.matches === 1 && me.currentStreak === 1 && me.bestStreak === 1, 'profile stats updated in D1');

  // rematch alternates starter
  b.send({type: 'match:rematch'});
  st = (await a.next('match:state', (m) => m.room.phase === 'PLAYING' && m.room.history.length === 0)).room;
  ok(st.starter === 'O' && st.turn === 'O', 'rematch alternates starter');

  // disconnect + reconnect within grace
  b.send({type: 'match:move', index: 4});
  a.send({type: 'match:move', index: 0});
  await a.next('match:state', (m) => m.room.history.length === 2);
  b.ws.close();
  await b.closed;
  await a.next('match:opponent_disconnected');
  const b2 = await connect(B);
  await b2.next('ready');
  const back = (await b2.next('match:state')).room;
  ok(back.history.length === 2, 'reconnecting player gets the room back');
  await a.next('match:opponent_back');

  // forfeit by leaving mid-round
  b2.send({type: 'match:leave'});
  const ended = await a.next('match:ended');
  ok(ended.reason === 'forfeit_win', 'leaving mid-round forfeits');
  const rank2 = await a.next('rank');
  ok(rank2.outcome === 'win', 'forfeit win is ranked');

  // quick match
  const C = await player('cara');
  const D = await player('dan');
  const c = await connect(C);
  const d = await connect(D);
  await c.next('ready');
  await d.next('ready');
  c.send({type: 'queue:join', variant: 'bolt'});
  await c.next('queue:waiting');
  d.send({type: 'queue:join', variant: 'bolt'});
  const qm = (await c.next('match:state')).room;
  ok(qm.variant === 'bolt' && qm.players.X.id === C.playerId, 'quick match pairs two queued players');

  // bolt: 4th mark removes the oldest
  const seq = [[c, 0], [d, 3], [c, 1], [d, 4], [c, 5], [d, 8], [c, 6]];
  let last;
  for (const [who, idx] of seq) {
    who.send({type: 'match:move', index: idx});
    last = (await who.next('match:state', (m) => m.room.board[idx] !== null)).room;
  }
  ok(last.board[0] === null && last.board[6] === 'X' && last.history.length === 6, 'bolt variant removes the oldest mark on the 4th placement');

  for (const x of [a, b2, c, d]) x.ws.close();
} catch (e) {
  console.error('ERROR', e);
  failed++;
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
