import type { Character } from './character.ts';
import { dropItems } from './components/stack.ts';
import type { Game } from './game.ts';
import { FISTS, storageStacks, wieldedItem } from './items.ts';
import { ITEMS } from './items.ts';
import type { ItemId, WeaponDef } from './items.ts';
import { makeRng, TAU, wrapAngle } from './math.ts';
import { HOME, islandRadius, nearIsland } from './islands.ts';
import type { Island } from './islands.ts';

// Land creatures and the fighting that goes with them.
//
// Combat is hands-on, like the sailing: you face a thing and swing at it. A
// monster telegraphs its attack with a short wind-up, so stepping back out of
// reach (or into the sea, where they won't follow) is always an option.

// --- Kinds -----------------------------------------------------------------------

export interface DropRoll {
  item: ItemId;
  /** Chance this item drops at all. */
  chance: number;
  min: number;
  max: number;
}

export interface MonsterKind {
  name: string;
  maxHp: number;
  /** Body radius in metres. */
  radius: number;
  speed: number;
  damage: number;
  /** How far its attack reaches beyond its own body. */
  reach: number;
  /** Seconds it rears back before the blow lands. */
  windup: number;
  /** Seconds before it can attack again. */
  cooldown: number;
  /** It notices the player within this distance. */
  aggro: number;
  /** It gives up once the player is this far from its home spot. */
  leash: number;
  /**
   * It is on the wing. It goes over water as freely as over land, passes over
   * whatever is on the ground, and wheels away after each attack instead of
   * standing its ground. It leaves a swimmer alone.
   */
  flies?: boolean;
  drops: DropRoll[];
}

/** Slow, tough-shelled and found on beaches. A first thing to punch. */
export const CRAB: MonsterKind = {
  name: 'Crab',
  maxHp: 20,
  radius: 0.7,
  speed: 2.6,
  damage: 5,
  reach: 0.9,
  windup: 0.45,
  cooldown: 1.1,
  aggro: 7,
  leash: 22,
  drops: [
    { item: 'crabmeat', chance: 1, min: 1, max: 2 },
    { item: 'shell', chance: 0.4, min: 1, max: 1 },
  ],
};

/** Lives inland, hits hard and nearly keeps pace with a running person. */
export const BOAR: MonsterKind = {
  name: 'Boar',
  maxHp: 50,
  radius: 0.9,
  speed: 5.6,
  damage: 12,
  reach: 1.1,
  windup: 0.55,
  cooldown: 1.4,
  aggro: 11,
  leash: 40,
  drops: [
    { item: 'hide', chance: 1, min: 1, max: 1 },
    { item: 'tusk', chance: 0.5, min: 1, max: 2 },
  ],
};

/**
 * Lives over the shallows and swoops on anyone walking the beach. A peck does
 * little, and it is gone again before a fist can answer: quicker than a person
 * runs, and easy to kill for anyone who can reach it.
 */
export const GULL: MonsterKind = {
  name: 'Seagull',
  maxHp: 12,
  radius: 0.5,
  speed: 8,
  damage: 4,
  reach: 0.9,
  windup: 0.4,
  cooldown: 2,
  aggro: 10,
  leash: 30,
  flies: true,
  drops: [{ item: 'feather', chance: 1, min: 1, max: 3 }],
};

/** Every kind there is, for anything that needs to know one by name. */
export const MONSTER_KINDS: MonsterKind[] = [CRAB, BOAR, GULL];

// --- State ---------------------------------------------------------------------

export type MonsterState = 'idle' | 'chase' | 'windup' | 'recover' | 'return';

export interface Monster {
  id: number;
  kind: MonsterKind;
  x: number;
  y: number;
  facing: number;
  hp: number;
  state: MonsterState;
  /** Counts down in idle / windup / recover. */
  timer: number;
  /** Where it lives, and where it is ambling to while idle. */
  homeX: number;
  homeY: number;
  goalX: number;
  goalY: number;
  /** Seconds since it was last hit (for the flash). */
  sinceHurt: number;
  /** Which spawn point it came from. */
  spawn: number;
}

/** A place a monster lives. It comes back some time after it is killed. */
export interface MonsterSpawn {
  kind: MonsterKind;
  x: number;
  y: number;
  /** Seconds until it respawns; 0 while its monster is alive. */
  respawn: number;
}

// --- Player combat tuning ----------------------------------------------------------
export const PLAYER_MAX_HP = 100;
// What a swing does (damage, reach, pace, arc, shove) belongs to the weapon: see items.ts.
const AIM_ASSIST = 1.2; // turn to face a monster this far beyond reach when swinging
const REGEN_DELAY = 6;
const REGEN_RATE = 4; // hp per second once out of trouble
const RESPAWN_TIME = 45;
const RESPAWN_CLEARANCE = 30; // ...and only while the player isn't standing there

/** Where creatures live on the home island: crabs round the beach, boars in the interior, gulls over the shallows. */
export function homeSpawns(): MonsterSpawn[] {
  const isl = HOME.island;
  const rng = makeRng(7);
  const out: MonsterSpawn[] = [];
  const place = (kind: MonsterKind, angle: number, f: number) => {
    const r = islandRadius(isl, angle) * f;
    out.push({ kind, x: isl.x + Math.cos(angle) * r, y: isl.y + Math.sin(angle) * r, respawn: 0 });
  };
  // Keep the stretch of beach by the pier clear so a new player isn't jumped on arrival.
  const pierAngle = Math.atan2(HOME.pier.y1 - isl.y, HOME.pier.x1 - isl.x);
  for (let i = 0; i < 7; i++) {
    const a = pierAngle + 0.6 + ((TAU - 1.2) * (i + rng() * 0.6)) / 7;
    place(CRAB, a, 0.86 + rng() * 0.08);
  }
  for (let i = 0; i < 4; i++) {
    place(BOAR, (TAU * (i + rng() * 0.7)) / 4, 0.25 + rng() * 0.3);
  }
  // Gulls keep to the far side of the island from the pier, just off the beach.
  for (let i = 0; i < 3; i++) {
    place(GULL, pierAngle + Math.PI + (i - 1) * 1.3 + (rng() - 0.5) * 0.5, 1.08 + rng() * 0.1);
  }
  return out;
}

export function spawnMonster(game: Game, spawnIndex: number): Monster {
  const s = game.monsterSpawns[spawnIndex];
  const m: Monster = {
    id: game.nextId++,
    kind: s.kind,
    x: s.x,
    y: s.y,
    facing: game.rng() * TAU,
    hp: s.kind.maxHp,
    state: 'idle',
    timer: game.rng() * 3,
    homeX: s.x,
    homeY: s.y,
    goalX: s.x,
    goalY: s.y,
    sinceHurt: 99,
    spawn: spawnIndex,
  };
  s.respawn = 0;
  game.monsters.push(m);
  return m;
}

/** Monsters on foot never leave dry ground: a step is only taken if it lands on an island. */
function moveToward(m: Monster, tx: number, ty: number, speed: number, dt: number): void {
  const dx = tx - m.x;
  const dy = ty - m.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-3) return;
  m.facing = Math.atan2(dy, dx);
  const step = Math.min(d, speed * dt);
  const nx = m.x + (dx / d) * step;
  const ny = m.y + (dy / d) * step;
  if (m.kind.flies || nearIsland(nx, ny, -m.kind.radius)) {
    m.x = nx;
    m.y = ny;
  }
}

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
  for (const m of game.monsters) if (m.state !== 'idle') m.state = 'return';
}

function hurtPlayer(game: Game, m: Monster, c: Character): void {
  c.hp -= m.kind.damage;
  c.sinceHurt = 0;
  // Knocked back a step.
  const a = Math.atan2(c.y - m.y, c.x - m.x);
  c.vx += Math.cos(a) * 5;
  c.vy += Math.sin(a) * 5;
  game.events.push({ type: 'player-hit', x: c.x, y: c.y });
  if (c.hp <= 0) killPlayer(game, c);
}

/** Who a monster has eyes for: the nearest person ashore within its leash, else the nearest ashore at all. */
function quarry(game: Game, m: Monster): Character | null {
  let best: Character | null = null;
  let bestD = Infinity;
  for (const p of game.players) {
    const c = p.character;
    if (c.aboard) continue;
    const far = Math.hypot(c.x - m.homeX, c.y - m.homeY) >= m.kind.leash;
    const d = Math.hypot(c.x - m.x, c.y - m.y) + (far ? 1e6 : 0);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Stands in when there is nobody ashore to notice. */
const NOBODY = { x: 1e9, y: 1e9, aboard: true, swimming: false };

function stepMonster(game: Game, m: Monster, dt: number): void {
  const prey = quarry(game, m);
  const c = prey ?? NOBODY;
  const k = m.kind;
  m.sinceHurt += dt;
  const dist = Math.hypot(c.x - m.x, c.y - m.y);
  const gap = dist - k.radius; // distance from its body to the player's centre
  // Fair game: off the ship, and not so far from the monster's home that it would give up anyway.
  const fair = !c.aboard && !(k.flies && c.swimming) && Math.hypot(c.x - m.homeX, c.y - m.homeY) < k.leash;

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
      moveToward(m, m.goalX, m.goalY, k.speed * 0.35, dt);
      if (fair && dist < k.aggro) m.state = 'chase';
      break;

    case 'chase':
      if (!fair || dist > k.aggro * 2.5) {
        m.state = 'return';
      } else if (gap < k.reach) {
        m.state = 'windup';
        m.timer = k.windup;
        m.facing = Math.atan2(c.y - m.y, c.x - m.x);
      } else {
        moveToward(m, c.x, c.y, k.speed, dt);
      }
      break;

    case 'windup':
      m.timer -= dt;
      if (m.timer <= 0) {
        // The blow lands only if the player is still in front of it.
        if (prey && gap < k.reach * 1.3) hurtPlayer(game, m, prey);
        m.state = 'recover';
        m.timer = k.cooldown;
      }
      break;

    case 'recover':
      m.timer -= dt;
      // One on the wing doesn't wait within reach: it wheels away, and comes round again.
      if (k.flies && dist < 1e6) moveToward(m, m.x * 2 - c.x, m.y * 2 - c.y, k.speed * 0.5, dt);
      if (m.timer <= 0) m.state = 'chase';
      break;

    case 'return':
      moveToward(m, m.homeX, m.homeY, k.speed, dt);
      if (Math.hypot(m.x - m.homeX, m.y - m.homeY) < 1) {
        m.state = 'idle';
        m.hp = k.maxHp;
      } else if (fair && dist < k.aggro * 0.6) {
        m.state = 'chase';
      }
      break;
  }
}

function killMonster(game: Game, index: number): void {
  const m = game.monsters[index];
  game.events.push({ type: 'monster-die', x: m.x, y: m.y });
  for (const roll of m.kind.drops) {
    if (game.rng() >= roll.chance) continue;
    const qty = roll.min + Math.floor(game.rng() * (roll.max - roll.min + 1));
    dropItems(game, m.x, m.y, roll.item, qty, 0.8);
  }
  game.monsterSpawns[m.spawn].respawn = RESPAWN_TIME;
  game.monsters.splice(index, 1);
}

/** Something loosed from a ranged weapon, in flight. It flies straight and level until it hits a creature or is spent. */
export interface Shot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  /** The weapon it came from, which says what it does when it lands. */
  item: ItemId;
}

/** Where a shot leaves from: this far in front of the middle of whoever looses it. */
const MUZZLE = 1.2;

/** A blow has landed on a creature, from the direction (dx, dy). Returns true if it killed it. */
function strike(game: Game, index: number, weapon: WeaponDef, dx: number, dy: number): boolean {
  const m = game.monsters[index];
  m.hp -= weapon.damage;
  m.sinceHurt = 0;
  game.events.push({ type: 'monster-hit', x: m.x, y: m.y });
  if (m.hp <= 0) {
    killMonster(game, index);
    return true;
  }
  // Being hit always gets its attention, and shoves it back. A light weapon only makes
  // it flinch: enough to feel the blow land, not enough to push it out of its own reach
  // and stop it fighting back. A heavy one does stop it, for a moment.
  const d = Math.hypot(dx, dy) || 1;
  const facing = m.facing;
  moveToward(m, m.x + (dx / d) * 2, m.y + (dy / d) * 2, weapon.knockback / (1 / 20), 1 / 20);
  m.facing = facing; // thrown back, not turned round
  if (weapon.stagger > 0) {
    m.timer = m.state === 'recover' ? Math.max(m.timer, weapon.stagger) : weapon.stagger;
    m.state = 'recover';
  } else if (m.state === 'idle' || m.state === 'return') m.state = 'chase';
  return false;
}

/** Shots fly on, and each stops at the first creature it meets. */
export function stepShots(game: Game, dt: number): void {
  for (let i = game.shots.length - 1; i >= 0; i--) {
    const s = game.shots[i];
    const step = Math.min(dt, s.life - s.age);
    const dx = s.vx * step;
    const dy = s.vy * step;
    const len2 = dx * dx + dy * dy || 1e-9;
    // A shot covers most of a creature's width in one step, so test the whole
    // stretch it crossed, not just where it ended up. The first one along it is hit.
    let hit = -1;
    let hitAt = Infinity;
    for (let j = 0; j < game.monsters.length; j++) {
      const m = game.monsters[j];
      const along = Math.max(0, Math.min(1, ((m.x - s.x) * dx + (m.y - s.y) * dy) / len2));
      if (Math.hypot(s.x + dx * along - m.x, s.y + dy * along - m.y) > m.kind.radius) continue;
      if (along < hitAt) {
        hitAt = along;
        hit = j;
      }
    }
    if (hit >= 0) {
      strike(game, hit, ITEMS[s.item].weapon!, s.vx, s.vy);
      game.shots.splice(i, 1);
      continue;
    }
    s.x += dx;
    s.y += dy;
    s.age += dt;
    if (s.age >= s.life) {
      game.events.push({ type: 'shot-spent', x: s.x, y: s.y });
      game.shots.splice(i, 1);
    }
  }
}

/** Loose a shot, or a fan of them, the way the character faces. */
function shoot(game: Game, c: Character, item: ItemId, weapon: WeaponDef): void {
  const { speed, spread, count = 1 } = weapon.projectile!;
  const x = c.x + Math.cos(c.facing) * MUZZLE;
  const y = c.y + Math.sin(c.facing) * MUZZLE;
  for (let i = 0; i < count; i++) {
    const dir = c.facing + (game.rng() * 2 - 1) * spread;
    // Pellets fired together don't fly as one: some are quicker than others. Each still goes as far.
    const v = speed * (count > 1 ? 0.85 + game.rng() * 0.3 : 1);
    game.shots.push({ id: game.nextId++, x, y, vx: Math.cos(dir) * v, vy: Math.sin(dir) * v, age: 0, life: (weapon.reach - MUZZLE) / v, item });
  }
  game.events.push({ type: 'shoot', x, y, dir: c.facing, item });
}

/** The player's attack. A swing hits everything in an arc in front of them; a ranged weapon looses a shot. */
function swing(game: Game, c: Character, aim?: number): void {
  const item = wieldedItem(c.pack);
  const weapon = item ? ITEMS[item].weapon! : FISTS;
  const { reach } = weapon;

  // Turn to where the player aimed. With no aim given, face the nearest thing in range.
  let nearest: Monster | null = null;
  let best = reach + AIM_ASSIST;
  if (aim !== undefined) c.facing = aim;
  else for (const m of game.monsters) {
    const d = Math.hypot(m.x - c.x, m.y - c.y) - m.kind.radius;
    if (d < best) {
      best = d;
      nearest = m;
    }
  }
  if (nearest) c.facing = Math.atan2(nearest.y - c.y, nearest.x - c.x);

  c.swingCooldown = weapon.swingTime;
  c.sinceSwing = 0;
  c.swings++;
  if (item && weapon.projectile) {
    shoot(game, c, item, weapon);
    return;
  }
  game.events.push({ type: 'swing', x: c.x, y: c.y, dir: c.facing, armed: weapon.style !== 'fist' });

  for (let i = game.monsters.length - 1; i >= 0; i--) {
    const m = game.monsters[i];
    const dx = m.x - c.x;
    const dy = m.y - c.y;
    if (Math.hypot(dx, dy) - m.kind.radius > reach) continue;
    if (Math.abs(wrapAngle(Math.atan2(dy, dx) - c.facing)) > weapon.arc) continue;
    strike(game, i, weapon, dx, dy);
  }
}

/** Is the player somewhere they can fight? Not aboard, and not swimming. */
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

/** Every monster does what its state says: wander, chase, strike, recover or go home. */
export function stepMonsters(game: Game, dt: number): void {
  for (const m of game.monsters) stepMonster(game, m, dt);
}

/** Bodies don't overlap: monsters shuffle apart, and can't stand on the player. */
export function separateMonsters(game: Game): void {
  for (let i = 0; i < game.monsters.length; i++) {
    const a = game.monsters[i];
    for (let j = i + 1; j < game.monsters.length; j++) {
      const b = game.monsters[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const min = a.kind.radius + b.kind.radius;
      // One in the air passes over one on the ground.
      if (d >= min || !a.kind.flies !== !b.kind.flies) continue;
      const push = (min - d) / 2;
      a.x -= (dx / d) * push;
      a.y -= (dy / d) * push;
      b.x += (dx / d) * push;
      b.y += (dy / d) * push;
    }
    for (const p of game.players) {
      const c = p.character;
      if (c.aboard || a.kind.flies) continue;
      const dx = a.x - c.x;
      const dy = a.y - c.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const min = a.kind.radius + 0.5;
      if (d < min && nearIsland(c.x + (dx / d) * min, c.y + (dy / d) * min, -a.kind.radius)) {
        a.x = c.x + (dx / d) * min;
        a.y = c.y + (dy / d) * min;
      }
    }
  }
}

/** Empty spawn points refill once the player has moved on. */
export function respawnMonsters(game: Game, dt: number): void {
  for (let i = 0; i < game.monsterSpawns.length; i++) {
    const s = game.monsterSpawns[i];
    if (s.respawn <= 0) continue;
    s.respawn -= dt;
    if (s.respawn > 0) continue;
    if (game.players.some((p) => !p.character.aboard && Math.hypot(p.character.x - s.x, p.character.y - s.y) < RESPAWN_CLEARANCE)) s.respawn = 5;
    else spawnMonster(game, i);
  }
}

/** For callers that need the island a monster is on (e.g. tests). */
export function monsterIsland(m: Monster): Island | null {
  return nearIsland(m.x, m.y, 0);
}
