import type {PublicProfile} from '../shared/protocol';
import {API_BASE} from './config';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string
  ) {
    super(code);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {...init, headers: {'content-type': 'application/json', ...init?.headers}});
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = (await res.json().catch(() => ({}))) as T & {error?: string};
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error');
  return data;
}

const post = <T>(path: string, body: unknown) => call<T>(path, {method: 'POST', body: JSON.stringify(body)});

export interface Credentials {
  playerId: string;
  token: string;
}

export const api = {
  register: (username: string, token: string) =>
    post<{playerId: string; username: string}>('/api/register', {username, token}),
  rename: (c: Credentials, username: string) => post<{username: string}>('/api/rename', {...c, username}),
  me: (c: Credentials) => post<PublicProfile>('/api/me', c),
  leaderboard: () => call<{players: PublicProfile[]}>('/api/leaderboard'),
  feedback: (c: Credentials, category: string, rating: number, message: string) =>
    post<{ok: true}>('/api/feedback', {...c, category, rating, message}),
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'username_taken':
        return 'That name is taken. Try another.';
      case 'invalid_input':
        return 'Use 2 to 16 letters, numbers, spaces, dots, dashes or underscores.';
      case 'network':
        return "Can't reach the server. Check your connection.";
      case 'rate_limited':
        return 'Too many messages. Try again later.';
      case 'unauthorized':
        return 'Your player profile was not found.';
    }
  }
  return 'Something went wrong. Try again.';
}
