import type { GameEvent } from './sim/game.ts';
import { ITEMS } from './sim/items.ts';

// Toasts: short messages that float up from the bottom of the screen, e.g. "+3 Timber".
// This says what each one reads; the state holds them (see actions.ts) and the HUD draws them.

export interface Toast {
  /** What it is about. A new toast about the same thing can take the place of a recent one. */
  key: string;
  text: string;
  tone: 'plain' | 'good' | 'warn' | 'bad';
  /** When it went up, on the frame clock. Stamped later than now, it stays up that much longer. */
  at: number;
  /** How many of something it counts so far, for the ones that add up. */
  qty: number;
}

/** How long a toast stays up, in milliseconds. */
export const TOAST_MS = 2600;
/** The most toasts on screen at once. */
export const MAX_TOASTS = 5;
/** Picking up more of the same thing this soon adds to the toast already showing. */
const MERGE_MS = 1200;

/** A line of plain text among the messages. */
export function textToast(text: string, now: number): Toast {
  return { key: 'text', text, tone: 'plain', at: now, qty: 0 };
}

/**
 * The toast for something that happened in the world, if it is worth one. `me` is your player id:
 * some news is only news to the one it happened to. `replaces` is a toast already showing that
 * this one should take the place of, so that sailing through a cluster of crates reads as one growing number.
 */
export function toastFor(e: GameEvent, me: number, showing: readonly Toast[], now: number): { toast: Toast; replaces?: Toast } | null {
  const plain = (key: string, text: string): { toast: Toast } => ({ toast: { key, text, tone: 'plain', at: now, qty: 0 } });
  if (e.type === 'pickup') {
    const where = e.into === 'hold' ? 'hold' : 'pack';
    const key = `${e.item}:${e.into}`;
    const replaces = showing.find((t) => t.key === key && now - t.at < MERGE_MS);
    const qty = (replaces?.qty ?? 0) + e.qty;
    return { toast: { key, text: `+${qty} ${ITEMS[e.item].name}  →  ${where}`, tone: 'plain', at: now, qty }, replaces };
  }
  if (e.type === 'no-room') {
    const name = ITEMS[e.item].name;
    const text = e.into === 'hold' ? `Hold full: no room for ${name}` : ITEMS[e.item].bulk ? `Too big to carry: ${name}` : `Pack full: can't take ${name}`;
    return { toast: { key: 'no-room', text, tone: 'warn', at: now, qty: 0 } };
  }
  if (e.type === 'built') return { toast: { key: 'built', text: `Built: ${e.name}`, tone: 'good', at: now, qty: 0 } };
  if (e.type === 'demolished') return plain('built', `Removed: ${e.name}`);
  if (e.type === 'docked') return plain('harbor', `Docked at ${e.harbor}`);
  if (e.type === 'cast-off') return plain('harbor', `Cast off from ${e.harbor}`);
  if (e.type === 'player-die' && e.player === me) {
    // This one stays up longer than the rest.
    return { toast: { key: 'died', text: 'You were killed. What you carried lies where you fell.', tone: 'bad', at: now + 1500, qty: 0 } };
  }
  return null;
}
