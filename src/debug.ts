import { fixZoom, setFlags } from './actions.ts';
import { soundCheck } from './audio/sound.ts';
import type { Press } from './events.ts';
import { readFlags } from './flags.ts';
import { fleet } from './sim/game.ts';
import type { State } from './state.ts';

// Switches in the page's address for looking at one thing without playing up to it.

/** What needs no world. */
export function debugStart(params: URLSearchParams): void {
  // ?soundcheck renders every sound silently and prints how loud each is.
  if (params.has('soundcheck')) {
    void soundCheck().then((report) => {
      const pre = document.createElement('pre');
      pre.id = 'soundcheck';
      pre.textContent = report;
      document.body.append(pre);
      // &report=url also posts it there, for a machine to read.
      if (params.get('report')) void fetch(params.get('report')!, { method: 'POST', mode: 'no-cors', body: report });
    });
  }
}

/** The client's state as the switches would have it at the start, once there is a world to look at. */
export function debugJoin(s: State, params: URLSearchParams): State {
  // &ships=realistic chooses how ships are drawn, and so on for each flag in flags.ts.
  const { flags, wrong } = readFlags(params);
  s = setFlags(s, flags);
  for (const w of wrong) console.warn(w);
  // &zoom=1 sets the starting zoom.
  if (params.has('zoom')) s = fixZoom(s, Number(params.get('zoom')));
  return s;
}

/** What &refit=1 has still to do. */
let refitNext: 'helm' | 'wait' | 'done' = 'helm';

/** &refit=1 opens the refit screen as a player would, who starts at no helm: it takes that of their first ship, and presses R once they have it. What it presses is handled with the next frame. */
export function debugRefit(s: State, params: URLSearchParams): Press[] {
  if (!params.has('refit') || refitNext === 'done') return [];
  if (s.me.ship) {
    refitNext = 'done';
    return [{ on: 'key', code: 'KeyR' }, { on: 'keyup', code: 'KeyR' }];
  }
  if (refitNext === 'wait') return [];
  refitNext = 'wait';
  return [{ on: 'button', press: { do: 'helm', ship: fleet(s.world, s.me)[0].id } }];
}
