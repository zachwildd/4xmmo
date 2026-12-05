import type { SoundId } from './audio/sound.ts';
import type { Command } from './sim/commands.ts';
import type { State } from './state.ts';

// Outputs: what the client is to do to the outside world. The functions that work out the
// next state cannot send or play anything; they return outputs, and main.ts carries them out.

export type Output =
  /** Send a command to the server. */
  | { send: Command }
  /** Play one of the interface's sounds. */
  | { play: SoundId }
  /** Turn all sound off, or back on. */
  | { mute: boolean };

/** What a step comes to: the state after it, and the outputs it gives. */
export interface Step {
  state: State;
  outputs: Output[];
}

/** A step to a state, with whatever outputs go with it. */
export function step(state: State, ...outputs: Output[]): Step {
  return { state, outputs };
}
