import { each } from '../entities.ts';
import type { World } from '../game.ts';

// Health: how much hurt an entity can take, and how much it has left.

export interface HealthDef {
  /** What it has when unhurt. */
  max: number;
}

export interface Health {
  hp: number;
  /** Seconds since it was last hurt, for showing that it has just been hit. */
  sinceHurt: number;
}

/** Health for something new and unhurt. */
export function unhurt(def: HealthDef): Health {
  return { hp: def.max, sinceHurt: 99 };
}

/** Take this much off. True if that is the end of it. */
export function hurt(health: Health, amount: number): boolean {
  health.hp = Math.max(0, health.hp - amount);
  health.sinceHurt = 0;
  return health.hp <= 0;
}

/** Give it this much, no less than 1 and no more than it has when unhurt: for one brought back from a save. */
export function restoreHealth(health: Health, def: HealthDef, hp: number): void {
  health.hp = Math.max(1, Math.min(def.max, hp));
}

/** Give back this much, up to what it has when unhurt. */
export function heal(health: Health, def: HealthDef, amount: number): void {
  health.hp = Math.min(def.max, health.hp + amount);
}

/** Make it whole again, as if it had never been hurt. */
export function mend(health: Health, def: HealthDef): void {
  health.hp = def.max;
  health.sinceHurt = 99;
}

/** Time passes since each was last hurt. */
export function stepHealth(world: World, dt: number): void {
  for (const e of each(world, 'health')) e.health.sinceHurt += dt;
}
