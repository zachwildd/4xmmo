# Entities, components and systems: implementation plan

Written 2026-12-04. All sixteen changes are done, except that construction is still one queue for the whole world (see the open decisions). Of the orders, `move`, `attack` and `gather` are written; `trade` is a change of its own.

## Goal

The game is heading for hundreds of kinds of unit, resource, vehicle and ship, creature, building, projectile and item. Players will gather resources, construct buildings, build units, give units orders (to fight, trade and gather), pilot vehicles and ships themselves, and use items.

The rules in `src/sim` cannot grow to that as they are. Each kind of thing has its own array, its own step function, and its own lines in the wire format. This plan moves the rules to an entity component system, so that:

- **A new kind is a few lines of data**, and touches no rule and no network code.
- **A new component is one file**: its numbers, its state, and its system.
- **The order of a tick can be read in one function.**
- **Everything that changes the world does so inside that tick.**

"Better" here means easier to extend and easier to reason about. It does not mean fewer lines.

## Terms

These words are used with their usual meaning, and each has exactly one meaning in this codebase. Where a word is already in use for something else, the other use is renamed. Consistency comes before the size of the rename.

| Term | Meaning | In code |
|---|---|---|
| **Entity** | One thing in the world: this brig, that crab. An id, a kind, and its components. | `Entity`, `game.entities`, `src/sim/entities.ts` |
| **Component** | One aspect of an entity: a hull, health, storage, guns. A kind holds the component's definition; an entity holds its state. Both go by the same name. | `src/sim/components/health.ts` exports `HealthDef` and `Health` |
| **System** | A function that runs one rule over every entity with certain components, once a tick. | functions named `step…`, listed in `stepGame` |
| **Kind** | A sort of entity: a brig, a crab, a sawmill. Data, written once, never changed while the game runs. | `KindDef`, `KindId`, `KINDS`, `src/sim/kinds/` |
| **Tick** | One advance of the world by the server. | `stepGame` |
| **Intent** | What an entity is trying to do this tick: where to steer, what to shoot at. | `entity.intent` |
| **Order** | What a player has told a unit to do. Queued on the unit. | `Order`, `src/sim/orders/` |
| **Command** | What a client sends the server. Some commands give orders. | `Command`, `applyCommand` |
| **Storage** | Goods held by an entity: a hold, a pack, a storehouse. | `entity.storage`, `Storage` |
| **Store** | Where the server saves what must outlive a restart. | `server/store.ts` |
| **World** | What a client may be shown: the entities, the players, the harbours. | `World` |
| **Game** | The world, and what only the server needs to run it. | `Game extends World` |
| **Change** | One numbered item in this plan. "Step" is kept for functions. | |

Renames these terms require:

- `ShipClass`, `cls`, `MonsterKind`, `StructureKind` and `StructureDef` become kinds (changes 10 to 12).
- A ship's `hold`, a person's `pack` and a structure's `storage` become `storage` (as each family moves).
- `src/sim/world.ts` becomes `src/sim/islands.ts` once harbours have left it (change 6), so that "world" means one thing. It is moved, not rewritten.
- `ai.ts` and `game.ai` become the `patrol` component (change 12).

## Where the rules come from

Each rule below is used by at least one project whose source was read for this plan.

| Rule | Taken from |
|---|---|
| A kind is data: a record of component definitions, where having the entry means having the component | 0 A.D. (templates), OpenRA (YAML rules) |
| Kinds are built from parents, so a new one is a few lines | 0 A.D., OpenRA |
| An entity holds only what varies, and never copies its kind's numbers | 0 A.D., OpenRA (its Info and Trait split) |
| Entities are plain objects with optional components, and a query tells the compiler which are there | miniplex |
| One file per component holds its definition, its state and its system | 0 A.D. |
| Orders are small data, checked at the door and again when carried out, then queued on the unit | 0 A.D., OpenRA |
| Weapons are a table of their own: what is loosed, and what it does where it lands | OpenRA |
| Goods carried or stored are numbers, not entities | 0 A.D. (and `items.ts` today) |
| Kinds are checked when the server starts, not when one is first used | OpenRA (its lint passes) |
| The tick is a literal list of systems | DDNet, mk48 |
| Who you are is kept beside the world, not in it | mk48, DDNet, Lance, starwards |
| The server's own bookkeeping is kept beside the world | mk48, DDNet, starwards |
| Players' commands wait and are applied at the start of a tick | DDNet, Lance, starwards |
| The map is passed to the rules, not kept in module variables | mk48, DDNet |

Three things were looked at and left out on purpose:

- **An ECS library.** bitECS and koota are made for hundreds of thousands of entities that are all numbers. This game has thousands of entities holding nested data such as storage or a queue of orders. miniplex is close, but its ids do not survive a save.
- **Messages and timers between components**, as 0 A.D. uses. Its own source calls the result "pretty ugly", and the order its rules really run in is written nowhere.
- **OpenRA's conditions**: named counters that switch components on and off from data. They replace a lot of special cases, but they are checked by string, not by the compiler. See the open decisions.

OpenRA's repository carries a notice that automated agents are not authorised to analyse it. It was read for this study only and nothing was contributed to it. Every rule taken from it above is also used by 0 A.D., except the weapons table and the start-up check.

## Decisions already made

- **Kinds are written in TypeScript**, not in data files. The compiler then checks every field, and there are no modders to serve.
- **Projectiles are entities**, in the same list as everything else. They collide in flight, and there are few of them.
- **A player's body is an ordinary entity.** Anything a unit can do, a player's body can do, and the other way round.
- **The entity list and its queries are written by hand**, about thirty lines, and no library is added.
- **The standard terms are used**, as defined above, and existing names are changed to fit them.
- **A component's state is assigned only in its own file.** Another system that needs to change it calls a function there: `damage(entity, 8)` in `health.ts`. This is the rules' version of `actions.ts` being the only writer of the client's state. The cost is a function for every kind of write.

## The shape

### Kinds

`KindDef`, `KINDS` and the start-up check are in `src/sim/kinds.ts`. One file per family in `src/sim/kinds/`: `ships.ts`, `creatures.ts`, `buildings.ts`, `projectiles.ts`, `people.ts`, `weapons.ts`. `items.ts` stays as it is: items are already a table, and are counted, not placed in the world.

A kind is built by spreading its parents and adding what differs:

```ts
/** What every sailing ship has. */
const SHIP = {
  family: 'ship',
  hull: { length: 28, beam: 8 },
  sails: { speed: 1, accel: 1, turn: 1 },
  health: { max: 100 },
  storage: { capacity: 2500 },
} satisfies KindDef;

export const SHIPS = {
  brig:  { ...SHIP, name: 'Brig', guns: { weapon: 'cannon', at: [5.5, 1, -3.5, -8], reload: 6 } },
  sloop: { ...SHIP, name: 'Sloop', hull: { length: 20, beam: 6 }, health: { max: 50 }, guns: { weapon: 'cannon', at: [3, -3], reload: 4 } },
  barge: { ...SHIP, name: 'Barge', storage: { capacity: 12000 }, gatherer: { takes: ['timber'], rate: 2 } },
} satisfies Record<string, KindDef>;
```

`KINDS` is every family's table spread into one, and `KindId` is its keys. An entity stores its `KindId`, and the systems look the kind up when they need a number.

`KindDef` is one interface with an optional field for each component's definition. Each definition type lives in that component's file.

### Entities

One type, holding only what changes:

```ts
export interface Entity {
  id: number;
  kind: KindId;
  /** The player it belongs to, if anyone's. */
  owner?: number;

  pos?: Pos;              // x, y (a heading joins it with the first kind that turns)
  motion?: Motion;        // vx, vy, turning
  health?: Health;        // hp, sinceHurt
  storage?: Storage;
  /** In the air: how long so far, and where it left from and will land. */
  flight?: Flight;
  /** A stack of goods lying in the world. */
  stack?: Stack;
  /** Present while it is still only a plan: what has been delivered so far. */
  site?: Site;
  /** The player at its controls. */
  pilot?: number;
  /** What it has been told to do, the current order first. */
  orders?: Order[];
  /** What it is trying to do this tick. Written by the deciding systems, read by the acting ones. */
  intent?: Intent;
  // ... one optional field per component that has state
}
```

A component has the same name on both sides. `KINDS.brig.health` is a `HealthDef`, the brig's numbers. `entity.health` is a `Health`, this brig's state.

### The entity list and its queries

In `src/sim/entities.ts`:

```ts
/** An entity known to have these components. */
export type With<K extends keyof Entity> = Entity & Required<Pick<Entity, K>>;

create(game, kind, components): Entity   // gives it the next id
remove(entity): void                     // marks it; it stays until the sweep
sweep(game): void                        // one line near the end of the tick
byId(game, id): Entity | undefined
each(game, 'pos', 'motion'): Iterable<With<'pos' | 'motion'>>
```

`each` scans `game.entities` and yields those that have every component named. A component that is only numbers, such as `drift`, leaves nothing on the entity; a system asks the kind for it with `has(entity, 'drift')`, and reads any component's numbers with `def(entity, 'stack')`, both in `kinds.ts`. Nothing is indexed, so assigning to a component directly can never leave an index stale. If the scan is ever too slow, `each` can keep a list per set of names without any system changing.

### One file per component

`src/sim/components/health.ts`, `storage.ts`, `hull.ts`, `sails.ts`, `guns.ts`, `gatherer.ts`, `site.ts`, and so on. Each holds:

- the component's definition type (`HealthDef`: what a kind says),
- its state type (`Health`: what an entity holds),
- the system or systems that run it (`stepHealth`),
- the questions other code may ask about it.

This is where today's topic files go: `ship.ts` becomes `hull.ts` and `sails.ts`; gunnery leaves `game.ts` for `guns.ts`; `structures.ts` becomes `site.ts` and `storage.ts`.

### The tick

`stepGame` stays a literal list of systems, in four phases:

```ts
export function stepGame(game: Game, dt: number): void {
  applyCommands(game);              // the only way a player changes the world

  // Decide: every entity that acts gets its intent, whoever supplies it.
  stepPilots(game);
  stepOrders(game, dt);
  stepAi(game, dt);

  // Act.
  stepSails(game, dt);
  stepWalking(game, dt);
  stepCollisions(game);
  stepGatherers(game, dt);
  stepSites(game, dt);
  stepProducers(game, dt);
  stepGuns(game, dt);

  // Resolve.
  stepFlight(game, dt);
  stepStacks(game, dt);
  stepHealth(game, dt);
  sweep(game);
  stepSpawns(game, dt);

  game.time += dt;
}
```

A new system is a new line, and its place in the list says what has already happened when it runs.

### Control

A ship with a player at the wheel, a unit under orders and an enemy on patrol are the same to the acting systems: each has an `intent`. Three deciding systems write it:

- `stepPilots` copies a player's held controls onto whatever they are piloting, their own body included.
- `stepOrders` works through each unit's queue.
- `stepAi` covers what nobody is directing: today's patrol in `ai.ts` and the creature states in `monsters.ts`.

A new way of being controlled is a new deciding system. A new kind to control needs nothing.

### Orders

```ts
type Order =
  | { do: 'move'; x: number; y: number }
  | { do: 'gather'; from: number }
  | { do: 'attack'; target: number }
  | { do: 'trade'; between: [number, number] };
```

- A command gives orders to units. `applyCommand` checks that they are the player's, and nothing else.
- Each kind of order is one file in `src/sim/orders/`, holding a small table of stages. `gather` is: go there, gather until full, go to the nearest storage, unload, start again.
- A stage checks that its target is still there and still allowed when it runs, since the world may have changed since the order was given.
- Components report what happened ("full", "target gone"). The order's file decides what comes next.

0 A.D. put every order in one file, and that file is now 6,530 lines. One file per order is planned from the start for that reason.

### Weapons and projectiles

A weapon is a row in `src/sim/kinds/weapons.ts`: how often it fires, what it looses, and what that does on landing. A projectile is a kind with `flight` and no hull. A ship's `guns` and a person's musket both name a weapon. `WeaponDef` in `items.ts` moves there.

### Where a body is

A person's place becomes one component with one value per situation, in place of `aboard`, `atHelm` and `swimming`:

```ts
place:
  | { at: 'helm'; ship: number }
  | { at: 'deck'; ship: number; x: number; y: number; vx: number; vy: number }
  | { at: 'ashore' }
  | { at: 'swimming' }
```

States that cannot happen can no longer be written, and a system can say which places it applies to.

### World and Game

```ts
/** What a client may be shown. */
export interface World {
  time: number;
  entities: Entity[];
  players: Player[];
  harbors: Harbor[];
}

/** The world, and what only the server needs to run it. */
export interface Game extends World {
  rng: () => number;
  nextId: number;
  pending: PendingCommand[];
  events: GameEvent[];
}
```

- `Player` is `{ id, name, person, ship, input, kills }`. `person` is their body and `ship` the ship they sail or last sailed. In the rules both are the entities themselves; on the wire they are ids.
- `local`, `player`, `character` and the second `kills` leave `Game`. The client keeps its own player id in its state.
- Harbours are worked out from the buildings when one changes, and kept on the world. `HARBORS`, `PIERS` and `syncWorld` go.

### The wire format

A snapshot stops listing kinds. It carries the entities a player may see, and each component is named once, in one of three literal lists:

```ts
const PUBLIC = ['pos', 'motion', 'health', 'flight', 'stack', 'site', ...];
const OWNER  = ['storage', 'orders'];      // sent only to whoever it belongs to
// a component in neither list is the server's own and is never sent
```

- `encode` is the one function that decides what a client learns.
- Drawing between two snapshots works on `pos` and `flight`, for every entity at once.
- A new kind changes nothing here. A new component adds one name to one list.

### Saving

Entities are plain data, so a save is the entities worth keeping and `nextId`. `server/store.ts` keeps reading old saves the way `upgrade` does today.

### The client

- The client holds a `World` and its own player id. `view.ts` answers "my body" and "my ship".
- `scene.ts` keeps its paint order. It picks a painter by the kind's `family`, from a literal table in `scene.ts`.
- Nothing about drawing goes into a kind. Colours and shapes stay in `src/render/draw/`.

### Checks

- `npm run test:sim` builds a world the way the server does, with `createWorld` and `addPlayer`, makes entities with `create`, and steps it.
- A new start-up check walks every kind: each weapon, item and kind it names exists; each component has the others it depends on (guns need a hull). The server refuses to start if it fails, and `test:sim` runs it too.

## How today's code maps onto this

| Today | Becomes |
|---|---|
| `ShipClass`, `MonsterKind`, `StructureDef` | rows in `KINDS` |
| `Ship` | an entity with `pos`, `heading`, `motion`, `health`, `storage`, `hull`, `sails`, `guns`, `mooring` while she is tied up, and `patrol` when she sails herself |
| `Character` | a `person`: an entity with `pos`, `heading`, `motion`, `health`, `storage`, `place`, `fighter`, `thrower` |
| `Monster` | an entity with `pos`, `health`, `ai` |
| `Structure` | an entity with `pos`, `storage` where it has one, and `site` while unbuilt |
| `Ball`, `Shot`, `Grenade` | entities with `pos` and `flight` |
| `Drop` | an entity with `pos`, `motion`, `stack` |
| a ship's `hold`, a person's `pack`, a storehouse's `storage` | one component, `storage` |
| `game.ai` | the `patrol` component on the ships that patrol |
| `game.local`, `game.player`, `game.character` | the client's own player id, and `view.ts` |
| `src/sim/world.ts` | `src/sim/islands.ts` |

## Changes

Each is one change, verified before the next. The larger ones will be split further when they are reached; each split will be agreed first.

### Before the entities

These make the later changes smaller, and each is worth having on its own.

1. **The tick as an honest list.** Done. Every system in a tick is a line in `stepGame`; `stepLand` is gone.
2. **Name `who` everywhere.** Done. No rule function defaults to `game.local`; the client and `sim-check.ts` pass their player.
3. **Checks build the world as the server does.** Done. The checks get their world from `soloGame` in `scripts/solo.ts`, which uses `createWorld` and `addPlayer`. `createGame` and `stepGame`'s `input` argument are gone.
4. **Split `World` from `Game`.** Done. `Game` has no viewpoint. The client's state holds the world and `me`, its own player, found in each picture by the id the server gave it. `decode` returns a `World` and invents nothing. The checks follow one player through `seenBy` in `scripts/solo.ts`.
5. **Commands wait for the tick.** Done. The server queues them with `queueCommand`; `applyCommands` is the first line of `stepGame`. A guard around the tick saves the world before the server stops on an error. Players joining and leaving still change the world between ticks.
6. **Harbours on the world.** Done. `world.harbors` is worked out by `harborsOf` whenever a harbour is built or taken down. `HARBORS`, `PIERS` and `syncWorld` are gone; `onLand`, `dockCheck`, `collideShip` and the rest are handed the harbours. `world.ts` is now `islands.ts`.

### Entities, one family at a time

After each of these the old array for that family is gone, and all checks pass.

7. **Entities, with drops.** Done. `entities.ts`, `kinds.ts` with its start-up check, and the first components: `pos`, `motion`, `drift` and `stack`. Drops are the first entities. `server-check.ts` prints how long a tick takes. Drops still cross the wire in their old flat form until change 8.
8. **Entities on the wire.** Done. The snapshot carries `entities`, and `PUBLIC` and `OWNER` in `wire.ts` say which components a player is shown. Drops are sent and drawn between snapshots through it. The other families keep their arrays until their change.
9. **Projectiles and the weapons table.** Cannonballs, shots and grenades are entities with `flight`, each with a component of its own for what it does: `cannonball`, `bullet` and `burst`. Each keeps its own system, at the place in the tick it had before, so nothing about a fight changes. Hand weapons are a table of their own, `WEAPONS` in `kinds/weapons.ts`, and an item that is a weapon names its row. A ship's guns will name one too when ships become entities (change 12); until then the cannon's numbers stay in `game.ts`.
10. **Creatures.** Done. The crab, boar and gull are rows in `kinds/creatures.ts`, built from `health`, `body`, `creature` and `loot`. The states a creature goes through are the `creature` component, not `ai`: what a ship on patrol does is different enough to be its own. `monsters.ts` is now `fighting.ts`, and holds only a person fighting on foot.
11. **Buildings.** Done, but for the queue. The six kinds are rows in `kinds/buildings.ts`, built from `building`, `footprint`, `pier`, `storage` and `supply`. A ghost is an entity whose `building` is not yet built; there is no separate `site` component. What is built is still sent only when it changes. Construction is still one queue for the whole world: what should replace it is an open decision.
12. **Ships.** Done. The sloop, brig and galleon are rows in `kinds/ships.ts`, built from `hull`, `sails`, `health`, `guns`, `storage` and `patrol`. `ship.ts` became `hull.ts` and `sails.ts`, gunnery left `game.ts` for `guns.ts`, `harbor.ts` became `mooring.ts`, and `ai.ts` became `patrol.ts`: `patrol`, not `ai`, because a creature has its own. `world.ships` is gone; `ships(world)` in `hull.ts` gives them. What a ship carries is told only to her owner: `storage` is in `OWNER`, and a kind whose storage is `open` (a chest, a storehouse) shows it to everyone. Two things are left as they were. `stepShips` in `game.ts` still decides who steers each ship, until change 14. The cannon is not a row in `WEAPONS`: that table's columns are a hand weapon's, and the cannon's three numbers are in `guns.ts` until there is a second sort of gun to tell it from.
13. **Bodies.** Done. A player's body is a `person`, a row in `kinds/people.ts`, with `place`, `fighter` and `thrower` beside the components it shares with other things. It is called a person, not a body, because `body` is already the component that gives a thing its size. `character.ts` became `components/place.ts`, `fighting.ts` became `fighter.ts` and `grenades.ts` became `thrower.ts`. What a person carries is told only to them; what is in their hand is `fighter.wielding`, which everyone is shown. A saved player holds a `person` where it held a `character`, and `upgradePlayer` in `server/store.ts` reads the old form.

### Control

14. **Intents.** Done. `intent` is a component on ships and people, never sent. `clearIntents`, `stepPilots` and `stepPatrols` write it at the top of the tick; `stepSails`, `stepWalking` and `stepFighters` read it and do not know who wrote it. `stepShips` and its branch are gone: sinking, moorings, sailing, grounding and guns are a system each. The patrol's system is `stepPatrols`, not `stepAi`, and creatures keep their own states in `stepCreatures`. Walking and fighting now go through every person in the world, not through the list of players. Conditions were not adopted: the two rules that would use them are still a line of code each.
15. **Orders.** Done for `move`, `attack` and `gather`. `orders` is a component on every ship that is someone's, told only to her owner. `stepOrders` runs between `stepPilots` and `stepPatrols` and writes the intent of the first order in the queue; `src/sim/orders/move.ts` says whether a move may be given and how it is carried out. The first unit a player can direct is a ship of their own with nobody aboard: select her and right-click the sea, with shift to add to her orders. She steers straight for the point and turns away from land, but does not find her way round an island, and her orders are not saved. The client's own "orders" were renamed outputs first, so the word means one thing. `attack` came next, in `src/sim/orders/attack.ts`: a right click on another ship sends the selected one against her. She chases, turns her side to the other ship as the range closes, carries the sail to keep up, and fires each broadside as it bears, until the other ship goes down. It calls `orderFire` itself, as a player's command does: there is no gunnery in `intent`. `gather` is `src/sim/orders/gather.ts`: a right click on goods afloat sends the selected ship to take them into her hold, and then whatever else floats within 70 m, so one order clears a wreck. Collecting became an intent for it: `intent.gather` is written by `stepPilots` for a ship with her owner aboard and by the order for one without, and `stepStacks` reads it. It is smaller than the gather sketched under "Orders" above: she does not carry what she takes to a storehouse and come back, because nothing in the world yet makes goods to come back for. `trade` is left, and is a change of its own.

### Afterwards

16. **Rewrite the notes.** Done. `CLAUDE.md` has a "Rules design" section and the layout of `src/sim`.

## How this meets the other plan

`pure-frame-plan.md` changes the client's frame and leaves `src/sim` alone. The two meet in three places:

- Changes 4 and 8 here alter what `state.world` is. They touch `state.ts`, `view.ts`, `scene.ts` and `hud.ts`.
- Changes 1 to 3, 5 to 7 and 9 to 15 are in `src/sim`, `server/` and `scripts/` and do not collide with it.
- Whichever plan is in the middle of a change should finish it before the other touches the same file.

## What stays as it is

- **The server's loop**: a fixed step, catching up when it falls behind, snapshots at their own rate.
- **`applyCommand` as the only door**, checking everything it is handed.
- **Events**: `game.events`, handed out after each tick.
- **Items as counts** in storage, with `ITEMS` as their table.
- **The islands**, worked out from the seed.
- **The systems change the world in place.** This plan does not make them pure.
- **The client does not run the systems ahead of the server.** `stepSails` and `stepWalking` will be written so that the client could later run those two for the player's own body, if walking feels slow over a real connection.

## What gets worse

- **"What is a ship" is no longer one interface.** A brig is a row in a table and the component files it names. To read all of a brig you open several files.
- **The compiler checks less.** It cannot know that an entity with guns also has a hull. The start-up check catches what the compiler no longer can, but at start-up, not as you type.
- **`KINDS` and `each` are registries.** The style notes prefer a short literal list. Hundreds of kinds is the reason to depart from that here, and only here: the tick, the paint order and the wire lists stay literal.
- **The hard part moves into the orders.** What a unit does next, across several components, collects in `src/sim/orders/`. That is where the code will be hardest to follow.
- **Speed is not measured.** Scanning 5,000 entities for each of 25 systems is estimated at 0.3 to 5 ms of a 16 ms tick. Change 7 adds a measurement so this is known, not guessed.
- **Snapshots may grow.** Named components take more text than today's flat records. `server-check.ts` prints the size; watch it at changes 8 and 12.
- **An entity removed mid-tick is still there until the sweep.** Every system after the removal must skip what is marked; `each` does this for them.
- **It is a long piece of work.** Every check in `sim-check.ts` is touched, the protocol version goes up several times, and saved players are read in two forms for a while.
- **The renames are wide.** `cls`, `hold`, `pack` and `world.ts` are used throughout the rules, the client and the checks.
- **Two styles live side by side until change 13**: entities, and the families not yet moved in their own arrays.

## Open decisions

0. **What construction waits on.** Today one unit of material is carried somewhere in the world every 0.35 seconds, to the oldest site that can be served, so every player's sites wait behind everyone else's. Three ways to change it: a queue for each site (several sites then build at once, which also speeds up a player on their own); a queue for each ship and storehouse doing the supplying (the nearest to a crew); or a queue for each player (buildings would need an owner). It changes how fast building feels, so it is a decision about the game, not about the code.
1. **How a kind's parents combine.** Spreading replaces a whole component definition: a sloop that only changes `hull.length` must restate `beam`. A small `extend(parent, changes)` that merges one level deeper would avoid that, at the cost of one helper to learn. The plan uses plain spreading until it hurts.
2. **Whether to adopt conditions.** Not adopted at change 14: "cannot move while moored" and "cannot steer while sinking" are a line of code each. Worth looking at again when several kinds share rules of that sort.
3. **Where a body aboard a ship is kept.** Settled: in `place`. A `riding` component with a list of riders on the ship can replace it when there are garrisons or transports to carry.
4. **What a client is sent.** Today everyone is sent the whole world. `encode` is the one place to change that, by distance from the viewer. Not needed at 20 players; needed before the world is large.
5. **Whether drawing between snapshots should follow the server's clock.** Today it follows when each snapshot arrives, which will jump on an uneven connection. It is about how the game feels, not how the rules are built, so it is left out of the changes. It can be done at any point after change 8.
