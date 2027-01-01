import type { KindId } from './sim/kinds.ts';
import type { TopicKey } from './upgrades.ts';

// Buttons: the parts of the refit screen and of a unit's menu that take a click. render/refit.ts and
// render/unitMenu.ts write what pressing each one means on the button itself, events.ts reads it when it is clicked, and handle.ts
// decides what it does.

/** What pressing a button means. */
export type ButtonPress =
  /** On a unit's menu: take the helm of this ship, by her id. */
  | { do: 'helm'; ship: number }
  /** Go back to the menu of ships. */
  | { do: 'menu' }
  /** A ship on the menu: open her page. Null is the one the player is sailing. */
  | { do: 'look'; kind: KindId | null }
  /** A label on the ship: open it. */
  | { do: 'open'; topic: TopicKey }
  /** A gun on the ship, or a tile in the tray: choose that mount, or all of them, or no longer. */
  | { do: 'gun'; mount: number | 'all' }
  /** A line of the list: show its card, and try it on the ship. */
  | { do: 'pick'; id: string }
  /** Buy the ship that is looked at, or have what is picked put on her. */
  | { do: 'buy' }
  /** Shut the list, or else the label that is open. */
  | { do: 'back' }
  /** Put the refit screen away. */
  | { do: 'shut' };
