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
  frame.ts      Camera, Frame, visible()
  draw/         one file per kind of thing drawn, with its own colours and constants
  hud.ts        the HUD (not yet on the client design below)
src/            the client
scripts/        sim-check.ts and server-check.ts
```

## Client design

Three rules, taken from lichess-org/chessground:

1. **One state object**, made once in `main.ts` by `defaults()` in `state.ts`, when the world first arrives. No other client module exports data.
2. **Every module is functions that take the state first**: `bind(s)`, `updateCamera(s)`, `buildView(s)`. Modules receive state; they do not import each other's.
3. **Only `actions.ts` assigns to the state.** Handlers in `events.ts` and `layers.ts` decide what was meant and call an action. Actions do not play sounds or send commands; the caller does that beside the action.

Supporting conventions:

- `view.ts` holds pure reads of the state and changes nothing.
- The state is made when the first snapshot arrives, so `s.game` is always a world. Before that, `main.ts` only draws the waiting screen.
- Three things are written as one ordered list each, in one place: the paint order (`scene.ts`), the input layers (`layers.ts`), and the frame order (`main.ts`). Keep them as literal lists.
- A painter called by the scene takes `(f: Frame, thing)` and culls with `visible()`.

## Checking a change

- Run `npm run typecheck`, `npm run test:sim` and `npm run test:server`.
- For anything drawn, compare screenshots before and after against a throwaway server: `STORE=memory PORT=8099 npm run server`, the client on another port, and headless Chrome with `--screenshot`. Debug parameters that still work: `zoom`, `select=x,y`, `open`, `build=<piece>` (hammer in hand), `menu`, `grenade`, `cursor=x,y`.
- Input handling has no automated check. Ask me to play it.

## Code style

- Comments are plain sentences saying what something is for, written for a reader who has not seen the rest of the file. No banners of jargon.
- Keep a function's constants and colours in the same file as the function.
- Prefer a short literal list over a registry or a class hierarchy.

## Commits

- Commit only when I ask. I commit straight to `main`.
- Subject is a plain sentence in the imperative, with the Linear issue in brackets when there is one: `Add the seagull, the first monster that flies (ZAC-41)`.
- Body says what changed for someone playing or reading the code, then a short list of specifics.
- Leave unrelated working-tree changes out of the commit and tell me about them.
