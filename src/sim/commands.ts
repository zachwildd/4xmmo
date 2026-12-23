import { fit, fitBlock, orderFire } from './components/guns.ts';
import type { Lot } from './components/guns.ts';
import { buyBlock } from './components/hull.ts';
import type { Ship } from './components/hull.ts';
import { GUNS } from './kinds/guns.ts';
import type { GunId } from './kinds/guns.ts';
import { fitPart, orderSail, partBlock } from './components/sails.ts';
import { partDef } from './kinds/parts.ts';
import type { PartSlot } from './kinds/parts.ts';
import { byId } from './entities.ts';
import type { Entity } from './entities.ts';
import { buyShip, spend, teleport } from './game.ts';
import type { Game, Player } from './game.ts';
import { KINDS } from './kinds.ts';
import type { KindId } from './kinds.ts';

// Commands: everything a player can do besides holding the controls. A client
// sends them to the server, which applies them here on that player's behalf.
// This is the only door, so it checks everything it is handed.

export type Command =
  | { c: 'sail'; d: 1 | -1 }
  /** Fire at a point in the world with whatever can bear on it: her guns, or the lot that `type` names. */
  | { c: 'fire'; x: number; y: number; type?: Lot }
  /** Stand another gun on one of the mounts of a ship of yours, in place of the one there. `mount` is its place in her kind's list of mounts. */
  | { c: 'fit'; ship: number; mount: number; gun: GunId }
  /** Buy a ship of a kind you have not got, for its price in gold. You are in her at once, where you are, and the ship you were sailing is laid up. */
  | { c: 'buy-ship'; kind: KindId }
  /** Have a part fitted to a ship of yours, in place of the one she has in that slot, for its price in gold: a row of SAILCLOTH for `cloth`, of RUDDERS for `rudder`. */
  | { c: 'fit-part'; ship: number; slot: PartSlot; part: string }
  /** An admin puts their ship at a spot in the world. */
  | { c: 'teleport'; x: number; y: number };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * A command has arrived from a player. It waits here until the next step of the world,
 * so that nothing changes the world between steps.
 */
export function queueCommand(game: Game, who: Player, command: unknown): void {
  game.pending.push({ who, command });
}

/** Carry out every command that is waiting, in the order they came. One from a player who has since left is dropped. */
export function applyCommands(game: Game): void {
  for (const { who, command } of game.pending.splice(0)) {
    if (game.players.includes(who)) applyCommand(game, who, command);
  }
}

/** The entity with this id, which may also be one of the player's ships that is laid up. */
function shipCalled(game: Game, who: Player, id: number): Entity | undefined {
  return who.laidUp.find((s) => s.id === id) ?? byId(game, id);
}

/** Carry out a command for a player. Anything malformed or not allowed is ignored. */
export function applyCommand(game: Game, who: Player, raw: unknown): void {
  if (typeof raw !== 'object' || raw === null) return;
  const cmd = raw as Record<string, unknown>;
  const ship = who.ship;
  const afloat = ship.hull.sinking === 0;
  switch (cmd.c) {
    case 'sail':
      if (!afloat) return;
      if (cmd.d === 1) orderSail(ship.sails, ship.sails.notch + 1);
      if (cmd.d === -1) orderSail(ship.sails, ship.sails.notch - 1);
      return;
    case 'fire':
      // Anything but the name of another lot is taken as her guns, as a command with no type is.
      if (afloat && num(cmd.x) && num(cmd.y)) orderFire(ship, cmd.x, cmd.y, cmd.type === 'tube' || cmd.type === 'rpg' ? cmd.type : 'gun');
      return;
    case 'fit': {
      const s = num(cmd.ship) ? shipCalled(game, who, cmd.ship) : undefined;
      if (!s?.guns || !s.hull || !Number.isInteger(cmd.mount) || typeof cmd.gun !== 'string' || !Object.hasOwn(GUNS, cmd.gun)) return;
      const mount = cmd.mount as number;
      const gun = cmd.gun as GunId;
      if (fitBlock(s as Ship, mount, gun, who) !== '') return;
      // The gun is paid for in the player's gold, which fitBlock has seen is enough. The gun taken off is given up, and nothing is paid back for it.
      spend(who, GUNS[gun].price);
      fit(s as Ship, mount, gun);
      return;
    }
    case 'buy-ship': {
      if (typeof cmd.kind !== 'string' || !Object.hasOwn(KINDS, cmd.kind)) return;
      const kind = cmd.kind as KindId;
      if (buyBlock(kind, who) === '') buyShip(game, who, kind);
      return;
    }
    case 'fit-part': {
      const s = num(cmd.ship) ? shipCalled(game, who, cmd.ship) : undefined;
      const row = partDef(cmd.slot, cmd.part);
      if (!s?.hull || !s.guns || !s.sails || !row) return;
      const slot = cmd.slot as PartSlot;
      const part = cmd.part as string;
      if (partBlock(s as Ship, slot, part, who) !== '') return;
      // The part is paid for in the player's gold, which partBlock has seen is enough. The one taken off is given up, and nothing is paid back for it.
      spend(who, row.price);
      fitPart(s.sails, slot, part);
      return;
    }
    case 'teleport':
      if (num(cmd.x) && num(cmd.y)) teleport(who, cmd.x, cmd.y);
      return;
  }
}
