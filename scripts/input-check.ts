// Checks what the keyboard and the mouse lead to, with no browser: each check hands
// handle() or update() a state and what the player did, and looks at the state and
// the outputs that come back. Run with `npm run test:input`.
import { closeStale, pinPointer } from '../src/actions.ts';
import type { Button } from '../src/buttons.ts';
import type { Press } from '../src/events.ts';
import { handle } from '../src/handle.ts';
import type { Output, Step } from '../src/outputs.ts';
import type { Command } from '../src/sim/commands.ts';
import { addShip } from '../src/sim/game.ts';
import { each } from '../src/sim/entities.ts';
import { dropItems } from '../src/sim/components/stack.ts';
import type { GameEvent, World } from '../src/sim/game.ts';
import { placeGhost } from '../src/sim/components/building.ts';
import { nearIsland } from '../src/sim/islands.ts';
import { defaults } from '../src/state.ts';
import type { State } from '../src/state.ts';
import { TOAST_MS } from '../src/toasts.ts';
import { update } from '../src/update.ts';
import { pointerWorld, readInput } from '../src/view.ts';
import { soloGame } from './solo.ts';

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}

const VIEW = { width: 1280, height: 800, dpr: 1 };

/**
 * Freeze a state and the plain values in it, so that any step that tried to change the state
 * it was given would throw. The world is left alone: the checks set it up as they go.
 */
function frozen(s: State): State {
  for (const v of [s.viewport, s.toasts, s.cam, s.zoom, s.mouse, s.pinned]) if (v) Object.freeze(v);
  return Object.freeze(s);
}

/** A fresh client looking at a world, on foot on the home beach. */
/** A fresh client looking at a world as the one player in it. */
const client = (g: ReturnType<typeof soloGame>): State => frozen(defaults(g, g.local.id, VIEW, 1000, false));
const ashore = (): State => client(soloGame());

// Open water, for a client at the helm: the first cell centre with no island within 450 m.
let SEA = { x: 0, y: 0 };
search: for (let r = 1; r < 8; r++)
  for (let cy = -r; cy <= r; cy++)
    for (let cx = -r; cx <= r; cx++) {
      const p = { x: (cx + 0.5) * 700, y: (cy + 0.5) * 700 };
      if (!nearIsland(p.x, p.y, 450)) { SEA = p; break search; }
    }
const atHelm = (): State => client(soloGame(1, SEA));

/** Do several things one after another, freezing the state between them, and gather the outputs. */
function play(s: State, presses: Press[], buttons: Button[] = []): Step {
  const outputs: Output[] = [];
  for (const p of presses) {
    const st = handle(frozen(s), p, buttons);
    s = st.state;
    outputs.push(...st.outputs);
  }
  return { state: frozen(s), outputs };
}
const key = (code: string): Press => ({ on: 'key', code });
const click = (button: 0 | 1 | 2 = 0, shift = false): Press => ({ on: 'click', button, shift });
const sent = (st: Step): Command[] => st.outputs.flatMap((o) => ('send' in o ? [o.send] : []));
const played = (st: Step): string[] => st.outputs.flatMap((o) => ('play' in o ? [o.play] : []));
/** The same state with the cursor held at a world point. */
const at = (s: State, x: number, y: number): State => frozen(pinPointer(s, x, y));
/** One whole frame with nothing happening in the world. */
const frame = (s: State, now: number, keyPresses: Press[] = [], events: GameEvent[] = [], world: World = s.world): Step =>
  update(frozen(s), { now, world, you: s.me.id, events, keyPresses, viewport: VIEW, buttons: [] });

// --- What is in hand ---------------------------------------------------------------
{
  const hammer = play(ashore(), [key('Digit2')]);
  const grenade = play(ashore(), [key('Digit3')]);
  const back = play(grenade.state, [key('Digit1')]);
  check('1, 2 and 3 take the weapon, the hammer and a grenade in hand', hammer.state.hand === 'hammer' && grenade.state.hand === 'grenade' && back.state.hand === 'weapon' && played(hammer)[0] === 'click', `2: ${hammer.state.hand}; 3: ${grenade.state.hand}; then 1: ${back.state.hand}`);

  const wheel = play(atHelm(), [key('Digit2')]);
  check('nothing can be taken in hand at the wheel', wheel.state.hand === 'weapon' && played(wheel)[0] === 'error', `2 at the helm: holding the ${wheel.state.hand}, heard "${played(wheel)[0]}"`);

  const none = ashore();
  none.me.person.storage.items.grenade = 0;
  const refused = play(none, [key('Digit3')]);
  const spent = grenade.state;
  spent.me.person.storage.items.grenade = 0;
  check('a grenade is only in hand while there is one', refused.state.hand === 'weapon' && played(refused)[0] === 'error' && closeStale(spent).hand === 'weapon', `3 with none: holding the ${refused.state.hand}; the last one thrown: holding the ${closeStale(spent).hand}`);
}

// --- Orders --------------------------------------------------------------------------
{
  const g = soloGame();
  const sloop = addShip(g, g.local, 'sloop');
  const enemy = g.ships.find((o) => o.owner === undefined)!;
  dropItems(g, g.player.pos.x + 40, g.player.pos.y + 300, 'timber', 3, 0);
  const goods = [...each(g, 'pos', 'stack')].at(-1)!;
  const s = client(g);
  const c = s.me.person;
  const chosen = play(at(s, sloop.pos.x, sloop.pos.y), [click()]).state;
  const there = { x: c.pos.x + 40, y: c.pos.y + 300 };
  const sentTo = play(at(chosen, there.x, there.y), [click(2)]);
  const added = play(at(chosen, there.x, there.y), [click(2, true)]);
  const order = sent(sentTo)[0] as Extract<Command, { c: 'order' }> | undefined;
  const nothing = play(at(s, there.x, there.y), [click(2)]);
  const theirs = play(at(play(at(s, enemy.pos.x, enemy.pos.y), [click()]).state, there.x, there.y), [click(2)]);
  const hammer = play(at(play(chosen, [key('Digit2')]).state, there.x, there.y), [click(2)]);
  check('a right click with a ship of yours selected sends her to the cursor', chosen.selected?.id === sloop.id && order?.c === 'order' && order.unit === sloop.id && order.order.x === there.x && order.order.y === there.y && !order.queue && (sent(added)[0] as { queue?: boolean }).queue === true && played(sentTo)[0] === 'click' && sent(nothing).length === 0 && sent(theirs).length === 0 && sent(hammer).length === 0 && hammer.state.menu, `sent ${JSON.stringify(order)}; with shift, queue: ${(sent(added)[0] as { queue?: boolean })?.queue}; nothing selected: ${sent(nothing).length} sent; an enemy selected: ${sent(theirs).length} sent; hammer in hand: list open ${hammer.state.menu}`);
  const against = sent(play(at(chosen, enemy.pos.x, enemy.pos.y), [click(2)]))[0] as Extract<Command, { c: 'order' }> | undefined;
  const own = sent(play(at(chosen, g.player.pos.x, g.player.pos.y), [click(2)]))[0] as Extract<Command, { c: 'order' }> | undefined;
  check('a right click on another ship sends her against it, and on one of your own sends her there', against?.order.do === 'attack' && against.order.target === enemy.id && against.unit === sloop.id && own?.order.do === 'move', `on an enemy: ${JSON.stringify(against?.order)}; on your other ship: ${JSON.stringify(own?.order)}`);
  const afloat = sent(play(at(chosen, goods.pos.x, goods.pos.y), [click(2)]))[0] as Extract<Command, { c: 'order' }> | undefined;
  check('a right click on goods afloat sends her to gather them', afloat?.order.do === 'gather' && afloat.order.from === goods.id && afloat.unit === sloop.id, `on loose timber: ${JSON.stringify(afloat?.order)}`);
}

// --- The hammer ----------------------------------------------------------------------
{
  const s = play(ashore(), [key('Digit2')]).state;
  const c = s.me.person;
  const near = play(at(s, c.pos.x - 3, c.pos.y - 3), [click()]);
  const far = play(at(s, c.pos.x - 3, c.pos.y - 12), [click()]);
  const place = sent(near)[0];
  check('a click with the hammer sets out its piece at the cursor', place?.c === 'place' && place.kind === 'chest' && place.x === c.pos.x - 3 && played(near)[0] === 'place' && played(far)[0] === 'error', `in reach: sent ${JSON.stringify(place)}, heard "${played(near)[0]}"; out of reach: heard "${played(far)[0]}"`);

  const open = play(s, [click(2)]);
  const beside = play(open.state, [click()]);
  const list: Button[] = [{ x: 0, y: 0, w: 100, h: 100, press: { do: 'pick-piece', piece: 'storehouse' } }];
  const picked = play(open.state, [{ on: 'mouse', x: 10, y: 10 }, click()], list);
  check('a right click opens the list of pieces; a click on one chooses it, and a click beside it only closes it', open.state.menu && !beside.state.menu && sent(beside).length === 0 && picked.state.piece === 'storehouse' && !picked.state.menu && sent(picked).length === 0, `open: ${open.state.menu}; click beside: open ${beside.state.menu}, ${sent(beside).length} sent; click on Storehouse: building the ${picked.state.piece}`);

  const ghost = placeGhost(s.world, 'chest', c.pos.x - 3, c.pos.y - 3)!;
  const removed = play(at(s, ghost.pos.x, ghost.pos.y), [click(1)]);
  const nothing = play(at(s, c.pos.x + 4, c.pos.y), [click(1)]);
  const weapon = play(at(play(s, [key('Digit1')]).state, ghost.pos.x, ghost.pos.y), [click(1)]);
  check('a middle click with the hammer takes down what is under the cursor', sent(removed)[0]?.c === 'demolish' && (sent(removed)[0] as { id: number }).id === ghost.id && sent(nothing).length === 0 && sent(weapon).length === 0, `on a plan: sent ${JSON.stringify(sent(removed)[0])}; on bare ground: ${sent(nothing).length} sent; without the hammer: ${sent(weapon).length} sent`);
}

// --- Grenades ------------------------------------------------------------------------
{
  const s = play(ashore(), [key('Digit3')]).state;
  const c = s.me.person;
  const thrown = play(at(s, c.pos.x + 5, c.pos.y), [click()]);
  const t = sent(thrown)[0];
  c.thrower.cooldown = 1;
  const tooSoon = play(at(s, c.pos.x + 5, c.pos.y), [click()]);
  check('a click with a grenade in hand throws it to the cursor, and keeps them in hand', t?.c === 'throw' && t.x === c.pos.x + 5 && thrown.state.hand === 'grenade' && sent(tooSoon).length === 0 && played(tooSoon)[0] === 'error', `sent ${JSON.stringify(t)}, still holding the ${thrown.state.hand}; straight after a throw: ${sent(tooSoon).length} sent, heard "${played(tooSoon)[0]}"`);
}

// --- What is in front takes Escape first ------------------------------------------------
{
  const s = ashore();
  const ghost = placeGhost(s.world, 'chest', s.me.person.pos.x - 3, s.me.person.pos.y - 3)!;
  const all: State = frozen({ ...s, container: ghost, selected: { kind: 'building', id: ghost.id }, hand: 'hammer', menu: true });
  const seen: string[] = [];
  let st = all;
  for (let i = 0; i < 4; i++) {
    // Each Escape is a fresh press: the key comes up in between.
    st = play(st, [key('Escape'), { on: 'keyup', code: 'Escape' }]).state;
    seen.push(`${st.container ? 'container ' : ''}${st.selected ? 'details ' : ''}${st.menu ? 'list ' : ''}${st.hand}`);
  }
  check('Escape puts away one thing at a time, the one in front first', seen.join(' | ') === 'details list hammer | list hammer | hammer | weapon', seen.join(' | '));

  const held = play(atHelm(), [key('KeyW'), key('KeyW'), key('KeyW')]);
  check('a key held down counts once', sent(held).length === 1 && sent(held)[0].c === 'sail', `three keydowns of W without a keyup: ${sent(held).length} sent`);
}

// --- The world and the panels ---------------------------------------------------------
{
  const s = ashore();
  const c = s.me.person;
  const swing = play(at(s, c.pos.x + 2, c.pos.y), [click()]);
  const input = readInput(swing.state);
  const let_go = play(swing.state, [{ on: 'release' }]);
  check('a click on bare ground swings toward the cursor until the button comes up', swing.state.attacking && input.attack === true && Math.abs(input.aim ?? 9) < 1e-9 && !let_go.state.attacking && readInput(let_go.state).attack === false, `attacking: ${swing.state.attacking}, aim ${input.aim}; after release: ${let_go.state.attacking}`);

  const ghost = placeGhost(s.world, 'chest', c.pos.x - 3, c.pos.y - 3)!;
  const looked = play(at(s, ghost.pos.x, ghost.pos.y), [click()]);
  check('a click on a building opens its details and does not swing', looked.state.selected?.kind === 'building' && looked.state.selected.id === ghost.id && !looked.state.attacking && played(looked)[0] === 'click', `selected ${JSON.stringify(looked.state.selected)}; attacking: ${looked.state.attacking}`);

  const panel: Button[] = [
    { x: 0, y: 0, w: 300, h: 300, press: { do: 'nothing' } },
    { x: 10, y: 10, w: 50, h: 20, press: { do: 'act', ref: { kind: 'building', id: ghost.id }, id: 'cancel' } },
    { x: 200, y: 10, w: 20, h: 20, press: { do: 'deselect' } },
  ];
  const acted = play(looked.state, [{ on: 'mouse', x: 20, y: 20 }, click()], panel);
  const closed = play(looked.state, [{ on: 'mouse', x: 210, y: 20 }, click()], panel);
  const backing = play(looked.state, [{ on: 'mouse', x: 150, y: 150 }, click()], panel);
  const a = sent(acted)[0];
  check('a click on a panel presses its button, and its backing keeps the click from the world', a?.c === 'act' && a.id === 'cancel' && closed.state.selected === null && backing.state.selected !== null && !backing.state.attacking && sent(backing).length === 0, `button: sent ${JSON.stringify(a)}; close: selected ${closed.state.selected}; backing: still selected, attacking ${backing.state.attacking}`);

  const rows: Button[] = [{ x: 0, y: 0, w: 50, h: 20, press: { do: 'move', building: 7, dir: 'in', item: 'timber', qty: 12 } }];
  const withBox: State = frozen({ ...s, container: ghost });
  const one = sent(play(withBox, [{ on: 'mouse', x: 5, y: 5 }, click()], rows))[0] as { qty: number };
  const stack = sent(play(withBox, [{ on: 'mouse', x: 5, y: 5 }, click(0, true)], rows))[0] as { qty: number };
  check('a row in a container moves one on a click and the whole stack on a shift-click', one.qty === 1 && stack.qty === 12, `click: ${one.qty}; shift-click: ${stack.qty}`);
}

// --- Keys at the helm, and sound --------------------------------------------------------
{
  const s = atHelm();
  const both = sent(play(s, [key('Space')]));
  const port = sent(play(s, [key('KeyQ')]));
  check('at the helm Q and E fire a broadside and Space fires both', both.length === 2 && both.every((c) => c.c === 'fire') && port.length === 1 && (port[0] as { side: number }).side === 0, `Space: ${both.length} fire commands; Q: side ${(port[0] as { side: number }).side}`);

  const off = play(ashore(), [key('KeyM')]);
  const on = play(off.state, [{ on: 'keyup', code: 'KeyM' }, key('KeyM')]);
  const mute = off.outputs.find((o) => 'mute' in o) as { mute: boolean } | undefined;
  check('M turns sound off and on, and says so', off.state.muted && mute?.mute === true && off.state.toasts.at(-1)?.text === 'Sound off' && !on.state.muted && on.state.toasts.at(-1)?.text === 'Sound on', `first M: muted ${off.state.muted}, "${off.state.toasts.at(-1)?.text}"; second: muted ${on.state.muted}, "${on.state.toasts.at(-1)?.text}"`);
}

// --- A whole frame -------------------------------------------------------------------------
{
  // F aboard: a tap is the usual action, a hold is the other one, and never both.
  const s = atHelm();
  const down = frame(s, 1016, [key('KeyF')]);
  const tap = frame(down.state, 1116, [{ on: 'keyup', code: 'KeyF' }]);
  const hold = frame(down.state, 1516);
  const after = frame(hold.state, 1600, [{ on: 'keyup', code: 'KeyF' }]);
  check('aboard, a tap of F and a hold of F are different commands', sent(down).length === 0 && sent(tap).map((c) => c.c).join() === 'interact' && sent(hold).map((c) => c.c).join() === 'hold' && sent(after).length === 0, `down: ${sent(down).length} sent; up after 100 ms: ${sent(tap).map((c) => c.c)}; still down after 500 ms: ${sent(hold).map((c) => c.c)}; then up: ${sent(after).length} sent`);

  const slow = frame(ashore(), 6000);
  check('a long gap between frames counts as a tenth of a second', slow.state.dt === 0.1 && slow.state.now === 6000, `5 s gap: dt ${slow.state.dt}`);

  const pickup: GameEvent = { type: 'pickup', item: 'timber', qty: 3, into: 'pack' };
  const got = frame(ashore(), 1016, [], [pickup]);
  const more = frame(got.state, 1500, [], [pickup]);
  const later = frame(more.state, 1500 + TOAST_MS + 100);
  check('what happens in the world goes up as a message, adds up, and comes down in time', got.state.toasts.length === 1 && got.state.toasts[0].text.startsWith('+3 Timber') && more.state.toasts.length === 1 && more.state.toasts[0].text.startsWith('+6 Timber') && later.state.toasts.length === 0, `"${got.state.toasts[0]?.text}", then "${more.state.toasts[0]?.text}", then ${later.state.toasts.length} left`);

  const mid = frame(ashore(), 1016, [{ on: 'mouse', x: 640, y: 400 }]).state;
  const p = pointerWorld(mid);
  const corner = pointerWorld(frame(mid, 1032, [{ on: 'mouse', x: 0, y: 0 }]).state);
  check('the mouse points at the world through the camera', Math.abs(p.x - mid.cam.x) < 1e-9 && Math.abs(p.y - mid.cam.y) < 1e-9 && corner.x < p.x - 40 && corner.y < p.y - 25, `middle of the view: ${(p.x - mid.cam.x).toFixed(2)}, ${(p.y - mid.cam.y).toFixed(2)} from the camera; corner: ${(corner.x - p.x).toFixed(0)}, ${(corner.y - p.y).toFixed(0)} m`);

  const zoomed = frame(ashore(), 1016, [{ on: 'wheel', deltaY: -200 }]).state;
  const lost = frame(ashore(), 1016, [key('KeyD'), { on: 'blur' }]).state;
  check('the wheel zooms for what you are doing, and losing the window lets every key go', zoomed.zoom.foot > 14 && zoomed.zoom.ship === 2.6 && lost.keys.size === 0, `foot zoom ${zoomed.zoom.foot.toFixed(1)}, ship zoom ${zoomed.zoom.ship}; keys down after blur: ${lost.keys.size}`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall input checks passed');
process.exit(failures ? 1 : 0);
