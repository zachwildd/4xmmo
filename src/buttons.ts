import type { KindId } from './sim/kinds.ts';
import type { TopicKey } from './upgrades.ts';

// Buttons: the parts of the refit screen that take a click. render/refit.ts writes what pressing
// each one means on the button itself, events.ts reads it when it is clicked, and handle.ts
// decides what it does.

/** What pressing a button means. */
export type ButtonPress =
  /** Go back to the menu of ships. */
  | { do: 'menu' }
  /** A ship on the menu: open her page. Null is the one the player is sailing. */
  | { do: 'look'; kind: KindId | null }
  /** A label on the ship: open it. */
  | { do: 'open'; topic: TopicKey }
  /** A gun's tile in the tray: choose that gun by itself, or no longer. */
  | { do: 'gun'; mount: number }
  /** Buy what is offered. With `instead`, it is that one of the guns the chosen one could be changed for, counting from 0. */
  | { do: 'buy'; instead?: number }
  /** Shut the label that is open. */
  | { do: 'back' }
  /** Put the refit screen away. */
  | { do: 'shut' };
