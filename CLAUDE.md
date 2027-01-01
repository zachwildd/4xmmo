# 4xmmo

A browser naval game: a TypeScript canvas client and a Node game server that share one simulation.

## How to work with me

- **One small change at a time.** Make one change, verify it, report, and stop. Do not carry out a multi-step plan in one pass, even when the steps are mechanical. I need to keep an understanding of the codebase as it changes.
- **Design and implementation are separate requests.** If I say "let's talk about", "let's see how" or "what about", propose only and make no edits. If it is not clear which I want, ask.
- **Agree what "better" means before a refactor.** Ask me for the criterion if I have not given one. Fewer lines in a file is not a goal. Being able to read one file without opening several others is.
- **Tell me what gets worse** before any structural change, not after.
- **Edit my files in place.** Do not delete and recreate a file I wrote. If its contents need to move, say so first.
- **Look for a reference first.** Before proposing a new structure, find how one or two well-built open source projects of the same kind do it, and say which rules you are taking from them.
- **Say what you could not test.** You cannot press keys or move the mouse in the client. When a change touches input handling, say it is checked only by the compiler and ask me to play-test it.
- **Do not rename or remove user-facing things without asking**: URL parameters, key bindings, debug switches.

## Commands

```
npm run dev            # client (Vite); needs a game server to connect to
npm run server:dev     # game server on :8080, saving to PostgreSQL, restarting whenever a file it uses changes: the one to work with
npm run server         # the same, but it stays as it was started, for playing undisturbed while files change
STORE=memory npm run server   # game server with nothing saved
ADMINS=zach npm run server     # the accounts named are admins: hold T and click to put your ship there
npm run db             # start PostgreSQL in Docker
npm run typecheck
npm run test:sim       # rules of the world
npm run test:server    # server over a real socket, in memory
npm run test:input     # what keys and clicks lead to, with no browser
npm run build
```

The client always plays on a server. It connects to `ws://<this host>:8080` unless `?server=ws://host:port` names another. When the server goes away the page waits and joins the next one by itself, and if that one is newer than the page it loads itself again first. The first time, the page asks for a name, and keeps it; no two accounts have the same one. `&as=name` keeps a separate account in the same browser, which goes by that name unless it is taken, and `?name=` joins under another. `?hour=19` sets the time of day. `?ships=realistic` draws every ship in the realistic style; it is a feature flag, and `src/flags.ts` lists them all. A right-button drag turns the camera. You start commanding from above, and F leaves a helm to go back to that. From above, WASD moves the view, a click or a dragged box selects ships of yours, shift adds to them, a right click sends them there or, on somebody else's ship, has them attack her (with shift, after what they have to do already), and a right click on one of yours brings up her menu, which is where her helm is taken.

## Layout

```
src/sim/        the rules of the world; shared by client and server; no DOM, no network
  game.ts       the world, the players, and the tick as one ordered list
  entities.ts   Entity, create(), remove(), each()
  kinds.ts      KindDef, KINDS and the start-up check
  factions.ts   the factions NPC ships belong to
  kinds/        one file per family of kind: ships, guns and what they fire, nature, what floats
  islands.ts    the land: generated islands, pieces made by hand, and the shoreline questions
  shapes.ts     the shapes land is made of
  inventory.ts  the guns and parts a player owns that are not fitted to a ship
  chunks.ts     putting trees and rocks into the world, a square of it at a time
  components/   one file per component: its numbers, its state, its system, its questions
  orders/       one file per sort of order: whether it may be given, and how it is carried out
src/net/        wire format and the client's connection
server/         the game server and its store
src/render/     what is on the screen over the world
  frame.ts      Viewport, fitCanvas()
  strip.ts      the strip along the bottom: guns, hull and sails, as HTML; how it looks is in src/hud.css
  messages.ts   the messages, as HTML
  nameBox.ts    the box that asks for a player's name before they join, a form in index.html
  unitMenu.ts   the menu a right click on a unit brings up, as HTML: what it can do by itself
  refit.ts      the refit screen, as HTML, all but the ship on it; how it looks is in src/refit.css
src/render3d/   the world, drawn in 3D with three.js
  world.ts      the view of the world and the list of what is painted, nothing else
  batches.ts    everything of one shape is drawn in one go, however many there are
  ships.ts      how each ship is built, but for galleass.ts; ship.ts puts one down where she is
  shipMaterial.ts  the realistic style: one master material, and a row for each surface made from it
  dress.ts      making a built ship ready for the realistic style
  effects.ts    smoke, splashes and flashes; sea.ts has the wakes
  things.ts     painters of trees, rocks and shot
  aim.ts        the water her guns reach, and the ring at the cursor that shows them loading
  marks.ts      what a commander sees over the world: rings round what is selected, where they have been told to go, and the box being dragged
  nameplates.ts whose each ship is, over her: a flag, what she is, and the player's name if she is a player's; the colour and flag of each faction
  yard.ts       the ship on the refit screen, and where the labels lie on her
  portraits.ts  pictures of ships, guns and parts, for the refit screen
src/upgrades.ts the refit screen's labels and slots, and what its button would buy
src/choices.ts  what could go in a slot of a ship, and the facts on its card
src/flags.ts    feature flags: what can be drawn or done in more than one way, one row each
src/camera.ts   where a place is on the screen and back
src/ground.ts   how high the ground is, for the eye alone
src/            the client
demo/           under `npm run dev`, for working on how things look: /demo/ is the strip and the messages, /demo/ship.html the refit screen
scripts/        sim-check.ts, server-check.ts and input-check.ts
```

## Client design

A pure core inside a shell, the shape Elm and Redux use. `docs/pure-frame-plan.md` has the reasoning.

1. **`main.ts` is the shell.** It is the only code that reads the clock, the server and the page, and the only code that sends, plays or draws. Each frame it gathers a `FrameInput`, calls `update`, carries out the outputs, and draws.
2. **Everything `update` calls is pure.** A function takes the state and returns the next one. It does not change the state it was given, and it cannot reach the connection, the sound or the canvas, because none of them is in the state.
3. **Outside effects are returned as outputs.** A handler that wants a command sent or a sound played returns `{ send }` or `{ play }` in a `Step` (`outputs.ts`); `main.ts` runs it.
4. **Only `actions.ts` builds states.** Handlers in `handle.ts` and `layers.ts` decide what was meant and call an action.

Supporting conventions:

- `State` (`state.ts`) is plain data with every field `readonly`. It is made when the first snapshot arrives, so `s.world` is always a world; the client only reads it.
- `view.ts` holds reads of the state.
- `events.ts` only turns what the keyboard and mouse did into `Press` values on a queue. It decides nothing.
- The view of the world (`World3D`) and of the ship on the refit screen (`Yard`) are the two things that change themselves between frames: they keep the smoke, the wakes, the shapes they have made and where the refit screen's camera is. They belong to the shell and nothing else reads them.
- `World3D.draw(ctx, s, events)`, `Yard.show(s)`, `showStrip(strip, s)` and `showMessages(el, s)` read the state. The HUD is HTML. A button on it carries what pressing it means (`ButtonPress` in `buttons.ts`) in `data-press`, which `events.ts` puts on the queue.
- Three things are written as one ordered list each, in one place: what is painted (`render3d/world.ts`), the input layers (`layers.ts`), and the frame order (`update.ts`). Keep them as literal lists.
- A painter called by the view takes `(b: Brush, thing)`, puts shapes down with `b.batches.put()`, and leaves out what is far off with `near()`.
- Nothing enforces purity beyond `readonly`. Do not call `Math.random()`, `performance.now()` or anything on `window` from the core.

## Rules design

An entity component system, written by hand. `docs/ecs-plan.md` has the reasoning and the sources.

1. **An entity** is a plain object in `world.entities` with an id, a kind, and whichever components that sort of thing has. Ships, trees, rocks and projectiles are all entities.
2. **A kind** is a row of data in `src/sim/kinds/`: which components that sort of thing has, and their numbers. A new kind is a new row. It should need no change to a system.
3. **A component** is one file in `src/sim/components/`. It holds the numbers a kind gives it (`HullDef`), the state an entity holds for it (`Hull`), the system that steps it (`stepSinking`), and the questions asked of it (`pointInHull`).
4. **A component's state is assigned only in its own file.** Other code calls a function there: `hurt(health, 8)`, `place(pos, x, y)`, `setSail(sails, 2)`. The one exception is `intent`: whatever decides for an entity (`stepPilots`, `stepOrders`, `stepPatrols`) writes its fields directly.
5. **A system** is a function named `step…` that goes through the entities with the components it works on, found with `each(world, 'pos', 'motion')`.
6. **The tick is one literal list** of systems in `stepGame`. A new system is a new line, and its place in the list says what has already happened when it runs.
7. **Intent separates deciding from acting.** `stepPilots`, `stepOrders` and `stepPatrols` write each entity's `intent`; the systems that move and fight read it and do not know who wrote it.
8. **A player changes the world only through `applyCommand`**, which checks everything it is handed. Commands wait in a queue and are carried out at the start of the next tick.

Supporting conventions:

- Each word has one meaning. The glossary is under "Terms" below.
- `World` is what a client may be shown. `Game` is the world and what only the server needs to step it.
- What a client is told is decided in `src/net/wire.ts`, a component at a time: a new component goes in `PUBLIC` if everyone may be shown it, in `OWNERS` if only the player it belongs to may, and otherwise is never sent. Only what has changed is sent (`src/net/changes.ts`), so anything in a component that counts seconds goes in `clocks` as well, or it will be sent every time.
- A new component also gets a field on `Entity` and on `KindDef`, and a line in `checkKinds` for anything the compiler cannot check.
- A new sort of order is a file in `src/sim/orders/`, a line in `ORDERS` (`components/orders.ts`), and its name in `orders` in the row of each kind that takes it, a colour for it in `PLACES` (`render3d/marks.ts`), and a line in `orderMeant` (`view.ts`) if a right click can mean it. An order decides as a patrol does, by writing the unit's `intent` and how much sail she is to carry.
- A named sort of entity is a type beside its main component: `Ship` in `hull.ts`.
- `Player` is not an entity. It holds who someone is, their held controls and which ship is theirs. `ship` is the one whose helm they are at, or null while they command from above, and `takeHelm` is the only thing that changes it. Every ship of theirs in the world has their id as its `owner`, and `fleet` finds them; their shot passes through each other. The other ships they own are in `laidUp`, which are not in `world.entities`: nothing steps them, and only their owner is told of them. The guns and parts they own that are not fitted to a ship are in `inventory`: the `buy` command puts them there, and `fit` moves them between it and a ship.
- A save holds its own plain forms (`server/store.ts`). Only today's form is read: `readPlayer` takes a save in any other form as no save. Only players are saved; the world is made afresh each time the server starts. This is a local build, so a change to the form may lose what was saved.
- Land is asked about only through `distanceToNearestShoreline` and `directionAwayFromNearestLand` (`src/sim/islands.ts`). It is made of shapes (`src/sim/shapes.ts`). `docs/terrain-plan.md` has the reasoning.
- What stands in the way of shot is asked about only through `firstObstacleBetween` in `components/footprint.ts`.
- The checks build a world as the server does, through `scripts/solo.ts`.

## Terms

These words are used with their usual meaning, and each has exactly one meaning in this codebase. Where a word is already in use for something else, the other use is renamed. Consistency comes before the size of the rename.

| Term | Meaning | In code |
|---|---|---|
| **Entity** | One thing in the world: this brig, that tree. An id, a kind, and its components. | `Entity`, `game.entities`, `src/sim/entities.ts` |
| **Component** | One aspect of an entity: a hull, health, sails, guns. A kind holds the component's definition; an entity holds its state. Both go by the same name. | `src/sim/components/health.ts` exports `HealthDef` and `Health` |
| **System** | A function that runs one rule over every entity with certain components, once a tick. | functions named `step…`, listed in `stepGame` |
| **Kind** | A sort of entity: a brig, a tree, a torpedo. Data, written once, never changed while the game runs. | `KindDef`, `KindId`, `KINDS`, `src/sim/kinds/` |
| **At the helm** | Said of a player who is steering one of their ships by hand. She takes no orders meanwhile. Otherwise they are commanding. | `player.ship`, `takeHelm` |
| **Fleet** | Every ship in the world that belongs to one player. | `fleet`, `src/sim/game.ts` |
| **Faction** | Who an NPC ship belongs to: the traders, the navy or the pirates. A player's ship has an owner instead. | `ship.faction`, `src/sim/factions.ts` |
| **Nameplate** | What is over every ship to say whose she is. | `src/render3d/nameplates.ts` |
| **Gold** | What a ship is carrying, and only a ship: she earns it by sinking others, and a player spends what the ship they are sailing carries. When she goes down it floats there in a chest, for whoever comes alongside first. | `ship.gold`, `purse`, `src/sim/components/gold.ts` |
| **Laid up** | Said of a ship a player owns and is not sailing. | `player.laidUp` |
| **Inventory** | The guns and parts a player owns that are not fitted to a ship. | `player.inventory`, `src/sim/inventory.ts` |
| **Item** | One thing that can be in an inventory: a gun, a cloth or a rudder. | `ItemSort` |
| **Battery** | Several cannons below deck that are one gun to load, aim and fire, on one mount. A bow battery is one that looks ahead. | `MountType` `'battery'` and `'bow'`, `GUNS.battery`, `isBattery` |
| **Bank** | All of a ship's mounts on one side, on her middle line, or her tubes. | `bankOf`, `src/sim/components/guns.ts` |
| **Tick** | One advance of the world by the server. | `stepGame` |
| **Intent** | What an entity is trying to do this tick: where to steer, what to shoot at. | `entity.intent` |
| **Spot** | Something on a ship that can be broken: a mast, a gun, a funnel, her rudder. A kind has a list of them; a ship holds what has been done to each. | `spotsOf`, `entity.breakage`, `src/sim/components/breakage.ts` |
| **Unit** | An entity that can be given orders. | `Unit`, `src/sim/components/orders.ts` |
| **Selected** | Said of the units a player's next order is for. Only the client knows. | `s.selected`, `selection`, `src/view.ts` |
| **Order** | One thing a player has told a unit to do. It keeps a list of them and works through it. | `entity.orders`, `ORDERS`, `src/sim/orders/` |
| **Command** | What a client sends the server. | `Command`, `applyCommand` |
| **Store** | Where the server saves what must outlive a restart. | `server/store.ts` |
| **World** | What a client may be shown: the entities, the players. | `World` |
| **Game** | The world, and what only the server needs to run it. | `Game extends World` |

## Checking a change

- Run `npm run typecheck`, `npm run test:sim`, `npm run test:server` and `npm run test:input`.
- For anything drawn, compare screenshots before and after against a throwaway server: `STORE=memory PORT=8099 npm run server`, the client on another port, and headless Chrome with `--screenshot`. Debug parameters that still work: `zoom`, `refit`, `hour`.
- What a key or click leads to is checked by `scripts/input-check.ts`: add a check there with any change to `handle.ts`, `layers.ts` or `actions.ts`. The listeners in `events.ts`, sound, and how it feels have no automated check. Ask me to play those.

## Code style

- Comments are plain sentences saying what something is for, written for a reader who has not seen the rest of the file. No banners of jargon.
- Keep a function's constants and colours in the same file as the function.
- Prefer a short literal list over a registry or a class hierarchy.

## Commits

- Commit only when I ask. I commit straight to `main`.
- Subject is a plain sentence in the imperative, with the Linear issue in brackets when there is one: `Add the seagull, the first monster that flies (ZAC-41)`.
- Body says what changed for someone playing or reading the code, then a short list of specifics.
- Leave unrelated working-tree changes out of the commit and tell me about them.
