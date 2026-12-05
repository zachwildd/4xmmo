# A pure frame: implementation plan

Written 2026-12-04. Carried out the same day, in one change; see "As built" at the end for where the code differs from this plan.

## Goal

Every function called from `frame` in `src/main.ts` becomes a pure function: it takes values, returns values, and does nothing else. The frame itself becomes three parts:

1. **Gather** what came in from outside: the time, the server's picture of the world, what happened in it, and the player's keys and clicks.
2. **Update** the state with pure functions, which also return what should be done about it.
3. **Carry out** what they asked for, and draw.

This is the shape Elm and Redux use, often called "functional core, imperative shell". It is the opposite of lichess-org/chessground, the current precedent, which mutates one state in place.

What this is for:

- **Input handling becomes testable.** What a key or click does can be checked by a script with no browser, as the rules are.
- **Every outside effect is visible in one place**, the loop in `main.ts` that carries out orders.
- **A frame can be replayed** from what it was given, which makes a bug reproducible.

## Terms

Two different things have been called "effects". This plan keeps them apart.

- **The outside world** is everything that is not the client's state: the server (through `connection`), the speakers (through `sound`), the browser page and its canvas, and the clock. A pure function may not touch any of them.
- **Orders** are things the client does to the outside world: sending a command to the server, playing a sound. Today functions do these directly. In this plan they return a description of the order, and the shell carries it out.
- **`Effects`** is the particle system in `src/render/effects.ts`: smoke, splashes, flashes. With the wakes behind ships, it is the **scenery**.
- **The shell** is `src/main.ts`: the only code that reads the clock, the network and the DOM, carries out orders, and draws.
- **The core** is everything the shell calls to work out the next state. It is pure.

## Decisions already made

- **Strict immutability.** The state is never assigned to. Each step returns a new state.
- **`Effects` and `Wake` stay as they are.** They are classes that change themselves each frame. They move out of the state and are owned by the shell.

## Where the scenery lives

Particles and wakes are still kept between frames and updated every frame. What changes is which object owns them.

They cannot stay in the state, because a class that changes itself cannot sit inside a state that never changes. Nothing in the core reads them, they are not saved, and they are not sent anywhere, so they belong to whatever draws. Most engines do the same: the particle system belongs to the renderer, not to the game's state.

Today, inside `updateEffects`:

```ts
s.effects.spawn(e);
s.effects.update(s.dt);
```

Afterwards, the shell owns one object beside the state, made and updated by a new module, `src/render/scenery.ts`:

```ts
/** What is drawn of the world that the world does not hold: smoke, splashes, wakes. */
export interface Scenery {
  effects: Effects;
  wakes: Map<number, Wake>;
}

export function createScenery(): Scenery;

/** Answer what has happened in the world, and move everything along by this frame's time. */
export function updateScenery(sc: Scenery, game: Game, events: GameEvent[], dt: number): void;
```

```ts
// in main.ts
const scenery = createScenery();

// in the frame, after the pure update:
updateScenery(scenery, state.world, input.events, state.dt);
drawScene(ctx, state, scenery);
```

`Effects` and `Wake` share a shape: each is kept between frames, fed by the world, advanced by time, drawn, and read by nothing else. That is why they sit together. Engines call this the cosmetic or presentation layer.

- **One update, two draws.** Wakes are painted under the land and particles over everything, so the paint order in `scene.ts` keeps its two lines.
- **The classes and their code do not change.**
- **The sounds of the world stay out of it.** A cannon or a splash is also a cosmetic answer to an event, but playing it from `render/` would mix sound into drawing. The shell plays them.

## What strict immutability looks like

The state is still kept and updated every frame. Each step returns a new value where today it changes the old one.

```ts
// today
export function takeInHand(s: State, hand: Hand): void {
  s.hand = hand;
  s.attacking = false;
  s.menu = false;
}

// immutable
export function takeInHand(s: State, hand: Hand): State {
  return { ...s, hand, attacking: false, menu: false };
}
```

The frame keeps the result: `state = update(state, input).state`.

## The frame afterwards

```ts
function frame(now: number): void {
  requestAnimationFrame(frame);

  // In: everything from outside, read once.
  const input: FrameInput = {
    now,
    world: connection.view(now),           // the server's picture
    events: connection.events.splice(0),   // what happened in the world
    keyPresses: queue.splice(0),              // keys and clicks since the last frame
    viewport: fitCanvas(canvas),
    buttons,                               // where the HUD drew its buttons last frame
  };

  // Pure: the next state, and what should be done about it.
  const { state: next, orders } = update(state, input);
  state = next;

  // Out: the only place anything is sent, played or drawn.
  for (const o of orders) run(o);
  connection.input(readInput(state), now);
  updateScenery(scenery, state.world, input.events, state.dt);
  drawScene(ctx, state, scenery);
  buttons = drawHud(ctx, state);
  showHelp(help, state);
}
```

`update` is the frame order as a literal list of pure steps:

```ts
tick → takeWorld → handle (once per press) → toasts for events → closeStale → handleHeldKeys → updateCamera
```

## Steps

Each step is one change, verified and committed before the next.

### 1. Split services and scenery from the state

- `connection`, `sound` and `dom` move out of `State` into a `shell` object made in `main.ts`.
- `effects` and `wakes` move out of `State` into a `Scenery`, made in `main.ts` by `createScenery()` from a new `src/render/scenery.ts`.
- `updateEffects` splits in three. Adding and expiring toasts stays an action. Spawning particles and updating wakes become `updateScenery`. Playing the sounds of the world moves to the shell.
- Functions that need a service take it as an argument for now: `bind(s, shell)`, the layers, `showHelp`.
- `State` is plain data after this step.

Check: type-check, the three test commands, screenshots. Play-test: sounds, particles and wakes still work.

### 2. Presses as data

- The DOM listeners in `events.ts` do one thing: push a `Press` onto a queue.

  ```ts
  type Press =
    | { on: 'key'; code: string; first: boolean }
    | { on: 'keyup'; code: string }
    | { on: 'mouse'; x: number; y: number }
    | { on: 'click'; button: 0 | 1 | 2; shift: boolean }
    | { on: 'release' }
    | { on: 'wheel'; deltaY: number }
    | { on: 'blur' }
    | { on: 'resize'; viewport: Viewport };
  ```

- A new `handle(s, press, shell)` holds everything the listeners and `layers.ts` decide today. The frame calls it once per press.
- `handle` still changes the state and still calls `shell.connection` and `shell.sound` in this step.

Check: type-check and screenshots. Play-test: every key and button, since all of input moves.

### 3. Orders as data

- `handle`, `handleHeldKeys` and the toast step return a list of orders in place of calling services:

  ```ts
  type Order =
    | { send: Command }
    | { play: SoundId }
    | { unlockSound: true }
    | { toggleMute: true };
  ```

- The shell runs them. After this step nothing in the core can reach `connection` or `sound`; `shell` is no longer passed in.
- Add `scripts/input-check.ts` and `npm run test:input`. First checks: the number keys and what blocks them; the hammer's click, list, and middle click; the grenade's click and its wait between throws; Escape through each layer; the detail view's buttons; a tap of F against a hold of F.

Check: the new script, plus everything above. From here on, input changes are checked by a script as well as by play-testing.

### 4. Immutability

- Every field of `State` becomes `readonly`. `keys` becomes a `ReadonlySet`, `holds` a `ReadonlyMap`, `toasts` and `buttons` `readonly` arrays.
- Every action in `actions.ts` returns a new `State`. `actions.ts` stays the one file that builds states.
- `handle` and the layers return `{ state, orders }`.
- The debug switches in `debug.ts` return a state too.

Check: `npm run test:input` covers this step; it should pass unchanged.

### 5. The frame becomes gather, update, run, draw

- Add `FrameInput` and `update(state, input)`, with the frame order as a literal list.
- `drawScene` takes `(ctx, state, scenery)`. `drawHud` takes `(ctx, state)` and returns its buttons, which become part of the next frame's input and leave the state.
- `takeWorld` takes the world from the input and no longer asks the connection.
- `main.ts` is left with: connect, wait for the first picture, and the frame above.

Check: all four test commands, screenshots, and a full play-test.

### 6. Rewrite the notes

- Replace the "Client design" section of `CLAUDE.md` with the new rules: the shell and the core, orders, the scenery, and that nothing assigns to the state.
- Add `npm run test:input` to "Commands" and "Checking a change".

## What stays impure, on purpose

- **The shell:** reading the time, the network and the DOM; carrying out orders; drawing.
- **The scenery:** particles and wakes, with their own randomness.
- **The world:** `state.world` is rebuilt from each snapshot by the connection. The core only reads it.
- **The rules in `src/sim`:** they change the world in place, on the server. This plan does not touch them.

## What gets worse

- **Steps 1 to 3 move all input handling again**, with only play-testing to check it until the script arrives in step 3.
- **Orders add ceremony.** A sound is returned up to the shell where today it is played on the spot.
- **Purity is a convention.** `readonly` catches assignment. It does not catch a stray `Math.random()` or `performance.now()` in the core.
- **Two styles remain in the codebase:** a pure client around rules that change the world in place.
- **A new state object is made several times a frame.** The state is small, so the cost is slight, but it is not nothing.
- **The HUD's buttons are still one frame behind the click.** Removing that would mean working out each panel's layout apart from painting it, which this plan leaves alone.

## Open decisions

1. **How a step returns orders.** The plan has each step return `{ state, orders }`, as Elm does. The alternative is a list of pending orders kept on the state, which the shell empties each frame. That would be state that exists only to be cleared.
2. **Whether the camera belongs to the state or the scenery.** It eases toward its target every frame and is read by `pointerWorld`, so the plan keeps it in the state.
3. **Names.** "Orders" and "presses" (`keyPresses` in the frame above, `Press` in step 2) are placeholders. The usual name for orders is "effects", which the particle system already has; "commands" is taken by what is sent to the server. Candidates raised so far: `Output` to pair with `FrameInput`; `Effect`, after renaming the particle class `Particles`; `uiEvents` and `worldEvents` for the two kinds of event in the frame's input. To be settled before step 2.
4. **Whether `readInput` is an order.** The plan leaves it as a pure read that the shell sends once a frame, since it is sent whether or not anything changed.

## As built

The plan was carried out in one change, not six. These are the places the code differs from it.

- **Names.** Orders are `Order` and a step's result is `Step`, both in `src/orders.ts`. Presses are `Press` in `src/events.ts`, and the frame's input carries them as `keyPresses`. These are still placeholders.
- **There is no `shell` object.** The connection, the sound, the canvas and the scenery are constants in `main.ts`, since nothing else is handed them.
- **`Press` is smaller.** A key press does not say whether it is the first; `handle` works that out from the keys already down. There is no resize press: the size of the view is read every frame and is part of the frame's input.
- **`Order` has `{ mute }` in place of `toggleMute` and `unlockSound`.** Whether sound is off is now in the state, so the message and the order agree. Waking the sound stays in the listeners, because browsers only allow it while the key or button is still going down. So does stopping the browser's own answer to a key or click.
- **Listening starts before the world arrives.** Presses made while waiting are dropped, but the first one wakes the sound.
- **`handle` lives in `src/handle.ts`**, with the HUD's button presses and the held keys. `src/events.ts` holds only the listeners and the `Press` type. The frame's order is in `src/update.ts`.
- **`fitCanvas` moved to `src/render/frame.ts`**, with a `Viewport` type, since it touches the page and so cannot be an action.
- **The world's sounds are played by a small `hear` function in `main.ts`.**
- **`scripts/input-check.ts` has 20 checks.** They freeze the state before every step, so a step that assigned to it would throw. Freezing does not reach inside the `Map` of held keys or the `Set` of keys down; `ReadonlyMap` and `ReadonlySet` guard those at compile time only.
- **Orders were renamed outputs** when units came to be given orders (change 15 of `ecs-plan.md`). The type is `Output` in `src/outputs.ts`, and a `Step` holds `outputs`. An order is now only what a player tells a unit to do.
