import { fixZoom, setFlags, showRefit } from './actions.ts';
import { soundCheck } from './audio/sound.ts';
import { readFlags } from './flags.ts';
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
  // &refit=1 opens the refit screen, as R does.
  if (params.has('refit')) s = showRefit(s, true);
  return s;
}
