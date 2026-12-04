import type { Character } from './character.ts';
import { looseBullet } from './components/bullet.ts';
import { callOff, creatures, strike } from './components/creature.ts';
import type { CreatureEntity } from './components/creature.ts';
import { dropItems } from './components/stack.ts';
import type { Game } from './game.ts';
import { HOME } from './islands.ts';
import { ITEMS, storageStacks, wieldedItem } from './items.ts';
import type { ItemId } from './items.ts';
import { def } from './kinds.ts';
import { WEAPONS } from './kinds/weapons.ts';
import type { WeaponDef } from './kinds/weapons.ts';
import { wrapAngle } from './math.ts';

// A person fighting on foot, and being hurt.
//
// Combat is hands-on, like the sailing: you face a thing and swing at it. What a swing
// does (damage, reach, pace, arc, shove) belongs to the weapon: see kinds/weapons.ts.
// What fights back is in components/creature.ts.

/** Turn to face a creature this far beyond reach when swinging without an aim, in metres. */
const AIM_ASSIST = 1.2;
/** Seconds out of trouble before wounds start to mend. */
const REGEN_DELAY = 6;
/** Health a second once they do. */
const REGEN_RATE = 4;
/** Where a shot leaves from: this far in front of the middle of whoever looses it. */
const MUZZLE = 1.2;

/** A person has died: what they carried lies where they fell, and they are back on the home beach, whole. */
function killPlayer(game: Game, c: Character): void {
  game.events.push({ type: 'player-die', x: c.x, y: c.y, player: game.players.find((p) => p.character === c)?.id ?? -1 });
  // Everything they carried is left where they fell.
  for (const { id, qty } of storageStacks(c.pack)) dropItems(game, c.x, c.y, id, qty, 1.2);
  c.pack.items = {};
  c.x = HOME.spawn.x;
  c.y = HOME.spawn.y;
  c.vx = 0;
  c.vy = 0;
  c.facing = HOME.spawn.facing;
  c.hp = c.maxHp;
  c.sinceHurt = 99;
  callOff(game);
}

/** A blow lands on a person, struck from a point: it hurts, and knocks them back a step. */
export function hurtPlayer(game: Game, from: { x: number; y: number }, damage: number, c: Character): void {
  c.hp -= damage;
  c.sinceHurt = 0;
  const a = Math.atan2(c.y - from.y, c.x - from.x);
  c.vx += Math.cos(a) * 5;
  c.vy += Math.sin(a) * 5;
  game.events.push({ type: 'player-hit', x: c.x, y: c.y });
  if (c.hp <= 0) killPlayer(game, c);
}

/** Loose a shot, or a fan of them, the way the person faces. */
function shoot(game: Game, c: Character, item: ItemId, weapon: WeaponDef): void {
  const { speed, spread, count = 1 } = weapon.projectile!;
  const x = c.x + Math.cos(c.facing) * MUZZLE;
  const y = c.y + Math.sin(c.facing) * MUZZLE;
  for (let i = 0; i < count; i++) {
    const dir = c.facing + (game.rng() * 2 - 1) * spread;
    // Pellets fired together don't fly as one: some are quicker than others. Each still goes as far.
    const v = speed * (count > 1 ? 0.85 + game.rng() * 0.3 : 1);
    looseBullet(game, item, x, y, Math.cos(dir) * v, Math.sin(dir) * v, (weapon.reach - MUZZLE) / v);
  }
  game.events.push({ type: 'shoot', x, y, dir: c.facing, item });
}

/** A person's attack. A swing hits everything in an arc in front of them; a ranged weapon looses a shot. */
function swing(game: Game, c: Character, aim?: number): void {
  const item = wieldedItem(c.pack);
  const weapon = item ? ITEMS[item].weapon! : WEAPONS.fists;
  const { reach } = weapon;

  // Turn to where the person aimed. With no aim given, face the nearest creature in range.
  let nearest: CreatureEntity | null = null;
  let best = reach + AIM_ASSIST;
  if (aim !== undefined) c.facing = aim;
  else for (const m of creatures(game)) {
    const d = Math.hypot(m.pos.x - c.x, m.pos.y - c.y) - def(m, 'body').radius;
    if (d < best) {
      best = d;
      nearest = m;
    }
  }
  if (nearest) c.facing = Math.atan2(nearest.pos.y - c.y, nearest.pos.x - c.x);

  c.swingCooldown = weapon.swingTime;
  c.sinceSwing = 0;
  c.swings++;
  if (item && weapon.projectile) {
    shoot(game, c, item, weapon);
    return;
  }
  game.events.push({ type: 'swing', x: c.x, y: c.y, dir: c.facing, armed: weapon.style !== 'fist' });

  for (const m of creatures(game)) {
    const dx = m.pos.x - c.x;
    const dy = m.pos.y - c.y;
    if (Math.hypot(dx, dy) - def(m, 'body').radius > reach) continue;
    if (Math.abs(wrapAngle(Math.atan2(dy, dx) - c.facing)) > weapon.arc) continue;
    strike(game, m, weapon, dx, dy);
  }
}

/** Is the person somewhere they can fight? Not aboard, and not swimming. */
export function canFight(c: Character): boolean {
  return !c.aboard && !c.swimming;
}

/** Everyone's fighting arm: it recovers from the last swing, wounds mend once out of trouble, and whoever is holding the button swings. */
export function stepFighters(game: Game, dt: number): void {
  for (const p of game.players) {
    const c = p.character;
    c.swingCooldown = Math.max(0, c.swingCooldown - dt);
    c.sinceSwing += dt;
    c.sinceHurt += dt;
    if (c.sinceHurt > REGEN_DELAY) c.hp = Math.min(c.maxHp, c.hp + REGEN_RATE * dt);
    if (p.input.attack && c.swingCooldown === 0 && canFight(c)) swing(game, c, Number.isFinite(p.input.aim) ? p.input.aim : undefined);
  }
}
