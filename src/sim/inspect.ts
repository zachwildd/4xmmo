import { canBoard } from './components/place.ts';
import { board, holdAction, holdInteract, ownerOf } from './game.ts';
import { byId, each } from './entities.ts';
import type { With } from './entities.ts';
import type { Game, Player, World } from './game.ts';
import { dockCheck, freeBerths, mooredAt } from './components/mooring.ts';
import { ITEMS, storageStacks, storageUsed } from './items.ts';
import { creatures } from './components/creature.ts';
import type { CreatureEntity, CreatureState } from './components/creature.ts';
import { def as componentDef, kindDef } from './kinds.ts';
import { ships } from './components/hull.ts';
import type { Ship } from './components/hull.ts';
import { speed } from './components/motion.ts';
import { clearOrders, orderPoint } from './components/orders.ts';
import type { Order } from './components/orders.ts';
import { buildingAt, buildings, cancelJob, costEntries, demolishBlock, hasJob, jobCost, jobProgress, markDemolish, markUpgrade } from './components/building.ts';
import type { BuildingEntity, Cost } from './components/building.ts';
import { harborOf } from './components/pier.ts';
import { nearContainer } from './components/storage.ts';
import type { Container } from './components/storage.ts';
import { sources, supplier } from './components/supply.ts';
import type { KindId } from './kinds.ts';
import { getHarbor, HARBOR_TIERS, pierClosest } from './islands.ts';
import { isAboard } from './components/place.ts';

// Inspecting things. Anything in the world can be selected, looked at and acted
// on, and it all goes through one shape: each kind of entity has an adapter
// that says how to find it, whether a point is on it, how to describe it, and
// what can be done to it. The client never needs to know what kind it has.
//
// Descriptions and actions are plain data, and an action is carried out by
// `act(game, ref, id)`, so a server can answer the same three questions.

export type EntityKind = 'creature' | 'drop' | 'ship' | 'building';

/** A selection: which thing, by kind and id. Never a live object. */
export interface Ref {
  kind: EntityKind;
  id: number;
}

export type Tone = 'good' | 'warn' | 'bad' | 'dim' | 'plan';

/** One line of a description. */
export type Line =
  | { t: 'text'; left: string; right?: string; tone?: Tone }
  | { t: 'head'; text: string }
  | { t: 'bar'; frac: number; tone?: Tone };

export interface Info {
  title: string;
  /** Where it is and how big, for the selection ring. */
  x: number;
  y: number;
  r: number;
  lines: Line[];
}

export interface ActionDef {
  id: string;
  label: string;
  /** False: shown greyed out, with the label saying why. */
  enabled: boolean;
  danger?: boolean;
  /** A line of small print under the button, such as a cost. */
  note?: string;
}

/** What the client should do after an action that is not purely a change to the world. */
export interface ActResult {
  /** Show this container's contents. */
  open?: Container;
  /** The thing no longer exists, or should no longer be selected. */
  deselect?: boolean;
}

interface Inspectable<T> {
  all(world: World): T[];
  /** Is this world point on it? `slop` is extra reach in metres so small things stay clickable when zoomed out. */
  hit(world: World, e: T, x: number, y: number, slop: number): boolean;
  bounds(world: World, e: T): { x: number; y: number; r: number };
  /** `who` is the player looking: what you are told and offered depends on who you are and where you stand. */
  describe(world: World, e: T, who: Player): { title: string; lines: Line[] };
  actions(world: World, e: T, who: Player): ActionDef[];
  act(game: Game, e: T, id: string, who: Player): ActResult;
}

function costText(cost: Cost): string {
  return costEntries(cost).map(([item, n]) => `${n} ${ITEMS[item].name}`).join(', ');
}

// --- Creatures -------------------------------------------------------------------------

const CREATURE_STATE: Record<CreatureState, [string, Tone?]> = {
  idle: ['Wandering'],
  chase: ['Coming for you', 'warn'],
  windup: ['About to strike', 'bad'],
  recover: ['Recovering'],
  return: ['Going home'],
};

const creature: Inspectable<CreatureEntity> = {
  all: (world) => [...creatures(world)],
  hit: (_g, m, x, y, slop) => Math.hypot(m.pos.x - x, m.pos.y - y) < componentDef(m, 'body').radius + 0.4 + slop,
  bounds: (_g, m) => ({ x: m.pos.x, y: m.pos.y, r: componentDef(m, 'body').radius + 0.9 }),
  describe: (_g, m) => {
    const [state, tone] = CREATURE_STATE[m.creature.state];
    const { hp } = m.health;
    const { max } = componentDef(m, 'health');
    const { damage, speed } = componentDef(m, 'creature');
    return {
      title: kindDef(m.kind).name,
      lines: [
        { t: 'text', left: 'Doing', right: state, tone },
        { t: 'head', text: 'HEALTH' },
        { t: 'bar', frac: hp / max, tone: hp / max < 0.35 ? 'bad' : 'good' },
        { t: 'text', left: 'Health', right: `${Math.max(0, Math.ceil(hp))} / ${max}` },
        { t: 'text', left: 'Hits for', right: String(damage) },
        { t: 'text', left: 'Speed', right: `${speed.toFixed(1)} m/s` },
        { t: 'head', text: 'CAN DROP' },
        ...componentDef(m, 'loot').rolls.map((d): Line => ({ t: 'text', left: ITEMS[d.item].name, right: d.chance >= 1 ? 'always' : `${Math.round(d.chance * 100)}%` })),
      ],
    };
  },
  actions: () => [],
  act: () => ({}),
};

// --- Floating loot ------------------------------------------------------------------------

const drop: Inspectable<With<'pos' | 'stack'>> = {
  all: (world) => [...each(world, 'pos', 'stack')],
  hit: (_g, d, x, y, slop) => Math.hypot(d.pos.x - x, d.pos.y - y) < 1.2 + slop,
  bounds: (_g, d) => ({ x: d.pos.x, y: d.pos.y, r: 1.6 }),
  describe: (_g, d) => {
    const def = ITEMS[d.stack.item];
    return {
      title: def.name,
      lines: [
        { t: 'text', left: 'Loot lying loose', tone: 'dim' },
        { t: 'text', left: 'Quantity', right: String(d.stack.qty) },
        { t: 'text', left: 'Space each', right: String(def.volume) },
        { t: 'text', left: def.bulk ? 'Too big to carry: sail over it to collect' : 'Walk, swim or sail over it to collect', tone: 'dim' },
      ],
    };
  },
  actions: () => [],
  act: () => ({}),
};

// --- Ships --------------------------------------------------------------------------------

const ship: Inspectable<Ship> = {
  all: (world) => ships(world),
  hit: (_g, s, x, y, slop) => {
    // Inside the hull, roughly: an ellipse along her heading.
    const dx = x - s.pos.x;
    const dy = y - s.pos.y;
    const f = dx * Math.cos(s.heading) + dy * Math.sin(s.heading);
    const l = -dx * Math.sin(s.heading) + dy * Math.cos(s.heading);
    return (f / (componentDef(s, 'hull').length / 2 + slop)) ** 2 + (l / (componentDef(s, 'hull').beam / 2 + 1 + slop)) ** 2 <= 1;
  },
  bounds: (_g, s) => ({ x: s.pos.x, y: s.pos.y, r: componentDef(s, 'hull').length / 2 + 3 }),
  describe: (world, s, who) => {
    const mine = s.owner === who.id;
    const owner = ownerOf(world, s);
    const moored = s.mooring ? getHarbor(world.harbors, s.mooring.harbor) : null;
    const lines: Line[] = [];
    const order = mine ? s.orders?.[0] : undefined;
    if (mine) lines.push({ t: 'text', left: 'Crew', right: s === who.ship && isAboard(who.person) ? 'You are aboard' : 'Nobody aboard', tone: s === who.ship && isAboard(who.person) ? undefined : 'dim' });
    lines.push(
      { t: 'text', left: 'Status', right: s.hull.sinking > 0 ? 'Sinking' : moored ? `Moored at ${moored.name}` : speed(s.motion) < 0.3 ? 'Stopped' : 'Under way', tone: s.hull.sinking > 0 ? 'bad' : undefined },
      { t: 'text', left: 'Speed', right: `${(speed(s.motion) * 1.944).toFixed(1)} kn` },
      ...(order ? [{ t: 'text' as const, left: 'Orders', right: `${orderText(world, s, order)}${s.orders!.length > 1 ? `, then ${s.orders!.length - 1} more` : ''}` }] : []),
      { t: 'head', text: 'HULL' },
      { t: 'bar', frac: s.health.hp / componentDef(s, 'health').max, tone: s.health.hp / componentDef(s, 'health').max < 0.35 ? 'bad' : 'good' },
      { t: 'text', left: 'Hull', right: `${Math.max(0, Math.ceil(s.health.hp))} / ${componentDef(s, 'health').max}` },
      { t: 'text', left: 'Length', right: `${componentDef(s, 'hull').length} m` },
      { t: 'text', left: 'Guns a side', right: String(componentDef(s, 'guns').at.length) },
      { t: 'text', left: 'Hold', right: mine ? `${storageUsed(s.storage)} / ${s.storage.capacity}` : String(s.storage.capacity) },
    );
    // What you know depends on whose ship it is.
    if (mine) for (const st of storageStacks(s.storage).slice(0, 6)) lines.push({ t: 'text', left: ITEMS[st.id].name, right: String(st.qty) });
    else lines.push({ t: 'text', left: 'Cargo unknown until she is sunk', tone: 'dim' });
    return { title: mine ? `Your ship · ${kindDef(s.kind).name}` : owner ? `${owner.name} · ${kindDef(s.kind).name}` : kindDef(s.kind).name, lines };
  },
  actions: (_g, s, who) => {
    if (s.owner !== who.id) return [];
    const out: ActionDef[] = [];
    if (canBoard(who.person, s)) out.push({ id: 'board', label: 'Climb aboard', enabled: true });
    if (s.orders?.length) out.push({ id: 'stop', label: 'Call off her orders', enabled: true });
    return out;
  },
  act: (game, s, id, who) => {
    if (id === 'board') board(who, s, game.harbors);
    if (id === 'stop') clearOrders(s);
    return {};
  },
};

// --- Buildings (and their ghosts) ----------------------------------------------------------

const building: Inspectable<BuildingEntity> = {
  all: (world) => [...buildings(world)],
  hit: (world, s, x, y) => buildingAt(world, x, y) === s,
  bounds: (_g, s) => {
    const def = kindDef(s.kind);
    if (def.building!.site === 'land') return { x: s.pos.x, y: s.pos.y, r: (def.footprint?.radius ?? 1) + 1 };
    const len = HARBOR_TIERS[def.pier!.tier].length;
    return { x: s.pos.x + (Math.cos(s.heading) * len) / 2, y: s.pos.y + (Math.sin(s.heading) * len) / 2, r: len / 2 + 6 };
  },
  describe: (world, s, who) => {
    const def = kindDef(s.kind);
    const b = s.building;
    const harbor = b.built ? getHarbor(world.harbors, s.id) : harborOf(s);
    const lines: Line[] = [];
    let status: [string, Tone] = ['Built', 'good'];
    if (!b.built) status = ['Planned', 'plan'];
    else if (b.demolish) status = ['Marked for removal', 'bad'];
    else if (b.upgrade) status = [`Upgrading to ${kindDef(b.upgrade).name}`, 'good'];
    lines.push({ t: 'text', left: 'Status', right: status[0], tone: status[1] });

    if (!b.built || b.upgrade) {
      lines.push({ t: 'head', text: b.built ? 'UPGRADE MATERIALS' : 'MATERIALS' });
      lines.push({ t: 'bar', frac: jobProgress(s), tone: b.built ? 'good' : 'plan' });
      for (const [item, n] of costEntries(jobCost(s))) {
        const got = Math.min(n, b.delivered[item] ?? 0);
        lines.push({ t: 'text', left: ITEMS[item].name, right: `${got} / ${n}`, tone: got >= n ? 'good' : b.missing === item ? 'warn' : undefined });
      }
    }
    if (hasJob(s)) {
      const reach = sources(world, s.pos, b.demolish ? s : null).length;
      const stalled = b.missing !== null && !b.demolish;
      let text = 'Nothing in reach: needs a storehouse or your ship';
      if (reach) text = stalled ? `Waiting for ${ITEMS[b.missing!].name}` : `Crew at work, from ${supplier(world, s.pos) ? 'your ship' : 'a storehouse'}`;
      lines.push({ t: 'text', left: text, tone: reach && !stalled ? undefined : 'warn' });
    }
    if (b.built && s.storage) {
      const used = storageUsed(s.storage);
      const stacks = storageStacks(s.storage);
      lines.push({ t: 'head', text: 'STORED' });
      lines.push({ t: 'text', left: 'Space used', right: `${used} / ${s.storage.capacity}` });
      lines.push({ t: 'bar', frac: used / s.storage.capacity });
      for (const st of stacks.slice(0, 6)) lines.push({ t: 'text', left: ITEMS[st.id].name, right: String(st.qty) });
      if (stacks.length > 6) lines.push({ t: 'text', left: `and ${stacks.length - 6} more kinds`, tone: 'dim' });
      if (!stacks.length) lines.push({ t: 'text', left: 'Empty', tone: 'dim' });
    }
    const range = def.supply?.range;
    if (range) lines.push({ t: 'text', left: b.built ? `Supplies building sites within ${range} m` : `Will supply sites within ${range} m`, tone: 'dim' });
    if (harbor) {
      lines.push({ t: 'head', text: b.built ? `BERTHS · ${freeBerths(world, harbor)} OF ${harbor.berths.length} FREE` : 'BERTHS (WHEN BUILT)' });
      harbor.berths.forEach((berth, i) => {
        const lying = b.built ? mooredAt(world, harbor, i) : undefined;
        const whose = lying ? (lying.owner === who.id ? 'Your ship' : ownerOf(world, lying)?.name ?? kindDef(lying.kind).name) : 'Free';
        lines.push({ t: 'text', left: `Berth ${i + 1} · ships up to ${berth.maxLength} m`, right: b.built ? whose : '', tone: lying ? undefined : 'good' });
      });
    }
    return { title: harbor && b.built ? (b.fixed ? harbor.name : `${def.name} · ${harbor.name}`) : def.name, lines };
  },
  actions: (world, s, who) => {
    const def = kindDef(s.kind);
    const b = s.building;
    const out: ActionDef[] = [];
    const offer = dockCheck(world, who.ship);
    if (b.built && holdAction(world, who) === 'dock' && offer?.harbor.id === s.id) out.push({ id: 'dock', label: 'Dock here', enabled: true });
    if (b.built && s.storage) {
      const here = nearContainer(world, who) === s;
      out.push({ id: 'open', label: here ? 'Open' : 'Stand next to it to open', enabled: here });
    }
    if (!b.built) out.push({ id: 'cancel', label: 'Cancel this plan', enabled: true, danger: true });
    else if (b.demolish) out.push({ id: 'cancel', label: 'Keep it (cancel removal)', enabled: true });
    else {
      if (b.upgrade) out.push({ id: 'cancel', label: 'Cancel the upgrade', enabled: true });
      else if (def.building!.upgradeTo) {
        const to = kindDef(def.building!.upgradeTo as KindId);
        const gain = to.storage ? `Holds ${to.storage.capacity.toLocaleString('en-US')} · ` : to.pier ? `${HARBOR_TIERS[to.pier.tier].berths.length} berths · ` : '';
        const diff: Cost = {};
        for (const [item, n] of costEntries(to.building!.cost)) diff[item] = Math.max(0, n - (def.building!.cost[item] ?? 0));
        out.push({ id: 'upgrade', label: `Upgrade to ${to.name}`, enabled: true, note: `${gain}costs ${costText(diff)}` });
      }
      const block = demolishBlock(world, s);
      out.push({ id: 'remove', label: block ? `Can't remove: ${block[0].toLowerCase()}${block.slice(1)}` : 'Remove', enabled: !block, danger: true });
    }
    return out;
  },
  act: (game, s, id, who) => {
    const b = s.building;
    if (id === 'dock') holdInteract(game, who);
    else if (id === 'open') {
      const at = nearContainer(game, who);
      return at === s ? { open: at } : {};
    }
    else if (id === 'upgrade') markUpgrade(s, who.id);
    else if (id === 'remove') markDemolish(game, s, who.id);
    else if (id === 'cancel') {
      const ghost = !b.built;
      cancelJob(game, s);
      return { deselect: ghost };
    }
    return {};
  },
};

/** What a ship is doing about the first of her orders, in a few words. */
function orderText(world: World, s: Ship, order: Order): string {
  const at = orderPoint(world, s, order);
  const off = at ? `${Math.hypot(at.x - s.pos.x, at.y - s.pos.y).toFixed(0)} m off` : '';
  switch (order.do) {
    case 'move':
      return `Sailing to a point ${off}`;
    case 'attack': {
      const target = byId(world, order.target);
      return target && at ? `Attacking a ${kindDef(target.kind).name.toLowerCase()} ${off}` : 'Attacking';
    }
    case 'gather': {
      const goods = byId(world, order.from)?.stack;
      return at ? `Gathering ${goods ? ITEMS[goods.item].name.toLowerCase() : 'what floats near'} ${off}` : 'Gathering';
    }
  }
}

/** Every kind of thing that can be inspected, in the order clicks are tried: what sits on top first. */
const KINDS: [EntityKind, Inspectable<{ id: number }>][] = [
  ['creature', creature as unknown as Inspectable<{ id: number }>],
  ['drop', drop as unknown as Inspectable<{ id: number }>],
  ['ship', ship as unknown as Inspectable<{ id: number }>],
  ['building', building as unknown as Inspectable<{ id: number }>],
];
const BY_KIND = new Map(KINDS);

function resolve(world: World, ref: Ref): { e: { id: number }; kind: Inspectable<{ id: number }> } | null {
  const kind = BY_KIND.get(ref.kind)!;
  const e = kind.all(world).find((o) => o.id === ref.id);
  return e ? { e, kind } : null;
}

/** The topmost thing at a world point. `slop` widens small targets (pass a few screen pixels' worth of metres). */
export function pickAt(world: World, x: number, y: number, slop = 0): Ref | null {
  for (const [name, kind] of KINDS) {
    for (const e of kind.all(world)) if (kind.hit(world, e, x, y, slop)) return { kind: name, id: e.id };
  }
  return null;
}

/** Everything the detail view shows about a thing, or null if it no longer exists. */
export function inspect(world: World, ref: Ref, who: Player): { info: Info; actions: ActionDef[] } | null {
  const r = resolve(world, ref);
  if (!r) return null;
  const b = r.kind.bounds(world, r.e);
  const d = r.kind.describe(world, r.e, who);
  // Distance is common to everything: from the ship if you are aboard her, else from you.
  const me = isAboard(who.person) ? who.ship.pos : who.person.pos;
  let dist = Math.hypot(b.x - me.x, b.y - me.y);
  if (ref.kind === 'building') {
    const h = getHarbor(world.harbors, ref.id);
    if (h) dist = pierClosest(h.pier, me.x, me.y).d;
  }
  const self = ref.kind === 'ship' && r.e === who.ship && isAboard(who.person);
  const lines = [...d.lines];
  if (!self) lines.splice(1, 0, { t: 'text', left: 'Distance', right: `${dist.toFixed(0)} m` });
  return { info: { title: d.title, ...b, lines }, actions: r.kind.actions(world, r.e, who) };
}

/** Carry out one of the actions `inspect` offered. */
export function act(game: Game, ref: Ref, id: string, who: Player): ActResult {
  const r = resolve(game, ref);
  if (!r) return { deselect: true };
  if (!r.kind.actions(game, r.e, who).some((a) => a.id === id && a.enabled)) return {};
  return r.kind.act(game, r.e, id, who);
}
