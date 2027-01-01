import type { State } from '../state.ts';
import { TOAST_MS } from '../toasts.ts';

// The messages over the strip, as "+50 gold: your brig carries 450": plain text, the newest at the bottom.
// How they look is in hud.css.

/** The messages that are up now, as HTML. Each fades over the last third of its time. */
export function messagesFor(s: State): string {
  return s.toasts
    .map((t) => ({ t, left: 1 - (s.now - t.at) / TOAST_MS }))
    .filter(({ left }) => left > 0)
    .map(({ t, left }) => `<div class="${t.tone}" style="opacity:${Math.min(1, left * 3).toFixed(2)}">${t.text}</div>`)
    .join('');
}

/** What is showing, so that it is only rewritten when that changes. */
const shown = new WeakMap<HTMLElement, string>();

/** Show the messages the state has up. */
export function showMessages(el: HTMLElement, s: State): void {
  const html = messagesFor(s);
  if (shown.get(el) === html) return;
  shown.set(el, html);
  el.innerHTML = html;
}
