import {useCallback, useEffect, useState} from 'react';
import {DIFFICULTIES, type Difficulty} from '../game/ai';
import type {Mark, Variant} from '../shared/protocol';

export type Theme = 'system' | 'light' | 'dark';
export type BoardTheme = 'ocean' | 'ember' | 'mint' | 'mono';
export const BOARD_THEMES: readonly BoardTheme[] = ['ocean', 'ember', 'mint', 'mono'];

export interface Settings {
  theme: Theme;
  board: BoardTheme;
  haptics: boolean;
  human: Mark;
  difficulty: Difficulty;
  variant: Variant;
}

const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  board: 'ocean',
  haptics: true,
  human: 'X',
  difficulty: 'clever',
  variant: 'classic',
};

export interface Identity {
  playerId: string;
  username: string;
  token: string;
}

export interface SoloStats {
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  best: number;
}

const KEYS = {settings: 'gx.settings.v2', identity: 'gx.identity.v2', stats: 'gx.stats.v2'};

function read<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof v === 'object' ? (v as Partial<T>) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable */
  }
}

function sanitizeSettings(raw: Partial<Settings> | null): Settings {
  const s = {...DEFAULT_SETTINGS, ...raw};
  return {
    theme: ['system', 'light', 'dark'].includes(s.theme) ? s.theme : 'system',
    board: BOARD_THEMES.includes(s.board) ? s.board : 'ocean',
    haptics: Boolean(s.haptics),
    human: s.human === 'O' ? 'O' : 'X',
    difficulty: DIFFICULTIES.includes(s.difficulty) ? s.difficulty : 'clever',
    variant: s.variant === 'bolt' ? 'bolt' : 'classic',
  };
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [settings, setSettings] = useState<Settings>(() => sanitizeSettings(read<Settings>(KEYS.settings)));

  useEffect(() => write(KEYS.settings, settings), [settings]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      const root = document.documentElement;
      root.classList.toggle('dark', dark);
      root.dataset.board = settings.board;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#081022' : '#eef3fb');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme, settings.board]);

  const patch = useCallback((p: Partial<Settings>) => setSettings((s) => ({...s, ...p})), []);
  return [settings, patch];
}

export function useIdentity(): [Identity | null, (i: Identity | null) => void] {
  const [identity, setIdentity] = useState<Identity | null>(() => {
    const v = read<Identity>(KEYS.identity);
    return v && typeof v.playerId === 'string' && typeof v.token === 'string' && typeof v.username === 'string'
      ? (v as Identity)
      : null;
  });
  const set = useCallback((i: Identity | null) => {
    setIdentity(i);
    if (i) write(KEYS.identity, i);
    else localStorage.removeItem(KEYS.identity);
  }, []);
  return [identity, set];
}

const EMPTY_STATS: SoloStats = {wins: 0, losses: 0, draws: 0, streak: 0, best: 0};

export function useSoloStats(): [SoloStats, (result: 'win' | 'loss' | 'draw') => void, () => void] {
  const [stats, setStats] = useState<SoloStats>(() => ({...EMPTY_STATS, ...read<SoloStats>(KEYS.stats)}));
  useEffect(() => write(KEYS.stats, stats), [stats]);
  const record = useCallback((result: 'win' | 'loss' | 'draw') => {
    setStats((s) => {
      const streak = result === 'win' ? s.streak + 1 : 0;
      return {
        wins: s.wins + (result === 'win' ? 1 : 0),
        losses: s.losses + (result === 'loss' ? 1 : 0),
        draws: s.draws + (result === 'draw' ? 1 : 0),
        streak,
        best: Math.max(s.best, streak),
      };
    });
  }, []);
  const reset = useCallback(() => setStats(EMPTY_STATS), []);
  return [stats, record, reset];
}

export function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
