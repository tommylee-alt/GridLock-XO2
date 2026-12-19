export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export const PLAYER_ID_RE = /^XO-[A-Z0-9]{4}$/;
export const TOKEN_RE = /^[a-f0-9]{64}$/;

export function normalizeId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const id = clean.length === 6 && clean.startsWith('XO') ? `XO-${clean.slice(2)}` : clean.length === 4 ? `XO-${clean}` : '';
  return PLAYER_ID_RE.test(id) ? id : '';
}

export function cleanUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().replace(/\s+/g, ' ');
  return /^[A-Za-z0-9][A-Za-z0-9 _.-]{1,15}$/.test(v) ? v : null;
}

export const slugify = (name: string) => name.toLowerCase().replace(/[ .]+/g, '_');

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generatePlayerId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return 'XO-' + [...bytes].map((b) => ID_ALPHABET[b % ID_ALPHABET.length]).join('');
}
