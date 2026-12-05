import { closeStale, news, takeWorld, tick, updateCamera } from './actions.ts';
import type { Button } from './buttons.ts';
import type { Press } from './events.ts';
import { handle, handleHeldKeys } from './handle.ts';
import type { Output, Step } from './outputs.ts';
import type { Viewport } from './render/frame.ts';
import type { GameEvent, World } from './sim/game.ts';
import type { State } from './state.ts';

// One frame of the client, as a pure function: from the state and everything that came in
// from outside, to the next state and what is to be done about it. The order of a frame is here.

/** Everything a frame is given from outside the client's state. main.ts gathers it. */
export interface FrameInput {
  /** The time on the page's clock, in milliseconds. */
  now: number;
  /** The server's picture of the world for this moment. */
  world: World;
  /** Which player in that world this client is, by id. */
  you: number;
  /** What has happened in the world since the last frame. */
  events: GameEvent[];
  /** What the player has done with the keyboard and the mouse since the last frame, in order. */
  keyPresses: Press[];
  viewport: Viewport;
  /** Where the HUD drew its buttons last frame, for a click to land on. */
  buttons: readonly Button[];
}

/** The state after this frame, and the outputs it gives. */
export function update(s: State, input: FrameInput): Step {
  const outputs: Output[] = [];
  /** Take a step: go on from its state, and keep its outputs. */
  const take = (st: Step): State => {
    outputs.push(...st.outputs);
    return st.state;
  };

  // The frame's order: each line starts from what the one before it came to.
  s = tick(s, input.now, input.viewport);
  s = takeWorld(s, input.world, input.you);
  for (const press of input.keyPresses) s = take(handle(s, press, input.buttons));
  s = news(s, input.events);
  s = closeStale(s);
  s = take(handleHeldKeys(s));
  s = updateCamera(s);
  return { state: s, outputs };
}
