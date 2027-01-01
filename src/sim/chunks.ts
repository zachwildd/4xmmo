import { fleet, lookingAt } from './game.ts';
import { create } from './entities.ts';
import type { Game } from './game.ts';
import { distanceToNearestShoreline } from './islands.ts';
import { hash2 } from './math.ts';

// Chunks: the world taken a square at a time, for putting into it what stands on the land.
// The land itself is only a question that can be asked anywhere. A tree or a rock is an
// entity, and there cannot be one for every place in a sea that goes on for ever. So the
// trees and rocks of a chunk are made the first time a player's ship comes
// near it or a player looks at it, and then stay.
//
// What a chunk holds follows from where it is, so the same chunk grows the same things every
// time the server starts.

/** The side of a chunk, in metres. */
export const CHUNK = 256;
/** The land is gone over on a grid this far apart, in metres, and each square of it may hold one thing. */
const SPACING = 28;
/** A tree grows no nearer the shore than this, in metres, and a rock lies no nearer. */
const TREE_INLAND = 25;
const ROCK_INLAND = 4;
/** Of the squares where one could be: how many hold a tree, and how many a rock. */
const TREES = 0.45;
const ROCKS = 0.07;

const key = (cx: number, cy: number) => cx + ',' + cy;

/** Put into the world everything that stands in one chunk. */
function grow(game: Game, cx: number, cy: number): void {
  const x0 = cx * CHUNK;
  const y0 = cy * CHUNK;
  // Each square of the grid belongs to the chunk its corner is in, so none is gone over twice.
  for (let gy = Math.ceil(y0 / SPACING); gy * SPACING < y0 + CHUNK; gy++) {
    for (let gx = Math.ceil(x0 / SPACING); gx * SPACING < x0 + CHUNK; gx++) {
      // Somewhere in the square, not at its corner, so that they do not stand in rows.
      const x = (gx + hash2(gx, gy, 41)) * SPACING;
      const y = (gy + hash2(gx, gy, 42)) * SPACING;
      const inland = -distanceToNearestShoreline(x, y);
      if (inland < ROCK_INLAND) continue;
      const pick = hash2(gx, gy, 43);
      if (inland > TREE_INLAND && pick < TREES) create(game, 'tree', { pos: { x, y } });
      else if (pick > 1 - ROCKS) create(game, 'rock', { pos: { x, y } });
    }
  }
}

/** Every chunk near a player's ship, or near where a player is looking, is grown if it has not been. */
export function stepChunks(game: Game): void {
  for (const near of game.players.flatMap((p) => [lookingAt(game, p), ...fleet(game, p).map((s) => s.pos)])) {
    const cx = Math.floor(near.x / CHUNK);
    const cy = Math.floor(near.y / CHUNK);
    for (let j = cy - 1; j <= cy + 1; j++) {
      for (let i = cx - 1; i <= cx + 1; i++) {
        if (game.chunks.has(key(i, j))) continue;
        game.chunks.add(key(i, j));
        grow(game, i, j);
      }
    }
  }
}
