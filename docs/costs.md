# Costs taken on, and not yet paid

Written 2026-12-11, as the starting point for a plan. Each of these was accepted while the changes in `docs/terrain-plan.md` went in, because paying it then would have made that change too big. None is urgent with a handful of players and one island. Each gets worse as the world fills.

They are in the order I would take them.

## 1. Nothing finds its way round anything

Whatever moves under its own direction goes in a straight line at what it wants, and steers away from land only when it is about to hit it.

- A ship under orders gets stuck on the hooks of the home bay, or inside it.
- An enemy ship that arrives on the far side of the home island from a player does not find them.
- A creature squarely behind a wall from its prey pushes at the wall.

**Where to start:** the terrain plan already says how, under "Finding a route": a coarse grid of what is passable, worked out from the shapes and the footprints, and searched. 0 A.D. does this. The grid is for routes only, never for collision or drawing. Two grids are needed, one for what floats and one for what walks. Open: how often it is worked out again as things are built and felled.

## 2. Every player was told of everything, anywhere (paid, 2026-12-21)

A client is now sent only what has changed since it was last told (`src/net/changes.ts`), and what is far from its player less often (`RATES` in that file). Between times it carries a far ship on the way she was going. What stands is sent once, and a tree again only when that tree is hurt. The server looks the world over once for each snapshot, whoever is listening.

With 20 players and 100 other ships all firing, a client is sent about 64 KB a second in a battle 800 m across, and 19 KB a second in one spread over 6 km.

Since 2026-12-24 a client is not told at all of what is more than 2,500 m from its player (`TOLD_WITHIN`), which is about where the haze hides a ship. If the haze is made thinner, that has to go further out with it.

What is left is that within that distance everything is told, whether or not it could be seen, and that ships sinking or running into something are heard of from anywhere, with the place. That matters once hiding does.

## 3. Every system looked at every entity (paid, 2026-12-21)

`each(world, ...)` scanned the whole list each time it was called, and `ships` was made afresh for every enemy on patrol. With 323 ships a step took 13.6 of the 16.7 ms it has. `each` and `byId` now go by lists kept beside the entities (`src/sim/entities.ts`), and the same step takes 2.9.

**What keeps it honest:** `docs/ecs-plan.md` chose scanning so that nothing kept could fall out of step with the entities. The lists are worked out again whenever an entity is made or swept away, and hold only components an entity is made with or never has. `scripts/sim-check.ts` compares them with a scan, and times a step with 300 more ships. What is left is the ground: most of a step now goes on asking how far the nearest land and obstacles are.

## 4. An admin is whoever gives an admin's name

`ADMINS=anne` makes an admin of any connection that says its name is anne. The name comes from the client.

**Where to start:** the account is already a secret token the client keeps (`server/store.ts`). Put the flag on the account in the store, and have a way to set it from the server's own console. This wants doing before anyone outside a group of friends can connect.

## 5. The game does not say why something did not work

- A grenade thrown across a building goes off at the wall, with nothing at the cursor to show it would.
- A teleport of a ship too near land does nothing, with the same sound as one that worked.

**Where to start:** the throw already draws where it will land (`drawThrow`); ask `firstObstacleBetween` for the same line and draw the place it would stop. For commands that are refused, the server could say so to the one who sent it, as it does for "no room".

## 6. A client is believed about where it is looking

What a client is told of goes by where it says its camera is, and trees and rocks are grown there. One that says it is somewhere it has no ship is told of whoever is there.

**Where to start:** sight. When there is a fog of war, what is told is what is near the camera and also in sight of one of the player's ships. Until then there is nothing to hide, and nothing stops a player moving the camera there by hand.

## Decisions left open

These are not costs. They are choices `docs/ecs-plan.md` put off until something needed them, moved here so that what is still open is in one place.

- **How a kind's parents combine.** Spreading replaces a whole component definition: a sloop that only changes `hull.length` must restate `beam`. A small `extend(parent, changes)` that merges one level deeper would avoid that, at the cost of one helper to learn. The code uses plain spreading until it hurts.
- **Whether to adopt conditions.** Not adopted when `docs/ecs-plan.md` went in: "cannot move while moored" and "cannot steer while sinking" are a line of code each. Worth looking at again when several kinds share rules of that sort.
- **Whether drawing between snapshots should follow the server's clock.** Today it follows when each snapshot arrives, which will jump on an uneven connection. It is about how the game feels, not how the rules are built, so the plan left it out.

## Also noted, and not looked into

Three notes from an earlier review, kept here so they are not lost. None has been checked.

- Whether the game loop handles a frame rate that varies.
- Whether what the server sends can leave a client in an inconsistent state when the connection is slow.
- Whether there are races, promise rejections that nothing handles, or things not cleaned up when the server shuts down.
