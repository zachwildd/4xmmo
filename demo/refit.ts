import * as THREE from 'three';
import { awaitPrize, showRefit } from '../src/actions.ts';
import { Sound } from '../src/audio/sound.ts';
import type { ButtonPress } from '../src/buttons.ts';
import { listen } from '../src/events.ts';
import type { Press } from '../src/events.ts';
import { showMessages } from '../src/render/messages.ts';
import { matrix } from '../src/render3d/brush.ts';
import { portrait } from '../src/render3d/portraits.ts';
import type { Picture } from '../src/render3d/portraits.ts';
import { shipMatrix } from '../src/render3d/ship.ts';
import { buildGun, gunHeight } from '../src/render3d/ships.ts';
import type { ShipId } from '../src/render3d/ships.ts';
import { Yard } from '../src/render3d/yard.ts';
import { applyCommand } from '../src/sim/commands.ts';
import { fit, sideOf } from '../src/sim/components/guns.ts';
import type { MountType } from '../src/sim/components/guns.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import { fitPart } from '../src/sim/components/sails.ts';
import { addPlayer, createWorld, spend } from '../src/sim/game.ts';
import type { Game } from '../src/sim/game.ts';
import { def, kindDef } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import { GUNS } from '../src/sim/kinds/guns.ts';
import type { GunDef, GunId } from '../src/sim/kinds/guns.ts';
import { partDef, partsFor, RUDDERS, SAILCLOTH } from '../src/sim/kinds/parts.ts';
import type { ClothId, PartSlot, RudderId } from '../src/sim/kinds/parts.ts';
import { SHIPS } from '../src/sim/kinds/ships.ts';
import { defaults } from '../src/state.ts';
import type { State } from '../src/state.ts';
import { update } from '../src/update.ts';
import { isForSale, shipShown } from '../src/upgrades.ts';

// A trial of one change to the refit screen. Every part of the ship is changed the same way: a part
// is opened, a tray along the bottom has a tile for each of its slots showing what is in it, and a
// slot that is chosen opens a list of everything that could be there. What the player owns goes on for nothing, and anything
// else can be bought. All the rest is the game's own screen, run as demo/ship.ts runs it.
//
// What the game has not got yet is made up here: a gun that is taken off is kept, and can be put
// back on any mount it fits. In the game it is given up.

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const page = find('refit');
const canvas = page.querySelector('canvas')!;
const [picker, purse, list, tray, hint] = [find<HTMLSelectElement>('kind'), find<HTMLInputElement>('gold'), find('options'), find('tray'), find('hint')];
const yard = new Yard(page);
const sound = new Sound();
const queue: Press[] = [];
listen(document.createElement('canvas'), page, queue, sound);
const press = (button: ButtonPress) => queue.push({ on: 'button', press: button });

let game: Game;
let state: State;
/** The guns the player owns that are on no ship, and how many of each. */
let spare = new Map<GunId, number>();
/** The parts bought for each ship, as "ship id:part". */
let kept = new Set<string>();
/** The option whose card is up, once one is clicked. Until then it is what is fitted. */
let picked: string | null = null;
/** The mount whose tile the mouse is on. */
let tiled: number | null = null;
/** Every gun of the open sort is chosen together, by the last tile of the tray. */
let whole = false;
/** The slot the list was for at the last frame. */
let shown = '';

const viewport = () => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio });
const sent = () => ({ ...game, players: game.players.map((p) => ({ ...p })) });
const me = () => game.players[0];
const row = (id: GunId): GunDef => GUNS[id];
const MOUNTS: readonly string[] = ['gun', 'turret', 'tube', 'battery', 'bow'] satisfies MountType[];

function start(kind: KindId): void {
  game = createWorld(1);
  addPlayer(game, 'You', kind).gold = Number(purse.value);
  [spare, kept, picked] = [new Map(), new Set(), null];
  state = showRefit(defaults(sent(), me().id, viewport(), performance.now(), false), true);
  press({ do: 'look', kind: null });
}

// --- What there is to choose from ----------------------------------------------------------

/** A number on a card. */
interface Figure {
  label: string;
  is: number;
  /** What it is for the one that is fitted, or null if there is no one thing to compare with. */
  was: number | null;
  unit?: string;
  /** Less of it is better, as with the seconds a gun takes to load. */
  lowIsGood?: boolean;
}

/** One thing that could be in a slot, and all that its card says. Every part of the ship gives the same facts, and `cardFor` alone decides how they are laid out. */
interface Choice {
  id: string;
  name: string;
  picture: Picture;
  look: 'fitted' | 'owned' | 'buying' | 'dear' | 'locked';
  price: number;
  /** What sort of thing it is, under its name. */
  sort: string;
  /** The same ones in the same order for everything of its sort. */
  figures: Figure[];
  /** What it does that no number tells. */
  effects: string[];
  /** What it needs, and whether she has it. */
  needs: { what: string; met: boolean }[];
  /** How many are owned, or what each costs. */
  owned: string;
}

const gold = (n: number) => `<i class="coin"></i>${n.toLocaleString('en-GB')}`;
const tidy = (n: number) => String(+n.toFixed(1));

/** The word for each size of gun, and of the mount it needs. */
const SIZES = { 1: 'light', 2: 'medium', 3: 'heavy' } as const;
const sortOf = (gun: GunDef) => (gun.type === 'turret' ? 'Turret' : gun.type === 'tube' ? 'Torpedo tube' : `${gun.lot === 'rpg' ? 'Launcher' : 'Cannon'} · ${SIZES[gun.size]}`);
const mountFor = (gun: GunDef) => (gun.type === 'gun' ? `${SIZES[gun.size]} mount` : `${gun.type} mount`);

function effectsOf(gun: GunDef): string[] {
  return [
    ...(shotOf(gun).hole >= 3 ? ['Breaks masts and guns nearby'] : []),
    ...(gun.swing ? ['Turns to follow your aim'] : []),
    ...((gun.barrels ?? 1) > 1 ? [`Fires ${gun.barrels} barrels at once`] : []),
    ...(gun.type === 'tube' ? ['Runs through the water'] : []),
    ...(gun.type === 'tube' || gun.lot === 'rpg' ? ['Fired with Space'] : []),
  ];
}

const shotOf = (gun: GunDef) => kindDef(gun.shot as KindId).cannonball ?? kindDef(gun.shot as KindId).torpedo!;
const damageOf = (gun: GunDef) => shotOf(gun).damage * gun.power * (gun.barrels ?? 1);

/** The mounts the open list is for: the one that was clicked, or with the label opened, every one of its sort. */
function mountsOpen(ship: Ship): number[] {
  const { topic, gun } = state.refit!;
  return gun !== null ? [gun] : def(ship, 'guns').mounts.flatMap((m, i) => (m.type === topic ? [i] : []));
}

/** Of the mounts the list is for, those this gun would go on. */
const wanting = (ship: Ship, id: GunId) => mountsOpen(ship).filter((i) => ship.guns.mounts[i].gun !== id || ship.guns.mounts[i].wrecked);

/** The cheapest ship for sale with a mount for a gun. */
function shipFor(id: GunId): string {
  const price = (kind: KindId) => kindDef(kind).hull!.price ?? Infinity;
  const [kind] = (Object.keys(SHIPS) as KindId[]).filter((k) => kindDef(k).guns!.mounts.some((m) => m.type === row(id).type && m.takes >= row(id).size)).sort((a, b) => price(a) - price(b));
  return kindDef(kind).name;
}

function gunOptions(ship: Ship): Choice[] {
  const mounts = mountsOpen(ship);
  const m = def(ship, 'guns').mounts[mounts[0]];
  const owns = (id: GunId) => spare.get(id) ?? 0;
  const here = (id: GunId) => mounts.some((i) => ship.guns.mounts[i].gun === id);
  // A set of guns that are not all the same is no one thing to compare with.
  const fitted = new Set(mounts.map((i) => ship.guns.mounts[i].gun));
  const [only] = fitted;
  const was = fitted.size === 1 && only ? row(only) : null;
  return (Object.keys(GUNS) as GunId[])
    // Every gun of her size, the next size up to show what is to come, and one fired apart from the cannons,
    // such as the RPG, whatever its size. Any other that is smaller is only there if it is owned.
    .filter((id) => row(id).type === m.type && (here(id) || owns(id) > 0 || row(id).size === m.takes || row(id).size === m.takes + 1 || row(id).lot !== undefined))
    // What fits comes first, the cannons before the rest.
    .sort((a, b) => Number(row(a).size > m.takes) - Number(row(b).size > m.takes) || Number(!!row(a).lot) - Number(!!row(b).lot) || row(a).size - row(b).size || row(a).price - row(b).price)
    .map((id) => {
      const is = row(id);
      const need = wanting(ship, id).length;
      const buy = Math.max(0, need - owns(id));
      const price = buy * is.price;
      const locked = is.size > m.takes;
      const look = locked ? 'locked' : !need ? 'fitted' : !price ? 'owned' : price > me().gold ? 'dear' : 'buying';
      return {
        id, name: is.name, picture: id, look, price,
        sort: sortOf(is),
        figures: [
          { label: 'Damage', is: damageOf(is), was: was && damageOf(was) },
          { label: 'Hole', is: shotOf(is).hole, was: was && shotOf(was).hole, unit: ' m' },
          { label: 'Reload', is: is.reload, was: was && was.reload, unit: ' s', lowIsGood: true },
          { label: 'Range', is: is.range, was: was && was.range, unit: ' m' },
        ],
        effects: effectsOf(is),
        needs: [{ what: `Needs a ${mountFor(is)}`, met: !locked }, ...(locked ? [{ what: `The ${shipFor(id)} has one`, met: true }] : [])],
        owned: buy > 1 && !locked ? `${buy} at ${is.price} each` : `${owns(id)} spare`,
      };
    });
}

function partOptions(ship: Ship, slot: PartSlot): Choice[] {
  const steam = slot === 'cloth' && !def(ship, 'sails').masts.length;
  const has = ship.sails.fitted[slot];
  return partsFor(slot).map((id) => {
    const { name, price: full } = partDef(slot, id)!;
    const price = full && !kept.has(`${ship.id}:${id}`) ? full : 0;
    const look = has === id ? 'fitted' : !price ? 'owned' : price > me().gold ? 'dear' : 'buying';
    const cloth = [SAILCLOTH[id as ClothId], SAILCLOTH[has as ClothId]];
    const rudder = [RUDDERS[id as RudderId], RUDDERS[has as RudderId]];
    return {
      id, look, price,
      name: steam ? (full ? 'Tuned engines' : 'Standard engines') : name,
      picture: slot === 'rudder' ? 'wheel' : steam ? 'propeller' : 'sails',
      sort: slot === 'rudder' ? 'Rudder' : steam ? 'Engines' : 'Sails',
      figures: slot === 'cloth'
        ? [{ label: 'Top speed', is: cloth[0].speed * 100, was: cloth[1].speed * 100, unit: '%' }, { label: 'Pick-up', is: cloth[0].accel * 100, was: cloth[1].accel * 100, unit: '%' }]
        : [{ label: 'Turning', is: rudder[0].turn * 100, was: rudder[1].turn * 100, unit: '%' }],
      effects: [],
      needs: [{ what: steam ? 'Fits any steamship' : slot === 'cloth' ? 'Fits any sailing ship' : 'Fits any ship', met: true }],
      owned: price ? 'Not owned' : 'Owned',
    };
  });
}

/** The hull she has, which is the only one she can have. */
function hullOptions(ship: Ship): Choice[] {
  const { name, hull, health } = kindDef(ship.kind);
  const figure = (label: string, is: number, unit = '') => ({ label, is, was: is, unit });
  return [{
    id: 'hull', name: `${name} hull`, picture: ship.kind as Picture, look: 'fitted', price: 0, sort: 'Hull',
    figures: [figure('Health', Math.round(ship.health.hp), ` of ${health!.max}`), figure('Length', hull!.length, ' m'), figure('Width', hull!.beam, ' m')],
    effects: [], needs: [], owned: 'Owned',
  }];
}

/** Is the tray up? It is for the player's own ships. */
const traying = () => !!state.refit?.topic && !state.refit.menu && !isForSale(state);
const isGuns = () => MOUNTS.includes(state.refit!.topic!);
/** Is the list up? It is once a slot is chosen. A part with only one slot has it chosen from the start. */
const listing = () => traying() && (!isGuns() || state.refit!.gun !== null || whole);
const options = (ship: Ship) => (isGuns() ? gunOptions(ship) : state.refit!.topic === 'hull' ? hullOptions(ship) : partOptions(ship, state.refit!.topic as PartSlot));

/** Put what was chosen on her, paying for as much of it as is not owned. */
function choose(id: string): void {
  const ship = shipShown(state);
  const option = options(ship).find((o) => o.id === id)!;
  if (option.look === 'fitted') return;
  if (option.look !== 'owned' && option.look !== 'buying') return sound.play('error');
  sound.play('click');
  if (option.price) {
    state = awaitPrize(state, { title: '', name: option.name, picture: option.picture, changes: [], price: option.price, commands: [] });
    spend(me(), option.price);
    purse.value = String(me().gold);
  }
  if (!isGuns()) {
    if (option.price) kept.add(`${ship.id}:${id}`);
    return fitPart(ship.sails, state.refit!.topic as PartSlot, id);
  }
  for (const i of wanting(ship, id as GunId)) {
    const { gun: old, wrecked } = ship.guns.mounts[i];
    if (old && !wrecked) spare.set(old, (spare.get(old) ?? 0) + 1);
    // One that was spare is used first. One that was bought was never spare.
    if (spare.get(id as GunId)) spare.set(id as GunId, spare.get(id as GunId)! - 1);
    fit(ship, i, id as GunId);
  }
}

/** The state with the ship that is shown as she would be with the option whose card is up. */
function trying(): State {
  const ship = shipShown(state);
  const option = listing() && options(ship).find((o) => o.id === picked);
  if (!option || option.look === 'locked' || option.look === 'fitted') return state;
  const on = isGuns() ? wanting(ship, picked as GunId) : [];
  const as: Ship = isGuns()
    ? { ...ship, guns: { ...ship.guns, mounts: ship.guns.mounts.map((g, i) => (on.includes(i) ? { ...g, gun: picked as GunId, wrecked: undefined } : g)) } }
    : { ...ship, sails: { ...ship.sails, fitted: { ...ship.sails.fitted, [state.refit!.topic!]: picked } } };
  return { ...state, me: { ...state.me, ship: state.me.ship === ship ? as : state.me.ship, laidUp: state.me.laidUp.map((s) => (s === ship ? as : s)) } };
}

// --- The list ------------------------------------------------------------------------------

/** A tile of the tray: a picture of what is in a slot, and a word or a number under it. */
function tile(picture: Picture, on: boolean, under: string, attributes: string, name: string): string {
  return `<button class="tile${on ? ' on' : ''}" ${attributes} aria-label="${name}"><img src="${portrait(picture)}" alt="" draggable="false" /><span>${under}</span></button>`;
}

/** The tray: a tile for each slot of the open part, with a picture of what is in it. */
function trayFor(ship: Ship): string {
  const { topic, gun: chosen } = state.refit!;
  const group = (name: string, tiles: string) => `<div class="group"><small>${name}</small><div>${tiles}</div></div>`;
  const does = (press: ButtonPress) => `data-press='${JSON.stringify(press)}'`;
  const wrap = (title: string, groups: string) => `<div class="tray"><button class="close" ${does({ do: 'back' })}>✕</button><h3>${title}</h3>${groups}</div>`;
  if (topic === 'hull') {
    return wrap('Hull', group('', tile(ship.kind as Picture, true, `${kindDef(ship.kind).name} hull`, 'disabled', 'Hull')));
  }
  if (!isGuns()) {
    const fitted = partOptions(ship, topic as PartSlot).find((o) => o.look === 'fitted')!;
    return wrap(titleOf(ship), group('', tile(fitted.picture, true, fitted.name, 'disabled', fitted.name)));
  }
  const { mounts } = def(ship, 'guns');
  const mine = mounts.flatMap((m, i) => (m.type === topic ? [i] : [])).sort((a, b) => mounts[b].x - mounts[a].x);
  const one = (i: number, under: string) => {
    const { gun, wrecked } = ship.guns.mounts[i];
    const attributes = `data-tile="${i}" ${does({ do: 'gun', mount: i })}`;
    const name = `${nameOf(ship, i)}: ${gun ? row(gun).name : 'empty'}`;
    return gun && !wrecked ? tile(gun, chosen === i, under, attributes, name) : `<button class="tile empty${chosen === i ? ' on' : ''}" ${attributes} aria-label="${name}"><i>${wrecked ? '✕' : '+'}</i><span>${under}</span></button>`;
  };
  const groups = topic === 'bow' ? group('Bow', mine.map((i) => one(i, '')).join('')) : topic === 'turret'
    ? mine.map((i, n) => group(n ? 'After' : 'Forward', one(i, ''))).join('')
    : ([0, 1] as const).map((side) => group(side ? 'Starboard' : 'Port', mine.filter((i) => sideOf(mounts[i]) === side).map((i, n) => one(i, topic === 'tube' ? '' : String(n + 1))).join(''))).join('');
  const all = mine.length > 1 ? `<button class="tile every${whole ? ' on' : ''}" data-every>All<b>${mine.length}</b></button>` : '';
  return wrap({ gun: 'Guns', turret: 'Turrets', tube: 'Torpedoes', battery: 'Batteries', bow: 'Bow guns' }[topic as MountType], groups + all);
}

/** What a mount is called: "Starboard gun 2", counting from the bow. */
function nameOf(ship: Ship, i: number): string {
  const { mounts } = def(ship, 'guns');
  const m = mounts[i];
  if (m.type === 'bow') return 'Bow battery';
  if (m.type === 'turret') return m.x > 0 ? 'Forward turret' : 'After turret';
  const nth = mounts.filter((o) => o.type === m.type && sideOf(o) === sideOf(m) && o.x >= m.x).length;
  return `${sideOf(m) === 0 ? 'Port' : 'Starboard'} ${m.type === 'tube' ? 'tube' : `${m.type} ${nth}`}`;
}

function titleOf(ship: Ship): string {
  const { topic, gun } = state.refit!;
  if (gun !== null) return nameOf(ship, gun);
  if (topic === 'cloth') return def(ship, 'sails').masts.length ? 'Sails' : 'Engines';
  if (topic === 'rudder') return 'Rudder';
  if (topic === 'hull') return 'Hull';
  return `All ${mountsOpen(ship).length} ${{ gun: 'guns', turret: 'turrets', tube: 'tubes', battery: 'batteries', bow: 'bow guns' }[topic as MountType]}`;
}

let laid = '';
function writeTray(): void {
  const html = traying() ? trayFor(shipShown(state)) : '';
  if (html === laid) return;
  const open = tray.querySelector('.tray') !== null;
  tray.innerHTML = laid = html;
  if (open) tray.querySelector<HTMLElement>('.tray')?.style.setProperty('animation', 'none');
}
tray.addEventListener('mouseover', (e) => {
  const on = (e.target as HTMLElement).closest<HTMLElement>('[data-tile]')?.dataset.tile;
  tiled = on === undefined ? null : Number(on);
});
tray.addEventListener('mouseleave', () => { tiled = null; });
tray.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  const on = (e.target as HTMLElement).closest<HTMLElement>('[data-tile], [data-every]');
  if (!on) return;
  whole = on.dataset.every !== undefined && !whole;
  if (on.dataset.every === undefined) return;
  sound.play('click');
  // The same as pressing the tile of the gun that was chosen, which is then no longer.
  if (state.refit!.gun !== null) press({ do: 'gun', mount: state.refit!.gun });
});

/**
 * The card of one option. Everything there is to fit is told of by this one function, in this one
 * order: what it is, its numbers, what else it does, what it needs, and what it costs. A section with
 * nothing in it is left out, and the order is never changed.
 */
function cardFor(o: Choice): string {
  const figure = ({ label, is, was, unit = '', lowIsGood = false }: Figure) => {
    const by = was === null ? 0 : +(is - was).toFixed(1);
    return `<dt>${label}</dt><dd>${tidy(is)}${unit}</dd><dd class="${by > 0 !== lowIsGood ? 'up' : 'down'}">${by ? `${by > 0 ? '+' : '−'}${tidy(Math.abs(by))}` : ''}</dd>`;
  };
  const section = (name: string, inside: string) => (inside ? `<section class="${name}">${inside}</section>` : '');
  const act = { fitted: 'Fitted', locked: 'Too big', owned: 'Fit', dear: `${gold(o.price - me().gold)} short`, buying: `Buy ${gold(o.price)}` }[o.look];
  const can = o.look === 'owned' || o.look === 'buying';
  return `<div class="panel card"><header><img src="${portrait(o.picture)}" alt="" draggable="false" /><div><h3>${o.name}</h3><small>${o.sort}</small></div></header>` +
    section('figures', o.figures.map(figure).join('')) +
    section('effects', o.effects.map((e) => `<p>${e}</p>`).join('')) +
    section('needs', o.needs.map((n) => `<p class="${n.met ? 'met' : 'unmet'}">${n.what}</p>`).join('')) +
    section('cost', `<span>${o.owned}</span><button class="act ${o.look}" ${can ? `data-act="${o.id}"` : 'disabled'}>${act}</button>`) + '</div>';
}

let written = '';
function writeList(): void {
  page.classList.toggle('listing', traying());
  let html = '';
  if (listing()) {
    const ship = shipShown(state);
    const all = options(ship);
    const told = all.find((o) => o.id === picked) ?? all.find((o) => o.look === 'fitted') ?? all[0];
    const { gun, topic, turn } = state.refit!;
    // With both turrets open it is the forward one that is looked at.
    const looked = gun ?? (topic === 'turret' ? mountsOpen(ship)[0] : null);
    // It opens on the side of the page the gun is not on.
    const right = topic !== 'hull' && (looked === null || def(ship, 'guns').mounts[looked].x * (Math.cos(turn) < 0 ? -1 : 1) <= 0);
    const status = (o: Choice) => ({ locked: 'Too big', fitted: 'Fitted', owned: 'Owned', dear: gold(o.price), buying: gold(o.price) })[o.look];
    html = `<div class="tie"></div><div class="options ${right ? 'right' : 'left'}"><div class="panel choices"><h3>${titleOf(ship)}</h3>` +
      all.map((o) => `<button class="option ${o.look}${o === told ? ' on' : ''}" data-option="${o.id}"><img src="${portrait(o.picture)}" alt="" draggable="false" /><b>${o.name}</b><span>${status(o)}</span></button>`).join('') +
      `</div>${cardFor(told)}<button class="close" data-shut>✕</button></div>`;
  }
  if (html === written) return;
  // It is only eased in when it opens, and not each time it changes.
  const open = list.querySelector('.options') !== null;
  list.innerHTML = written = html;
  if (open) list.querySelector<HTMLElement>('.options')?.style.setProperty('animation', 'none');
}

list.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  // Shutting the list goes back to the tray, or shuts both for a part with one slot.
  if ((e.target as HTMLElement).closest('[data-shut]')) {
    whole = false;
    const { gun } = state.refit!;
    if (gun !== null) press({ do: 'gun', mount: gun });
    else if (!isGuns()) press({ do: 'back' });
    return;
  }
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-option]')?.dataset.option;
  if (id) {
    picked = id;
    sound.play('click');
  }
  const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
  if (act) {
    choose(act);
    // It is what is fitted now, and that is what is shown when nothing is clicked.
    picked = null;
  }
});

// --- Clicking on the ship herself ------------------------------------------------------------

interface Part { press: ButtonPress[]; name: string; mount: number | null }
const mouse = { x: 0, y: 0, on: false };
const camera = yard['camera'];
const scene = yard['scene'];

/** The ship as yard.ts has her lying. */
function lying(ship: Ship): THREE.Matrix4 {
  const id = -10 - Object.keys(SHIPS).indexOf(ship.kind) - (state.refit!.looking ? 50 : 0);
  return shipMatrix({ ...ship, id, pos: { ...ship.pos, x: 0, y: 0 }, heading: 0, hull: { ...ship.hull, sinking: 0 } }, state.now / 1000);
}

/** Where a place on her is on the page, and how many pixels a metre is there. */
function onPage(base: THREE.Matrix4, x: number, y: number, high: number): { x: number; y: number; metre: number } {
  const at = new THREE.Vector3(x, high, y).applyMatrix4(base);
  const metre = innerHeight / 2 / Math.tan((camera.fov * Math.PI) / 360) / at.distanceTo(camera.position);
  at.project(camera);
  return { x: ((at.x + 1) / 2) * innerWidth, y: ((1 - at.y) / 2) * innerHeight, metre };
}

/** The part of the ship under the mouse. A gun comes before the rudder, and that before the sails. */
function partUnder(ship: Ship): Part | null {
  if (!mouse.on || state.refit!.menu || isForSale(state)) return null;
  const base = lying(ship);
  const off = (x: number, y: number, high: number, reach: number) => {
    const at = onPage(base, x, y, high);
    return Math.hypot(at.x - mouse.x, at.y - mouse.y) / Math.max(13, reach * at.metre);
  };
  const d = def(ship, 'guns');
  const side = Math.sign(camera.position.z);
  let best: Part | null = null;
  let least = 1;
  d.mounts.forEach((m, i) => {
    const out = ship.guns.mounts[i].gun ? 0.8 : 0;
    // One on her far side gives way to one on the near.
    const o = off(m.x + Math.cos(m.face) * out, m.y + Math.sin(m.face) * out, gunHeight(ship.kind as ShipId, m) + 0.6, 1.5) * (m.y * side < -0.1 ? 1.4 : 1);
    if (o >= least) return;
    least = o;
    const { gun } = ship.guns.mounts[i];
    best = { press: [{ do: 'open', topic: m.type }, { do: 'gun', mount: i }], name: `${nameOf(ship, i)}: ${gun ? row(gun).name.toLowerCase() : 'empty'}`, mount: i };
  });
  // Close in, a click anywhere but on a gun goes back.
  if (best || state.refit!.topic) return best;
  const { length, height } = def(ship, 'hull');
  if (off(-length * 0.48, 0, 1.4, 3) < 1) return { press: [{ do: 'open', topic: 'rudder' }], name: 'Rudder', mount: null };
  const { masts } = def(ship, 'sails');
  const drives = masts.length ? masts.flatMap((m) => [1, 2].map((n) => [m.x, height + m.yard * n * 0.85, m.yard * 0.45])) : [[3.4, 6.5, 2], [-7.8, 6.5, 2]];
  if (drives.some(([x, high, reach]) => off(x, 0, high, reach) < 1)) return { press: [{ do: 'open', topic: 'cloth' }], name: masts.length ? 'Sails' : 'Engines', mount: null };
  return null;
}

let under: Part | null = null;
let down = { x: 0, y: 0 };
window.addEventListener('mousemove', (e) => Object.assign(mouse, { x: e.clientX, y: e.clientY, on: e.target === canvas }));
canvas.addEventListener('mousedown', (e) => { down = { x: e.clientX, y: e.clientY }; });
// `listen` has already asked for whatever is open to be shut, so what was clicked opens after that.
window.addEventListener('mouseup', (e) => {
  if (e.button !== 0 || e.target !== canvas || Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 4) return;
  Object.assign(mouse, { x: e.clientX, y: e.clientY, on: true });
  partUnder(shipShown(state))?.press.forEach(press);
});

/** A glow laid over each gun that is pointed at or that the list is for. */
const GLOW = new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const glows = new Map<string, THREE.Object3D>();
function glow(ship: Ship): void {
  for (const g of glows.values()) g.visible = false;
  // While an option is tried it is shown as it will look.
  const on = new Set([under?.mount, tiled].filter((i) => i != null));
  if (listing() && isGuns() && trying() === state) for (const i of mountsOpen(ship)) on.add(i);
  const base = lying(ship);
  for (const i of on) {
    const { gun, train } = ship.guns.mounts[i];
    if (!gun) continue;
    let g = glows.get(`${i} ${gun}`);
    if (!g) {
      g = buildGun(gun);
      g.traverse((o) => { if (o instanceof THREE.Mesh) { o.material = GLOW; o.castShadow = false; } });
      g.matrixAutoUpdate = false;
      glows.set(`${i} ${gun}`, g);
      scene.add(g);
    }
    const m = def(ship, 'guns').mounts[i];
    g.visible = true;
    g.matrix.multiplyMatrices(base, matrix(m.x, m.y, gunHeight(ship.kind as ShipId, m), m.face + train));
  }
}

/** Draw the line from what the list is for to the list. */
function tie(ship: Ship): void {
  const line = list.querySelector<HTMLElement>('.tie');
  const box = list.querySelector('.options');
  if (!line || !box) return;
  const { topic, gun } = state.refit!;
  line.hidden = isGuns() && gun === null;
  line.style.display = line.hidden ? 'none' : '';
  const { length, height } = def(ship, 'hull');
  const mast = [...def(ship, 'sails').masts].sort((a, b) => b.yard - a.yard)[0];
  const m = gun === null ? null : def(ship, 'guns').mounts[gun];
  const at = onPage(lying(ship), ...(m ? [m.x, m.y, gunHeight(ship.kind as ShipId, m) + 1] : topic === 'rudder' ? [-length * 0.48, 0, 0.8] : topic === 'hull' ? [length * 0.3, 0, 1.5] : mast ? [mast.x, 0, height + mast.yard] : [-7.8, 0, 8]) as [number, number, number]);
  const { left, right, top } = box.getBoundingClientRect();
  const to = { x: box.classList.contains('right') ? left : right, y: top + 32 };
  line.style.width = `${Math.hypot(to.x - at.x, to.y - at.y)}px`;
  line.style.transform = `translate(${at.x}px, ${at.y}px) rotate(${Math.atan2(to.y - at.y, to.x - at.x)}rad)`;
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  // It is always open here.
  if (!state.refit) state = showRefit(state, true);
  const { state: next, outputs } = update(state, { now, world: sent(), you: me().id, events: [], keyPresses: queue.splice(0), viewport: viewport() });
  state = next;
  for (const output of outputs) {
    if ('send' in output) applyCommand(game, me(), output.send);
    else if ('play' in output) sound.play(output.play);
    else sound.toggleMute();
  }
  if (document.activeElement !== purse) purse.value = String(me().gold);
  picker.value = me().ship.kind;
  if (!traying() || !isGuns() || state.refit!.gun !== null) whole = false;
  if (!traying()) tiled = null;
  // Another slot starts from what is fitted to it.
  const slot = listing() ? `${shipShown(state).id} ${state.refit!.topic} ${state.refit!.gun} ${whole}` : '';
  if (slot !== shown) picked = null;
  shown = slot;
  const ship = shipShown(state);
  under = partUnder(ship);
  canvas.classList.toggle('over', under !== null);
  hint.hidden = !under;
  if (under) {
    hint.textContent = under.name;
    hint.style.transform = `translate(${mouse.x + 14}px, ${mouse.y - 34}px)`;
  }
  glow(ship);
  writeTray();
  writeList();
  yard.show(trying());
  if (!state.refit!.menu) tie(ship);
  showMessages(find('messages'), state);
}

for (const [id, ship] of Object.entries(SHIPS)) picker.add(new Option(ship.name, id));
picker.onchange = () => { start(picker.value as KindId); picker.blur(); };
purse.oninput = () => { me().gold = Number(purse.value); };
start('brig');
requestAnimationFrame(frame);
