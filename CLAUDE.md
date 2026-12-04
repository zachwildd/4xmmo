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
npm run server         # game server on :8080, saving to PostgreSQL
npm run server:dev     # the same, restarting whenever a file it uses changes
STORE=memory npm run server   # game server with nothing saved
npm run db             # start PostgreSQL in Docker
npm run typecheck
npm run test:sim       # rules of the world
npm run test:server    # server over a real socket, in memory
npm run test:input     # what keys and clicks lead to, with no browser
npm run build
```

The client always plays on a server. It connects to `ws://<this host>:8080` unless `?server=ws://host:port` names another. `&as=name` keeps a separate account in the same browser.

## Layout

```
src/sim/        the rules of the world; shared by client and server; no DOM, no network
src/net/        wire format and the client's connection
server/         the game server and its store
src/render/     drawing
  scene.ts      the view of the world and the paint order, nothing else
  frame.ts      Camera, Frame, visible(), Viewport, fitCanvas()
  scenery.ts    smoke, splashes and wakes: kept between frames, read only by drawing
  draw/         one file per kind of thing drawn, with its own colours and constants
  hud.ts        the HUD
src/            the client
scripts/        sim-check.ts, server-check.ts and input-check.ts
```

## Client design

A pure core inside a shell, the shape Elm and Redux use. `docs/pure-frame-plan.md` has the reasoning.

1. **`main.ts` is the shell.** It is the only code that reads the clock, the server and the page, and the only code that sends, plays or draws. Each frame it gathers a `FrameInput`, calls `update`, carries out the orders, and draws.
2. **Everything `update` calls is pure.** A function takes the state and returns the next one. It does not change the state it was given, and it cannot reach the connection, the sound or the canvas, because none of them is in the state.
3. **Outside effects are returned as orders.** A handler that wants a command sent or a sound played returns `{ send }` or `{ play }` in a `Step` (`orders.ts`); `main.ts` runs it.
4. **Only `actions.ts` builds states.** Handlers in `handle.ts` and `layers.ts` decide what was meant and call an action.

Supporting conventions:

- `State` (`state.ts`) is plain data with every field `readonly`. It is made when the first snapshot arrives, so `s.world` is always a world; the client only reads it.
- `view.ts` holds reads of the state.
- `events.ts` only turns what the keyboard and mouse did into `Press` values on a queue. It decides nothing.
- The scenery (`render/scenery.ts`) is the one thing that changes itself between frames. It belongs to the shell and only drawing reads it.
- `drawScene(ctx, s, scenery)` and `drawHud(ctx, s)` read the state. The HUD returns where its buttons are, which `main.ts` hands back as input to the next frame.
- Three things are written as one ordered list each, in one place: the paint order (`scene.ts`), the input layers (`layers.ts`), and the frame order (`update.ts`). Keep them as literal lists.
- A painter called by the scene takes `(f: Frame, thing)` and culls with `visible()`.
- Nothing enforces purity beyond `readonly`. Do not call `Math.random()`, `performance.now()` or anything on `window` from the core.

## Checking a change

- Run `npm run typecheck`, `npm run test:sim`, `npm run test:server` and `npm run test:input`.
- For anything drawn, compare screenshots before and after against a throwaway server: `STORE=memory PORT=8099 npm run server`, the client on another port, and headless Chrome with `--screenshot`. Debug parameters that still work: `zoom`, `select=x,y`, `open`, `build=<piece>` (hammer in hand), `menu`, `grenade`, `cursor=x,y`.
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
