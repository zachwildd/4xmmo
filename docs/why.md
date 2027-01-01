# Why it is built this way

The rules themselves are in `CLAUDE.md`. This file says why each was chosen, where it came from, what was turned down, and what it cost. It is written in the past tense, a decision at a time, and a decision is added here when the work that made it is finished. What is still open is in `docs/costs.md`.

## The rules of the world: entities, components and systems

Decided 2026-12-04, finished 2026-12-10.

### What it was for

The game is heading for hundreds of kinds of unit, ship, creature, building, projectile and item. Before this, each sort of thing had its own array, its own step function and its own lines in the wire format, and that could not grow. The aims were:

- A new kind is a few lines of data, and touches no rule and no network code.
- A new component is one file.
- The order of a tick can be read in one function.
- Everything that changes the world does so inside that tick.

"Better" meant easier to extend and easier to reason about. It did not mean fewer lines.

### Where each rule came from

Each rule is used by at least one project whose source was read first.

| Rule | Taken from |
|---|---|
| A kind is data: a record of component definitions, where having the entry means having the component | 0 A.D. (templates), OpenRA (YAML rules) |
| Kinds are built from parents, so a new one is a few lines | 0 A.D., OpenRA |
| An entity holds only what varies, and never copies its kind's numbers | 0 A.D., OpenRA (its Info and Trait split) |
| Entities are plain objects with optional components, and a query tells the compiler which are there | miniplex |
| One file per component holds its definition, its state and its system | 0 A.D. |
| Orders are small data, checked at the door and again when carried out, then queued on the unit | 0 A.D., OpenRA |
| Weapons are a table of their own: what is loosed, and what it does where it lands | OpenRA |
| Goods carried or stored are numbers, not entities | 0 A.D. |
| Kinds are checked when the server starts, not when one is first used | OpenRA (its lint passes) |
| The tick is a literal list of systems | DDNet, mk48 |
| Who you are is kept beside the world, not in it | mk48, DDNet, Lance, starwards |
| The server's own bookkeeping is kept beside the world | mk48, DDNet, starwards |
| Players' commands wait and are applied at the start of a tick | DDNet, Lance, starwards |
| The map is passed to the rules, not kept in module variables | mk48, DDNet |

OpenRA's repository carries a notice that automated agents are not authorised to analyse it. It was read for this study only and nothing was contributed to it. Every rule taken from it is also used by 0 A.D., except the weapons table and the start-up check.

### What was turned down

- **An ECS library.** bitECS and koota are made for hundreds of thousands of entities that are all numbers. This game has thousands of entities holding nested data such as storage or a queue of orders. miniplex is close, but its ids do not survive a save. The entity list and its queries were written by hand instead, in about thirty lines.
- **Messages and timers between components**, as 0 A.D. uses. Its own source calls the result "pretty ugly", and the order its rules really run in is written nowhere.
- **Conditions**, as OpenRA uses: named counters that switch components on and off from data. They replace a lot of special cases, but they are checked by string, not by the compiler. The two rules that would have used them ("cannot move while moored", "cannot steer while sinking") were a line of code each.
- **Kinds in data files.** They are written in TypeScript, so the compiler checks every field, and there are no modders to serve.
- **Every order in one file.** 0 A.D. did that, and the file is now 6,530 lines. Each kind of order has its own file for that reason.
- **Indexes that have to be kept up to date.** `each` goes by lists worked out from the entities, which are thrown away and worked out again whenever an entity comes or goes. They cover only components that last as long as the entity does (`LASTING` in `entities.ts`), so assigning to a component can never leave one stale.

### Why some things are as they are

- **A component's state is assigned only in its own file** because it is the rules' version of `actions.ts` being the only writer of the client's state: every write to a thing can be found in one place. The cost is a function for every kind of write.
- **Projectiles are entities** in the same list as everything else, because they collide in flight and there are few of them.
- **A player's body is an ordinary entity**, so that anything a unit can do, a player's body can do, and the other way round.
- **Where a person is, is one component with one value per situation** (`place`: at the helm, on deck, ashore, swimming), so that states which cannot happen cannot be written. A `riding` component with a list of riders on the ship can replace it when there are garrisons or transports to carry.
- **It is called a person, not a body**, because `body` was already the component that gives a thing its size.
- **A ship on patrol has `patrol` and a creature has `creature`**, not one `ai` for both, because what the two do is different enough to be its own component each.
- **A building not yet built is an entity whose `building` is not built.** There is no separate component for a site.
- **Construction is a queue for each player.** Several players build at once, and one player's jobs are done one at a time, oldest first. Who asked for a job is not saved, because a player's id lasts only while they are connected; after a restart every unfinished job is nobody's.
- **The cannon is not a row in `WEAPONS`.** That table's columns are a hand weapon's, and the cannon's numbers stay in `guns.ts` until there is a second sort of gun to tell it from.
- **There is no gunnery in `intent`.** The attack order calls `fireAt` itself, as a player's command does.
- **A gather order only takes what floats nearby.** Carrying it to a storehouse and coming back was left out, because nothing in the world yet makes goods to come back for.
- **A ship's storage is told only to her owner**, and a kind whose storage is `open` (a chest, a storehouse) shows it to everyone.
- **The systems change the world in place.** Making them pure was never part of this.
- **The client does not run the systems ahead of the server.** Sailing and walking were written so that it could later run those two for the player's own body, if walking feels slow over a real connection.

### What it cost

- **"What is a ship" is no longer one interface.** A brig is a row in a table and the component files it names. To read all of a brig you open several files.
- **The compiler checks less.** It cannot know that an entity with guns also has a hull. The start-up check catches that, but at start-up, not as you type.
- **`KINDS` and `each` are registries**, where the style notes prefer a short literal list. Hundreds of kinds is the reason to depart from that here, and only here: the tick, the paint order and the wire lists stay literal.
- **The hard part moved into the orders.** What a unit does next, across several components, collects in `src/sim/orders/`. That is where the code is hardest to follow.
- **An entity removed mid-tick is still there until the sweep.** Every system after the removal must skip what is marked; `each` does this for them.
- **A component that comes and goes is still found by scanning**, or by scanning the list of another component asked for with it.
