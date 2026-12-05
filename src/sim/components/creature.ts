import type { Person } from './place.ts';
import { create, each, remove } from '../entities.ts';
import type { With } from '../entities.ts';
import { hurtPlayer } from '../components/fighter.ts';
import type { Game, World } from '../game.ts';
import { HOME, islandRadius, nearIsland } from '../islands.ts';
import { def, has, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import type { WeaponDef } from '../kinds/weapons.ts';
import { makeRng, TAU } from '../math.ts';
import { face } from './heading.ts';
import { hurt, mend, unhurt } from './health.ts';
import { leaveLoot } from './loot.ts';
import { place, shift } from './pos.ts';
import { isAboard, isSwimming } from './place.ts';

// Creature: something wild that lives at a spot and fights whoever comes near.
//
// It ambles about its home until a person on foot comes within its notice. Then it
// chases, and telegraphs its attack with a short wind-up, so stepping back out of
// reach (or into the sea, where it won't follow) is always an option. It gives up
// when led too far from home, and goes back there to recover.

export interface CreatureDef {
  /** Metres a second when it means it. */
  speed: number;
  /** What one blow takes off a person. */
  damage: number;
  /** How far its attack reaches beyond its own body. */
  reach: number;
  /** Seconds it rears back before the blow lands. */
  windup: number;
  /** Seconds before it can attack again. */
  cooldown: number;
  /** It notices a person within this distance. */
  aggro: number;
  /** It gives up once the person is this far from its home spot. */
  leash: number;
}

export type CreatureState = 'idle' | 'chase' | 'windup' | 'recover' | 'return';

export interface Creature {
  state: CreatureState;
  /** Counts down in idle, windup and recover. */
  timer: number;
  /** Where it lives, and where it is ambling to while idle. */
  homeX: number;
  homeY: number;
  goalX: number;
  goalY: number;
  /** Which spawn point it came from. */
  spawn: number;
}

/** A place a creature lives. Another comes some time after the one there is killed. */
export interface CreatureSpawn {
  kind: KindId;
  x: number;
  y: number;
  /** Seconds until another arrives; 0 while its creature is alive. */
  respawn: number;
}

/** Everything a creature has. */
export type CreatureEntity = With<'pos' | 'heading' | 'health' | 'creature'>;

/** Seconds a spawn point stays empty after its creature is killed. */
const RESPAWN_TIME = 45;
/** ...and only once nobody is standing within this of it, in metres. */
const RESPAWN_CLEARANCE = 30;

/** Every creature in the world, oldest first. */
export function creatures(world: World): Generator<CreatureEntity> {
  return each(world, 'pos', 'heading', 'health', 'creature');
}

/** Where creatures live on the home island: crabs round the beach, boars in the interior, gulls over the shallows. */
export function homeSpawns(): CreatureSpawn[] {
  const isl = HOME.island;
  const rng = makeRng(7);
  const out: CreatureSpawn[] = [];
  const place = (kind: KindId, angle: number, f: number) => {
    const r = islandRadius(isl, angle) * f;
    out.push({ kind, x: isl.x + Math.cos(angle) * r, y: isl.y + Math.sin(angle) * r, respawn: 0 });
  };
  // Keep the stretch of beach by the pier clear so a new player isn't jumped on arrival.
  const pierAngle = Math.atan2(HOME.pier.y1 - isl.y, HOME.pier.x1 - isl.x);
  for (let i = 0; i < 7; i++) {
    const a = pierAngle + 0.6 + ((TAU - 1.2) * (i + rng() * 0.6)) / 7;
    place('crab', a, 0.86 + rng() * 0.08);
  }
  for (let i = 0; i < 4; i++) {
    place('boar', (TAU * (i + rng() * 0.7)) / 4, 0.25 + rng() * 0.3);
  }
  // Gulls keep to the far side of the island from the pier, just off the beach.
  for (let i = 0; i < 3; i++) {
    place('gull', pierAngle + Math.PI + (i - 1) * 1.3 + (rng() - 0.5) * 0.5, 1.08 + rng() * 0.1);
  }
  return out;
}

/** A creature arrives at its spawn point. */
export function spawnCreature(game: Game, spawnIndex: number): CreatureEntity {
  const s = game.creatureSpawns[spawnIndex];
  const heading = game.rng() * TAU;
  const timer = game.rng() * 3;
  s.respawn = 0;
  return create(game, s.kind, {
    pos: { x: s.x, y: s.y },
    heading,
    health: unhurt(kindDef(s.kind).health!),
    creature: { state: 'idle', timer, homeX: s.x, homeY: s.y, goalX: s.x, goalY: s.y, spawn: spawnIndex },
  }) as CreatureEntity;
}

/** A creature on foot never leaves dry ground: a step is only taken if it lands on an island. */
function moveToward(e: CreatureEntity, tx: number, ty: number, speed: number, dt: number): void {
  const dx = tx - e.pos.x;
  const dy = ty - e.pos.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-3) return;
  face(e, Math.atan2(dy, dx));
  const step = Math.min(d, speed * dt);
  const nx = e.pos.x + (dx / d) * step;
  const ny = e.pos.y + (dy / d) * step;
  const body = def(e, 'body');
  if (body.flies || nearIsland(nx, ny, -body.radius)) place(e.pos, nx, ny);
}

/** Who a creature has eyes for: the nearest person ashore within its leash, else the nearest ashore at all. */
function quarry(game: Game, e: CreatureEntity): Person | null {
  const { leash } = def(e, 'creature');
  let best: Person | null = null;
  let bestD = Infinity;
  for (const p of game.players) {
    const c = p.person;
    if (isAboard(c)) continue;
    const far = Math.hypot(c.pos.x - e.creature.homeX, c.pos.y - e.creature.homeY) >= leash;
    const d = Math.hypot(c.pos.x - e.pos.x, c.pos.y - e.pos.y) + (far ? 1e6 : 0);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Stands in when there is nobody ashore to notice. */
const NOWHERE = { x: 1e9, y: 1e9 };

function stepCreature(game: Game, e: CreatureEntity, dt: number): void {
  const prey = quarry(game, e);
  const c = prey?.pos ?? NOWHERE;
  const k = def(e, 'creature');
  const body = def(e, 'body');
  const m = e.creature;
  const { pos } = e;
  const dist = Math.hypot(c.x - pos.x, c.y - pos.y);
  const gap = dist - body.radius; // distance from its body to the person's centre
  // Fair game: off the ship, and not so far from the creature's home that it would give up anyway.
  const fair = !!prey && !isAboard(prey) && !(body.flies && isSwimming(prey)) && Math.hypot(c.x - m.homeX, c.y - m.homeY) < k.leash;

  switch (m.state) {
    case 'idle':
      m.timer -= dt;
      if (m.timer <= 0) {
        m.timer = 2 + game.rng() * 4;
        const a = game.rng() * TAU;
        const r = game.rng() * 5;
        m.goalX = m.homeX + Math.cos(a) * r;
        m.goalY = m.homeY + Math.sin(a) * r;
      }
      moveToward(e, m.goalX, m.goalY, k.speed * 0.35, dt);
      if (fair && dist < k.aggro) m.state = 'chase';
      break;

    case 'chase':
      if (!fair || dist > k.aggro * 2.5) {
        m.state = 'return';
      } else if (gap < k.reach) {
        m.state = 'windup';
        m.timer = k.windup;
        face(e, Math.atan2(c.y - pos.y, c.x - pos.x));
      } else {
        moveToward(e, c.x, c.y, k.speed, dt);
      }
      break;

    case 'windup':
      m.timer -= dt;
      if (m.timer <= 0) {
        // The blow lands only if the person is still in front of it.
        if (prey && gap < k.reach * 1.3) hurtPlayer(game, pos, k.damage, prey);
        m.state = 'recover';
        m.timer = k.cooldown;
      }
      break;

    case 'recover':
      m.timer -= dt;
      // One on the wing doesn't wait within reach: it wheels away, and comes round again.
      if (body.flies && dist < 1e6) moveToward(e, pos.x * 2 - c.x, pos.y * 2 - c.y, k.speed * 0.5, dt);
      if (m.timer <= 0) m.state = 'chase';
      break;

    case 'return':
      moveToward(e, m.homeX, m.homeY, k.speed, dt);
      if (Math.hypot(pos.x - m.homeX, pos.y - m.homeY) < 1) {
        m.state = 'idle';
        mend(e.health, def(e, 'health'));
      } else if (fair && dist < k.aggro * 0.6) {
        m.state = 'chase';
      }
      break;
  }
}

/** Every creature does what its state says: wander, chase, strike, recover or go home. */
export function stepCreatures(game: Game, dt: number): void {
  for (const e of creatures(game)) stepCreature(game, e, dt);
}

/** Every creature that is after someone gives up and goes home. For when the one they were after has died. */
export function callOff(game: Game): void {
  for (const e of creatures(game)) if (e.creature.state !== 'idle') e.creature.state = 'return';
}

/** A creature has died: it leaves what it leaves, and its spawn point starts counting. */
function die(game: Game, e: CreatureEntity): void {
  game.events.push({ type: 'creature-die', x: e.pos.x, y: e.pos.y });
  if (has(e, 'loot')) leaveLoot(game, e, e.pos.x, e.pos.y);
  game.creatureSpawns[e.creature.spawn].respawn = RESPAWN_TIME;
  remove(e);
}

/** A blow has landed on a creature, from the direction (dx, dy). Returns true if it killed it. */
export function strike(game: Game, e: CreatureEntity, weapon: WeaponDef, dx: number, dy: number): boolean {
  const dead = hurt(e.health, weapon.damage);
  game.events.push({ type: 'creature-hit', x: e.pos.x, y: e.pos.y });
  if (dead) {
    die(game, e);
    return true;
  }
  // Being hit always gets its attention, and shoves it back. A light weapon only makes
  // it flinch: enough to feel the blow land, not enough to push it out of its own reach
  // and stop it fighting back. A heavy one does stop it, for a moment.
  const d = Math.hypot(dx, dy) || 1;
  const facing = e.heading;
  moveToward(e, e.pos.x + (dx / d) * 2, e.pos.y + (dy / d) * 2, weapon.knockback / (1 / 20), 1 / 20);
  face(e, facing); // thrown back, not turned round
  const m = e.creature;
  if (weapon.stagger > 0) {
    m.timer = m.state === 'recover' ? Math.max(m.timer, weapon.stagger) : weapon.stagger;
    m.state = 'recover';
  } else if (m.state === 'idle' || m.state === 'return') m.state = 'chase';
  return false;
}

/** Bodies don't overlap: creatures shuffle apart, and can't stand on a person. */
export function separateCreatures(game: Game): void {
  const all = [...creatures(game)];
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    const ab = def(a, 'body');
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j];
      const bb = def(b, 'body');
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const min = ab.radius + bb.radius;
      // One in the air passes over one on the ground.
      if (d >= min || !ab.flies !== !bb.flies) continue;
      const push = (min - d) / 2;
      shift(a.pos, -(dx / d) * push, -(dy / d) * push);
      shift(b.pos, (dx / d) * push, (dy / d) * push);
    }
    for (const p of game.players) {
      const c = p.person;
      if (isAboard(c) || ab.flies) continue;
      const dx = a.pos.x - c.pos.x;
      const dy = a.pos.y - c.pos.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const min = ab.radius + 0.5;
      if (d < min && nearIsland(c.pos.x + (dx / d) * min, c.pos.y + (dy / d) * min, -ab.radius)) {
        place(a.pos, c.pos.x + (dx / d) * min, c.pos.y + (dy / d) * min);
      }
    }
  }
}

/** Empty spawn points refill once everyone has moved on. */
export function respawnCreatures(game: Game, dt: number): void {
  for (let i = 0; i < game.creatureSpawns.length; i++) {
    const s = game.creatureSpawns[i];
    if (s.respawn <= 0) continue;
    s.respawn -= dt;
    if (s.respawn > 0) continue;
    if (game.players.some((p) => !isAboard(p.person) && Math.hypot(p.person.pos.x - s.x, p.person.pos.y - s.y) < RESPAWN_CLEARANCE)) s.respawn = 5;
    else spawnCreature(game, i);
  }
}
