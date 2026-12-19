import type {PublicProfile} from '../src/shared/protocol';
import type {Env} from './env';
import {cleanUsername, generatePlayerId, normalizeId, safeEqual, sha256Hex, slugify, TOKEN_RE} from './util';

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {'content-type': 'application/json', 'cache-control': 'no-store', ...CORS, ...extra},
  });
}

const fail = (error: string, status: number) => json({error}, status);

interface PlayerRow {
  player_id: string;
  username: string;
  rank_score: number;
  wins: number;
  losses: number;
  draws: number;
  matches: number;
  current_streak: number;
  best_streak: number;
}

const PUBLIC_COLUMNS =
  'player_id, username, rank_score, wins, losses, draws, matches, current_streak, best_streak';

const toProfile = (r: PlayerRow): PublicProfile => ({
  playerId: r.player_id,
  username: r.username,
  rankScore: r.rank_score,
  wins: r.wins,
  losses: r.losses,
  draws: r.draws,
  matches: r.matches,
  currentStreak: r.current_streak,
  bestStreak: r.best_streak,
});

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (text.length > 4096) return null;
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function authenticate(env: Env, body: Record<string, unknown>): Promise<string | null> {
  const id = normalizeId(body.playerId);
  const token = body.token;
  if (!id || typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
  const row = await env.DB.prepare('SELECT token_hash FROM players WHERE player_id = ?1')
    .bind(id)
    .first<{token_hash: string}>();
  if (!row || !safeEqual(row.token_hash, await sha256Hex(token))) return null;
  return id;
}

export async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const {pathname} = url;
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});

  if (req.method === 'GET' && pathname === '/api/health') return json({ok: true});

  if (req.method === 'GET' && pathname === '/api/leaderboard') {
    const {results} = await env.DB.prepare(
      `SELECT ${PUBLIC_COLUMNS} FROM players WHERE matches > 0 ORDER BY rank_score DESC, wins DESC LIMIT 50`
    ).all<PlayerRow>();
    return json({players: results.map(toProfile)}, 200, {'cache-control': 'public, max-age=15'});
  }

  const playerMatch = pathname.match(/^\/api\/player\/([A-Za-z0-9-]+)$/);
  if (req.method === 'GET' && playerMatch) {
    const id = normalizeId(playerMatch[1]);
    if (!id) return fail('not_found', 404);
    const row = await env.DB.prepare(`SELECT ${PUBLIC_COLUMNS} FROM players WHERE player_id = ?1`)
      .bind(id)
      .first<PlayerRow>();
    return row ? json(toProfile(row)) : fail('not_found', 404);
  }

  if (req.method !== 'POST') return fail('not_found', 404);
  const body = await readBody(req);
  if (!body) return fail('invalid_input', 400);

  if (pathname === '/api/register') {
    const username = cleanUsername(body.username);
    const token = body.token;
    if (!username || typeof token !== 'string' || !TOKEN_RE.test(token)) return fail('invalid_input', 400);
    const hash = await sha256Hex(token);
    const now = Date.now();
    for (let attempt = 0; attempt < 8; attempt++) {
      const id = generatePlayerId();
      try {
        await env.DB.prepare(
          'INSERT INTO players (player_id, username, username_slug, token_hash, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)'
        )
          .bind(id, username, slugify(username), hash, now)
          .run();
        return json({playerId: id, username});
      } catch (e) {
        const msg = String(e);
        if (msg.includes('username_slug')) return fail('username_taken', 409);
        if (msg.includes('player_id')) continue;
        throw e;
      }
    }
    return fail('try_again', 503);
  }

  const id = await authenticate(env, body);
  if (!id) return fail('unauthorized', 401);

  if (pathname === '/api/me') {
    const row = await env.DB.prepare(`SELECT ${PUBLIC_COLUMNS} FROM players WHERE player_id = ?1`)
      .bind(id)
      .first<PlayerRow>();
    return row ? json(toProfile(row)) : fail('unauthorized', 401);
  }

  if (pathname === '/api/rename') {
    const username = cleanUsername(body.username);
    if (!username) return fail('invalid_input', 400);
    try {
      await env.DB.prepare('UPDATE players SET username = ?2, username_slug = ?3, updated_at = ?4 WHERE player_id = ?1')
        .bind(id, username, slugify(username), Date.now())
        .run();
    } catch (e) {
      if (String(e).includes('username_slug')) return fail('username_taken', 409);
      throw e;
    }
    return json({playerId: id, username});
  }

  if (pathname === '/api/feedback') {
    const category = body.category;
    const rating = body.rating;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const categories = ['gameplay', 'bug', 'feature', 'theme', 'general'];
    if (
      typeof category !== 'string' ||
      !categories.includes(category) ||
      typeof rating !== 'number' ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5 ||
      message.length < 3 ||
      message.length > 1000
    ) {
      return fail('invalid_input', 400);
    }
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM feedback WHERE player_id = ?1 AND created_at > ?2')
      .bind(id, Date.now() - 3_600_000)
      .first<{n: number}>();
    if ((recent?.n ?? 0) >= 5) return fail('rate_limited', 429);
    await env.DB.prepare(
      'INSERT INTO feedback (player_id, category, rating, message, created_at) VALUES (?1, ?2, ?3, ?4, ?5)'
    )
      .bind(id, category, rating, message, Date.now())
      .run();
    return json({ok: true});
  }

  return fail('not_found', 404);
}
