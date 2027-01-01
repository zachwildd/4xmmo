import { spend } from './components/gold.ts';
import { fit, fitBlock, fireAt } from './components/guns.ts';
import type { Lot } from './components/guns.ts';
import { buyBlock } from './components/hull.ts';
import type { Ship } from './components/hull.ts';
import { GUNS } from './kinds/guns.ts';
import type { GunId } from './kinds/guns.ts';
import { giveOrder, readOrder, unitsOf } from './components/orders.ts';
import type { Order } from './components/orders.ts';
import { fitPart, setSail, partBlock } from './components/sails.ts';
import { partDef } from './kinds/parts.ts';
import type { PartSlot } from './kinds/parts.ts';
import { byId } from './entities.ts';
import type { Entity } from './entities.ts';
import { buyShip, takeHelm, teleport } from './game.ts';
import type { Game, Player } from './game.ts';
import { KINDS } from './kinds.ts';
import type { KindId } from './kinds.ts';
import { buyItemBlock, priceOf, putIn, takeOut } from './inventory.ts';
import type { ItemSort } from './inventory.ts';

// Commands: everything a player can do besides holding the controls. A client
// sends them to the server, which applies them here on that player's behalf.
// This is the only door, so it checks everything it is handed.

export type Command =
  | { c: 'sail'; d: 1 | -1 }
  /** Fire at a point in the world with whatever can bear on it: her guns, or the lot that `type` names. */
  | { c: 'fire'; x: number; y: number; type?: Lot }
  /** Take the helm of a ship of yours, by her id, or leave the one you are at with null. */
  | { c: 'helm'; ship: number | null }
  /** Give units of yours an order, by their ids: after those each has, or in place of them. */
  | { c: 'order'; units: number[]; order: Order; queue?: boolean }
  /** Buy so many of an item for its price in gold. They go into your inventory. */
  | { c: 'buy'; sort: ItemSort; item: string; n: number }
  /** Stand a gun from your inventory on one of the mounts of a ship of yours. The one there goes back into it, unless it is broken. `mount` is its place in her kind's list of mounts. */
  | { c: 'fit'; ship: number; mount: number; gun: GunId }
  /** Buy a ship of a kind you have not got, for its price in gold. You are in her at once, where you are, and the ship you were sailing is laid up. */
  | { c: 'buy-ship'; kind: KindId }
  /** Fit a part from your inventory to a ship of yours. The one she has in that slot goes back into it. It is a row of SAILCLOTH for `cloth`, of RUDDERS for `rudder`. */
  | { c: 'fit-part'; ship: number; slot: PartSlot; part: string }
  /** An admin puts their ship at a spot in the world. */
  | { c: 'teleport'; x: number; y: number };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The most units one command may be for. */
const MAX_UNITS = 200;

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
  const afloat = ship !== null && ship.hull.sinking === 0;
  switch (cmd.c) {
    case 'sail':
      if (!afloat) return;
      if (cmd.d === 1) setSail(ship.sails, ship.sails.notch + 1);
      if (cmd.d === -1) setSail(ship.sails, ship.sails.notch - 1);
      return;
    case 'fire':
      // Anything but the name of another lot is taken as her guns, as a command with no type is.
      if (afloat && num(cmd.x) && num(cmd.y)) fireAt(game, ship, cmd.x, cmd.y, cmd.type === 'tube' || cmd.type === 'rpg' ? cmd.type : 'gun');
      return;
    case 'helm': {
      const to = num(cmd.ship) ? byId(game, cmd.ship) : null;
      if (cmd.ship === null || to?.hull) takeHelm(who, to as Ship | null);
      return;
    }
    case 'order': {
      const order = readOrder(cmd.order);
      if (!order || !Array.isArray(cmd.units) || cmd.units.length > MAX_UNITS) return;
      giveOrder(game, unitsOf(game, who, cmd.units.filter(num)), order, cmd.queue === true);
      return;
    }
    case 'buy': {
      if (buyItemBlock(cmd.sort, cmd.item, cmd.n, who) !== '') return;
      const [sort, item, n] = [cmd.sort as ItemSort, cmd.item as string, cmd.n as number];
      // It is paid for by the ship they are sailing, and with none they have nothing to pay with.
      spend(ship!, priceOf(sort, item)! * n);
      putIn(who.inventory, sort, item, n);
      return;
    }
    case 'fit': {
      const s = num(cmd.ship) ? shipCalled(game, who, cmd.ship) : undefined;
      if (!s?.guns || !s.hull || !Number.isInteger(cmd.mount) || typeof cmd.gun !== 'string' || !Object.hasOwn(GUNS, cmd.gun)) return;
      const mount = cmd.mount as number;
      const gun = cmd.gun as GunId;
      if (fitBlock(s as Ship, mount, gun, who) !== '') return;
      takeOut(who.inventory, 'gun', gun);
      const old = s.guns.mounts[mount];
      if (old.gun && !old.wrecked) putIn(who.inventory, 'gun', old.gun);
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
      if (!s?.hull || !s.guns || !s.sails || !partDef(cmd.slot, cmd.part)) return;
      const slot = cmd.slot as PartSlot;
      const part = cmd.part as string;
      if (partBlock(s as Ship, slot, part, who) !== '') return;
      takeOut(who.inventory, slot, part);
      putIn(who.inventory, slot, s.sails.fitted[slot]);
      fitPart(s.sails, slot, part);
      return;
    }
    case 'teleport':
      if (num(cmd.x) && num(cmd.y)) teleport(who, cmd.x, cmd.y);
      return;
  }
}
