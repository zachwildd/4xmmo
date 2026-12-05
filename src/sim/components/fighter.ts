import { each } from '../entities.ts';
import type { Game } from '../game.ts';
import { HOME } from '../islands.ts';
import { ITEMS, wieldedItem } from '../items.ts';
import type { ItemId } from '../items.ts';
import { def } from '../kinds.ts';
import { WEAPONS } from '../kinds/weapons.ts';
import type { WeaponDef } from '../kinds/weapons.ts';
import { wrapAngle } from '../math.ts';
import { looseBullet } from './bullet.ts';
import { callOff, creatures, strike } from './creature.ts';
import type { CreatureEntity } from './creature.ts';
import { face } from './heading.ts';
import { heal, hurt, mend } from './health.ts';
import { IDLE } from './intent.ts';
import { push } from './motion.ts';
import { isAboard, isSwimming, putAshore } from './place.ts';
import type { Person } from './place.ts';
import { spill } from './stack.ts';

// Fighter: a person fighting on foot, and being hurt.
//
// Combat is hands-on, like the sailing: you face a thing and swing at it. What a swing
// does (damage, reach, pace, arc, shove) belongs to the weapon: see kinds/weapons.ts.
// What fights back is in creature.ts.

export interface Fighter {
  /** Seconds until they can swing again. */
  swingCooldown: number;
  /** Seconds since the last swing. */
  sinceSwing: number;
  /** How many swings so far. Fists alternate: even swings are the right hand, odd the left. */
  swings: number;
  /** What is in their hand, for everyone to see. What else they carry is their own business. */
  wielding: ItemId | null;
}

/** A fighter new to the world: rested, and empty-handed until the first step says otherwise. */
export function newFighter(): Fighter {
  return { swingCooldown: 0, sinceSwing: 99, swings: 0, wielding: null };
}

/** Turn to face a creature this far beyond reach when swinging without an aim, in metres. */
const AIM_ASSIST = 1.2;
/** Seconds out of trouble before wounds start to mend. */
const REGEN_DELAY = 6;
/** Health a second once they do. */
const REGEN_RATE = 4;
/** Where a shot leaves from: this far in front of the middle of whoever looses it. */
const MUZZLE = 1.2;

/** A person has died: what they carried lies where they fell, and they are back on the home beach, whole. */
function killPlayer(game: Game, c: Person): void {
  game.events.push({ type: 'player-die', x: c.pos.x, y: c.pos.y, player: c.owner ?? -1 });
  // Everything they carried is left where they fell.
  spill(game, c.storage, c.pos.x, c.pos.y, 1.2);
  putAshore(c, HOME.spawn.x, HOME.spawn.y, HOME.spawn.facing);
  mend(c.health, def(c, 'health'));
  callOff(game);
}

/** A blow lands on a person, struck from a point: it hurts, and knocks them back a step. */
export function hurtPlayer(game: Game, from: { x: number; y: number }, damage: number, c: Person): void {
  const dead = hurt(c.health, damage);
  const a = Math.atan2(c.pos.y - from.y, c.pos.x - from.x);
  push(c.motion, Math.cos(a) * 5, Math.sin(a) * 5);
  game.events.push({ type: 'player-hit', x: c.pos.x, y: c.pos.y });
  if (dead) killPlayer(game, c);
}

/** Loose a shot, or a fan of them, the way the person faces. */
function shoot(game: Game, c: Person, item: ItemId, weapon: WeaponDef): void {
  const { speed, spread, count = 1 } = weapon.projectile!;
  const x = c.pos.x + Math.cos(c.heading) * MUZZLE;
  const y = c.pos.y + Math.sin(c.heading) * MUZZLE;
  for (let i = 0; i < count; i++) {
    const dir = c.heading + (game.rng() * 2 - 1) * spread;
    // Pellets fired together don't fly as one: some are quicker than others. Each still goes as far.
    const v = speed * (count > 1 ? 0.85 + game.rng() * 0.3 : 1);
    looseBullet(game, item, x, y, Math.cos(dir) * v, Math.sin(dir) * v, (weapon.reach - MUZZLE) / v);
  }
  game.events.push({ type: 'shoot', x, y, dir: c.heading, item });
}

/** A person's attack. A swing hits everything in an arc in front of them; a ranged weapon looses a shot. */
function swing(game: Game, c: Person, aim?: number): void {
  const item = wieldedItem(c.storage);
  const weapon = item ? ITEMS[item].weapon! : WEAPONS.fists;
  const { reach } = weapon;

  // Turn to where the person aimed. With no aim given, face the nearest creature in range.
  let nearest: CreatureEntity | null = null;
  let best = reach + AIM_ASSIST;
  if (aim !== undefined) face(c, aim);
  else for (const m of creatures(game)) {
    const d = Math.hypot(m.pos.x - c.pos.x, m.pos.y - c.pos.y) - def(m, 'body').radius;
    if (d < best) {
      best = d;
      nearest = m;
    }
  }
  if (nearest) face(c, Math.atan2(nearest.pos.y - c.pos.y, nearest.pos.x - c.pos.x));

  c.fighter.swingCooldown = weapon.swingTime;
  c.fighter.sinceSwing = 0;
  c.fighter.swings++;
  if (item && weapon.projectile) {
    shoot(game, c, item, weapon);
    return;
  }
  game.events.push({ type: 'swing', x: c.pos.x, y: c.pos.y, dir: c.heading, armed: weapon.style !== 'fist' });

  for (const m of creatures(game)) {
    const dx = m.pos.x - c.pos.x;
    const dy = m.pos.y - c.pos.y;
    if (Math.hypot(dx, dy) - def(m, 'body').radius > reach) continue;
    if (Math.abs(wrapAngle(Math.atan2(dy, dx) - c.heading)) > weapon.arc) continue;
    strike(game, m, weapon, dx, dy);
  }
}

/** Is the person somewhere they can fight? Not aboard, and not swimming. */
export function canFight(c: Person): boolean {
  return !isAboard(c) && !isSwimming(c);
}

/** Everyone's fighting arm: it recovers from the last swing, wounds mend once out of trouble, and whoever is holding the button swings. */
export function stepFighters(game: Game, dt: number): void {
  for (const c of each(game, 'pos', 'heading', 'motion', 'health', 'storage', 'place', 'fighter', 'thrower')) {
    const f = c.fighter;
    const intent = c.intent ?? IDLE;
    f.swingCooldown = Math.max(0, f.swingCooldown - dt);
    f.sinceSwing += dt;
    f.wielding = wieldedItem(c.storage);
    if (c.health.sinceHurt > REGEN_DELAY) heal(c.health, def(c, 'health'), REGEN_RATE * dt);
    if (intent.attack && f.swingCooldown === 0 && canFight(c)) swing(game, c, intent.aim);
  }
}
