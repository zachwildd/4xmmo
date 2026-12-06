import { transfer } from './items.ts';
import type { ItemId } from './items.ts';
import { ITEMS } from './items.ts';
import { orderFire } from './components/guns.ts';
import { canOrder, giveOrder, readOrder } from './components/orders.ts';
import type { Order } from './components/orders.ts';
import { orderSail } from './components/sails.ts';
import { byId } from './entities.ts';
import { holdInteract, interact } from './game.ts';
import { throwGrenade } from './components/thrower.ts';
import type { Game, Player } from './game.ts';
import { act } from './inspect.ts';
import type { Ref } from './inspect.ts';
import { BUILDABLE, buildings, cancelJob, hasJob, markDemolish, markUpgrade, placeGhost } from './components/building.ts';
import { counterpart, nearContainer } from './components/storage.ts';
import type { KindId } from './kinds.ts';
import { isAtHelm } from './components/place.ts';

// Commands: everything a player can do besides holding the controls. A client
// sends them to the server, which applies them here on that player's behalf.
// This is the only door, so it checks everything it is handed.

export type Command =
  | { c: 'sail'; d: 1 | -1 }
  | { c: 'fire'; side: 0 | 1 }
  /** The F key: take or leave the helm, climb aboard. */
  | { c: 'interact' }
  /** Hold F: dock, cast off, or jump overboard. */
  | { c: 'hold' }
  /** Throw a grenade at a spot in the world. */
  | { c: 'throw'; x: number; y: number }
  | { c: 'place'; kind: KindId; x: number; y: number }
  | { c: 'upgrade' | 'demolish' | 'cancel'; id: number }
  /** One of the actions the detail view offered on something. */
  | { c: 'act'; ref: Ref; id: string }
  /** Give a unit of yours an order: after those it has, or in place of them. */
  | { c: 'order'; unit: number; order: Order; queue?: boolean }
  /** Move items between an open container and whatever it trades with: `in` puts them into the container. */
  | { c: 'transfer'; building: number; item: ItemId; qty: number; dir: 'in' | 'out' };

const REF_KINDS = ['creature', 'drop', 'ship', 'building'];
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

/** Carry out a command for a player. Anything malformed or not allowed is ignored. */
export function applyCommand(game: Game, who: Player, raw: unknown): void {
  if (typeof raw !== 'object' || raw === null) return;
  const cmd = raw as Record<string, unknown>;
  const ship = who.ship;
  const atHelm = isAtHelm(who.person) && ship.hull.sinking === 0;
  switch (cmd.c) {
    case 'sail':
      if (!atHelm) return;
      if (cmd.d === 1 && !ship.mooring) orderSail(ship.sails, ship.sails.notch + 1);
      if (cmd.d === -1) orderSail(ship.sails, ship.sails.notch - 1);
      return;
    case 'fire':
      if (atHelm && (cmd.side === 0 || cmd.side === 1)) orderFire(ship, cmd.side);
      return;
    case 'interact':
      interact(game, who);
      return;
    case 'hold':
      holdInteract(game, who);
      return;
    case 'throw':
      if (num(cmd.x) && num(cmd.y)) throwGrenade(game, who, cmd.x, cmd.y);
      return;
    case 'place':
      if (num(cmd.x) && num(cmd.y) && BUILDABLE.includes(cmd.kind as KindId)) placeGhost(game, cmd.kind as KindId, cmd.x, cmd.y, who.person.pos, who.id);
      return;
    case 'upgrade':
    case 'demolish':
    case 'cancel': {
      const s = [...buildings(game)].find((o) => o.id === cmd.id);
      if (!s) return;
      if (cmd.c === 'upgrade') markUpgrade(s, who.id);
      else if (cmd.c === 'demolish') markDemolish(game, s, who.id);
      else if (hasJob(s)) cancelJob(game, s);
      return;
    }
    case 'order': {
      const unit = num(cmd.unit) ? byId(game, cmd.unit) : undefined;
      const order = readOrder(cmd.order);
      if (!unit?.orders || unit.owner !== who.id || !order || !canOrder(game, unit, order)) return;
      giveOrder(unit as typeof unit & { orders: Order[] }, order, cmd.queue === true);
      return;
    }
    case 'act': {
      const ref = cmd.ref as Ref | undefined;
      if (!ref || !REF_KINDS.includes(ref.kind) || !num(ref.id) || typeof cmd.id !== 'string') return;
      act(game, { kind: ref.kind, id: ref.id }, cmd.id, who);
      return;
    }
    case 'transfer': {
      // Only with the container you are standing at.
      const s = nearContainer(game, who);
      if (!s || s.id !== cmd.building || !s.storage) return;
      if (typeof cmd.item !== 'string' || !(cmd.item in ITEMS) || !num(cmd.qty) || cmd.qty < 1) return;
      const other = counterpart(game, s, who).storage;
      const qty = Math.floor(cmd.qty);
      if (cmd.dir === 'in') transfer(other, s.storage, cmd.item as ItemId, qty);
      else if (cmd.dir === 'out') transfer(s.storage, other, cmd.item as ItemId, qty);
      return;
    }
  }
}
