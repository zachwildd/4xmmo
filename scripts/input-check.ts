// Checks what the keyboard and the mouse lead to, with no browser: each check hands
// handle() or update() a state and what the player did, and looks at the state and
// the outputs that come back. Run with `npm run test:input`.
import { offered, shipTried } from '../src/upgrades.ts';
import { closeStale, takeWorld } from '../src/actions.ts';
import type { ButtonPress } from '../src/buttons.ts';
import { toScreen, toWorld } from '../src/camera.ts';
import type { Press } from '../src/events.ts';
import { readFlags } from '../src/flags.ts';
import { handle } from '../src/handle.ts';
import type { Output, Step } from '../src/outputs.ts';
import type { Command } from '../src/sim/commands.ts';
import { rebuild, shipApart } from '../src/sim/components/hull.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import { restoreGuns } from '../src/sim/components/guns.ts';
import type { Mount } from '../src/sim/components/guns.ts';
import { def, KINDS } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import { addShip } from '../src/sim/game.ts';
import { place } from '../src/sim/components/pos.ts';
import type { GameEvent, World } from '../src/sim/game.ts';
import { distanceToNearestShoreline, HOME } from '../src/sim/islands.ts';
import { groundHeight } from '../src/ground.ts';
import { defaults } from '../src/state.ts';
import type { State } from '../src/state.ts';
import { TOAST_MS } from '../src/toasts.ts';
import { unitMenuFor } from '../src/render/unitMenu.ts';
import { update } from '../src/update.ts';
import { pointerWorld, readInput } from '../src/view.ts';
import { shipAt, soloGame } from './solo.ts';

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
  for (const v of [s.viewport, s.toasts, s.cam, s.mouse, s.refit]) if (v) Object.freeze(v);
  return Object.freeze(s);
}

/** A fresh client looking at a world as the one player in it. */
const client = (g: ReturnType<typeof soloGame>): State => frozen(defaults(g, g.local.id, VIEW, 1000, false));
const atHome = (): State => client(soloGame());

// Open water: the first cell centre with no island within 450 m.
let SEA = { x: 0, y: 0 };
search: for (let r = 1; r < 8; r++)
  for (let cy = -r; cy <= r; cy++)
    for (let cx = -r; cx <= r; cx++) {
      const p = { x: (cx + 0.5) * 700, y: (cy + 0.5) * 700 };
      if (distanceToNearestShoreline(p.x, p.y) >= 450) { SEA = p; break search; }
    }
const atSea = (): State => client(soloGame(1, SEA));

/** Do several things one after another, freezing the state between them, and gather the outputs. */
function play(s: State, presses: Press[]): Step {
  const outputs: Output[] = [];
  for (const p of presses) {
    const st = handle(frozen(s), p);
    s = st.state;
    outputs.push(...st.outputs);
  }
  return { state: frozen(s), outputs };
}
const key = (code: string): Press => ({ on: 'key', code });
const click = (shift = false): Press => ({ on: 'click', shift });
const sent = (st: Step): Command[] => st.outputs.flatMap((o) => ('send' in o ? [o.send] : []));
const played = (st: Step): string[] => st.outputs.flatMap((o) => ('play' in o ? [o.play] : []));
/** The same state with the mouse over a world point. */
const at = (s: State, x: number, y: number): State => frozen({ ...s, mouse: toScreen(s.cam, VIEW, x, y) });
/** The same world with ships of these kinds carrying so much gold, as a server would next send it. */
const withGold = (s: State, gold: { [kind: string]: number }): World => {
  const entities = s.world.entities.map((e) => (e.owner === s.me.id && e.kind in gold ? { ...e, gold: gold[e.kind] } : e));
  return { ...s.world, entities, players: s.world.players.map((p) => ({ ...p, ship: (entities.find((e) => e.id === p.ship?.id) ?? null) as Ship | null })) };
};
/** One whole frame with nothing happening in the world. */
const frame = (s: State, now: number, keyPresses: Press[] = [], events: GameEvent[] = [], world: World = s.world): Step =>
  update(frozen(s), { now, world, you: s.me.id, events, keyPresses, viewport: VIEW });

// --- Keys and sound ---------------------------------------------------------------------
{
  const held = play(atSea(), [key('KeyW'), key('KeyW'), key('KeyW')]);
  check('a key held down counts once', sent(held).length === 1 && sent(held)[0].c === 'sail', `three keydowns of W without a keyup: ${sent(held).length} sent`);
  const furled = atSea();
  furled.me.ship.sails.notch = 0;
  const [more, less] = [play(furled, [key('ArrowUp')]), play(furled, [key('KeyS')])];
  check('W asks for more sail and S for less, and the sails are heard only if there is a notch to go', (sent(more)[0] as { d?: number }).d === 1 && played(more).join() === 'sail' && (sent(less)[0] as { d?: number }).d === -1 && played(less).length === 0, `with none set: up sent ${JSON.stringify(sent(more))} and played "${played(more)}"; down sent ${JSON.stringify(sent(less))} and played "${played(less)}"`);
  const steering = readInput(play(furled, [key('KeyD')]).state).turn;
  const view = readInput(furled);
  check('the server is told where the view is', view.lookAt?.x === furled.cam.x && view.lookAt?.y === furled.cam.y, JSON.stringify(view.lookAt));
  check('D puts the rudder over to starboard and A to port', steering === 1 && readInput(play(furled, [key('KeyA')]).state).turn === -1, `D: ${steering}`);

  const s = atSea();
  const fired = sent(play(s, [{ on: 'mouse', x: 300, y: 200 }, click()]));
  const aimed = pointerWorld({ ...s, mouse: { x: 300, y: 200 } } as State);
  const shot = fired[0] as { c: string; x: number; y: number } | undefined;
  check('a left click fires at the point under the mouse', fired.length === 1 && shot?.c === 'fire' && Math.abs(shot.x - aimed.x) < 0.01 && Math.abs(shot.y - aimed.y) < 0.01, `sent ${JSON.stringify(shot)}; the mouse is over ${aimed.x.toFixed(1)}, ${aimed.y.toFixed(1)}`);
  const steel = play(client(soloGame(1, SEA, 'destroyer')), [{ on: 'mouse', x: 300, y: 200 }]).state;
  const [follow, under] = [readInput(steel).aimAt, pointerWorld(steel)];
  const unled = readInput(play(s, [{ on: 'mouse', x: 300, y: 200 }]).state).aimAt;
  check('turrets are sent the point under the mouse to follow, and a ship with none sends no point', follow?.x === under.x && follow.y === under.y && unled === undefined, `a destroyer: ${JSON.stringify(follow)}; a brig: ${JSON.stringify(unled)}`);
  const keys = play(s, [key('KeyQ'), key('KeyE'), key('Digit3'), key('Escape')]);
  check('keys that mean nothing do nothing', keys.outputs.length === 0, `${keys.outputs.length} outputs`);

  // Space launches torpedoes. No ship has a mount for a tube yet, so a brig's first mount is made one while this is checked, and put back after.
  const mounts = KINDS.brig.guns.mounts as Mount[];
  // A brig as she is built, asked first: she has no mount for a tube.
  const none = play(s, [{ on: 'mouse', x: 300, y: 200 }, key('Space')]);
  const refused = play(s, [key('Digit2')]);
  mounts[0].type = 'tube';
  try {
    const g = soloGame(1, SEA);
    restoreGuns(g.local.ship.guns, def(g.local.ship, 'guns'), ['torpedo-tube']);
    const tubed = client(g);
    const launched = play(tubed, [{ on: 'mouse', x: 300, y: 200 }, key('Space')]);
    const over = pointerWorld({ ...tubed, mouse: { x: 300, y: 200 } } as State);
    const torpedo = sent(launched)[0] as { c: string; x: number; y: number; type?: string } | undefined;
    check('on a ship with a tube fitted, Space launches torpedoes at the point under the mouse', sent(launched).length === 1 && torpedo?.c === 'fire' && torpedo.type === 'tube' && Math.abs(torpedo.x - over.x) < 0.01 && Math.abs(torpedo.y - over.y) < 0.01 && played(launched).length === 0, `sent ${JSON.stringify(torpedo)}; the mouse is over ${over.x.toFixed(1)}, ${over.y.toFixed(1)}`);
    const gun = sent(play(tubed, [{ on: 'mouse', x: 300, y: 200 }, click()]))[0] as { c: string; type?: string } | undefined;
    check('and a left click still fires her guns, with no sort named', gun?.c === 'fire' && !('type' in gun), `sent ${JSON.stringify(gun)}`);
    const chosen = play(tubed, [key('Digit2')]);
    const fires = (st: State) => (sent(play(st, [{ on: 'mouse', x: 300, y: 200 }, click()]))[0] as { type?: string } | undefined)?.type ?? 'guns';
    const back = play(chosen.state, [key('Digit1')]);
    check('2 has a click launch torpedoes and 1 has it fire the guns again, and 2 is refused with no tube', fires(chosen.state) === 'tube' && fires(back.state) === 'guns' && refused.state.firing === 'gun' && played(refused)[0] === 'error', `after 2 a click fires ${fires(chosen.state)}, after 1 ${fires(back.state)}; with no tube, ${refused.state.firing} and "${played(refused)[0]}"`);
    // The tube taken off again: the mount is there and nothing stands on it.
    restoreGuns(g.local.ship.guns, def(g.local.ship, 'guns'), [null]);
    const empty = play(client(g), [{ on: 'mouse', x: 300, y: 200 }, key('Space')]);
    const lost = closeStale({ ...client(g), firing: 'tube' });
    check('a ship that has lost her tubes goes back to firing her guns', lost.firing === 'gun', `firing ${lost.firing}`);
    check('Space does nothing at all on a ship with no tube fitted', empty.outputs.length === 0 && none.outputs.length === 0, `with an empty tube mount: ${JSON.stringify(empty.outputs)}; with no tube mount: ${JSON.stringify(none.outputs)}`);
    // With an RPG as well, 2 goes from one to the other and round again.
    restoreGuns(g.local.ship.guns, def(g.local.ship, 'guns'), ['torpedo-tube', 'rpg']);
    const [two, three, four] = [1, 2, 3].map((n) => play(client(g), Array.from({ length: n }, () => [key('Digit2'), { on: 'keyup', code: 'Digit2' } as Press]).flat()).state.firing);
    check('2 pressed again goes on to her next secondary weapon, and round again', `${two} ${three} ${four}` === 'tube rpg tube', `${two}, ${three}, ${four}`);
    const bySpace = (st: State) => (sent(play(st, [key('Space')]))[0] as { type?: string } | undefined)?.type;
    const [first, picked] = [bySpace(client(g)), bySpace({ ...client(g), firing: 'rpg' })];
    restoreGuns(g.local.ship.guns, def(g.local.ship, 'guns'), [null, 'rpg']);
    const alone = play(client(g), [key('Space')]);
    check('Space fires an RPG and leaves her guns chosen; with torpedoes too, it fires the one that is chosen, or else the torpedoes', bySpace(client(g)) === 'rpg' && alone.state.firing === 'gun' && first === 'tube' && picked === 'rpg', `an RPG alone: ${bySpace(client(g))}; both, guns chosen: ${first}; both, RPG chosen: ${picked}`);
    const rocket = play(client(g), [key('Digit2')]).state;
    const cannons = play(rocket, [key('Digit1')]).state;
    g.local.ship.guns.mounts[1].wrecked = true;
    const knocked = closeStale({ ...client(g), firing: 'rpg' });
    check('on a ship with an RPG, 2 has a click fire that alone, 1 her guns, and losing it goes back to her guns', fires(rocket) === 'rpg' && fires(cannons) === 'guns' && knocked.firing === 'gun', `after 2: ${fires(rocket)}; after 1: ${fires(cannons)}; knocked out: ${knocked.firing}`);
  } finally {
    mounts[0].type = 'gun';
  }

  {
    const g = soloGame(1, SEA);
    addShip(g, g.local, 'cutter');
    const before = client(g);
    const now = takeWorld(before, withGold(before, { brig: 50, cutter: 100 }), before.me.id);
    const same = takeWorld(now, now.world, now.me.id);
    check('a change in what any ship of theirs carries is said once, with what she has now', now.toasts.map((t) => t.text).join('; ') === '+50 gold: your brig carries 50; +100 gold: your cutter carries 100' && same.toasts.length === 2, now.toasts.map((t) => t.text).join('; '));
  }

  const off = play(atHome(), [key('KeyM')]);
  const on = play(off.state, [{ on: 'keyup', code: 'KeyM' }, key('KeyM')]);
  const mute = off.outputs.find((o) => 'mute' in o) as { mute: boolean } | undefined;
  check('M turns sound off and on, and says so', off.state.muted && mute?.mute === true && off.state.toasts.at(-1)?.text === 'Sound off' && !on.state.muted && on.state.toasts.at(-1)?.text === 'Sound on', `first M: muted ${off.state.muted}, "${off.state.toasts.at(-1)?.text}"; second: muted ${on.state.muted}, "${on.state.toasts.at(-1)?.text}"`);
}

// --- A whole frame -------------------------------------------------------------------------
// The camera: an eye that is somewhere, looking at the world.
{
  const g = soloGame(1, SEA);
  g.maxEnemies = 0; g.ships = [g.player];
  const s = client(g);
  // From the screen to the world and back is where it started, whichever way the camera looks.
  let worst = 0;
  for (const turn of [-1.57, 0.4, 2.5]) for (const tilt of [0.2, 0.7, 1.4]) for (const [x, y] of [[640, 400], [200, 700], [1100, 500]]) {
    const cam = { ...s.cam, turn, tilt };
    const on = toWorld(cam, VIEW, x, y);
    const back = toScreen(cam, VIEW, on.x, on.y);
    worst = Math.max(worst, Math.hypot(back.x - x, back.y - y));
  }
  const middle = toWorld(s.cam, VIEW, 640, 400);
  const north = toScreen(s.cam, VIEW, s.cam.x, s.cam.y - 40);
  const behind = toScreen(s.cam, VIEW, s.cam.x, s.cam.y + 5000);
  check('the screen and the world agree on where things are', worst < 0.01 && Math.hypot(middle.x - s.cam.x, middle.y - s.cam.y) < 1e-6 && Math.abs(north.x - 640) < 1e-6 && north.y < 400 && north.scale < s.cam.zoom && behind.y > VIEW.height, `there and back within ${worst.toFixed(4)} px; a place to the north is higher up and smaller; one behind the camera is off the bottom`);

  // A ship stands up out of the water: pointing at her masts is pointing at her.
  const other = shipAt(g, g.player.pos.x + 10, g.player.pos.y - 90);
  const t = client(g);
  const masts = toScreen(t.cam, VIEW, other.pos.x, other.pos.y, 10);
  const at = pointerWorld({ ...t, mouse: masts } as State);
  const beyond = toWorld(t.cam, VIEW, masts.x, masts.y);
  const own = toScreen(t.cam, VIEW, g.player.pos.x, g.player.pos.y, 6);
  const past = pointerWorld({ ...t, mouse: own } as State);
  check('pointing at a ship\'s masts is pointing at her, and your own ship is looked past', Math.hypot(at.x - other.pos.x, at.y - other.pos.y) < 14 && Math.hypot(beyond.x - other.pos.x, beyond.y - other.pos.y) > 14 && Math.hypot(past.x - g.player.pos.x, past.y - g.player.pos.y) > 5, `${Math.hypot(at.x - other.pos.x, at.y - other.pos.y).toFixed(0)} m from her middle, where the sea under the mouse is ${Math.hypot(beyond.x - other.pos.x, beyond.y - other.pos.y).toFixed(0)} m past it`);

  // The ground has a height, the same for whoever asks, and pointing at a hill is pointing at the place on it.
  let hill = { x: 0, y: 0, high: 0 };
  for (let x = -500; x <= 500; x += 20) for (let y = -500; y <= 500; y += 20) {
    const [hx, hy] = [HOME.middle.x + x, HOME.middle.y + y];
    if (groundHeight(hx, hy) > hill.high) hill = { x: hx, y: hy, high: groundHeight(hx, hy) };
  }
  const h = client(soloGame());
  const over = { ...h.cam, x: hill.x, y: hill.y, z: hill.high };
  const top = pointerWorld({ ...h, cam: over, mouse: toScreen(over, VIEW, hill.x, hill.y, hill.high) } as State);
  check('land is above the sea and the sea bed below it, and a hill is pointed at where it stands', hill.high > 4 && groundHeight(SEA.x, SEA.y) < 0 && Math.hypot(top.x - hill.x, top.y - hill.y) < 1.5, `the highest hill is ${hill.high.toFixed(1)} m; pointing at it misses by ${Math.hypot(top.x - hill.x, top.y - hill.y).toFixed(2)} m`);

  // Dragging turns the camera.
  const drag: Press = { on: 'turn', dx: 100, dy: -1000 };
  const turned = play(s, [drag]).state;
  check('a drag turns and tilts the camera, never under the sea', turned.cam.turn !== s.cam.turn && turned.cam.tilt > 0, `turned ${(turned.cam.turn - s.cam.turn).toFixed(2)}, tilt ${turned.cam.tilt}`);
}

{
  const slow = frame(atHome(), 6000);
  check('a long gap between frames counts as a tenth of a second', slow.state.dt === 0.1 && slow.state.now === 6000, `5 s gap: dt ${slow.state.dt}`);

  const broke = (what: 'mast' | 'gun'): GameEvent => ({ type: 'broke', what, x: 0, y: 0, to: 0 });
  const got = frame(atHome(), 1016, [], [broke('gun')]);
  const more = frame(got.state, 1500, [], [broke('mast')]);
  const later = frame(more.state, 1500 + TOAST_MS + 100);
  check('what happens in the world goes up as a message, and comes down in time', got.state.toasts.length === 1 && got.state.toasts[0].text === 'A gun is knocked out' && more.state.toasts.length === 2 && later.state.toasts.length === 0, `"${got.state.toasts[0]?.text}", then ${more.state.toasts.length} up, then ${later.state.toasts.length} left`);

  const chase = frame(atHome(), 1016, [], [{ type: 'gave-up', x: 0, y: 0, ship: 'brig', chased: 'sloop' }]).state.toasts;
  check('a player is told of a chase that is given up', chase.length === 1 && chase[0].text === 'Your brig gave up the chase: the sloop is too fast', chase.map((t) => t.text).join('; '));

  // A ship of somebody else's is pointed at where her side meets the line of sight. One of the player's own is looked past, since their shot goes through her.
  const sea = soloGame(1, SEA);
  const beyond = { x: SEA.x + 40, y: SEA.y - 40 };
  const other = shipAt(sea, beyond.x, beyond.y);
  const aimed = at(client(sea), beyond.x, beyond.y);
  const onHer = pointerWorld(aimed);
  other.owner = sea.local.id;
  const pastHer = pointerWorld(aimed);
  check('the mouse points at another ship, and through one of the player\'s own', Math.hypot(onHer.x - beyond.x, onHer.y - beyond.y) > 1 && Math.hypot(pastHer.x - beyond.x, pastHer.y - beyond.y) < 0.5, `another's: ${Math.hypot(onHer.x - beyond.x, onHer.y - beyond.y).toFixed(1)} m short of her middle; their own: ${Math.hypot(pastHer.x - beyond.x, pastHer.y - beyond.y).toFixed(1)}`);

  const mid = frame(atHome(), 1016, [{ on: 'mouse', x: 640, y: 400 }]).state;
  const p = pointerWorld(mid);
  const corner = pointerWorld(frame(mid, 1032, [{ on: 'mouse', x: 0, y: 0 }]).state);
  check('the mouse points at the world through the camera', Math.abs(p.x - mid.cam.x) < 1e-6 && Math.abs(p.y - mid.cam.y) < 3 && corner.x < p.x - 40 && corner.y < p.y - 25, `middle of the view: ${(p.x - mid.cam.x).toFixed(2)}, ${(p.y - mid.cam.y).toFixed(2)} from the camera; corner: ${(corner.x - p.x).toFixed(0)}, ${(corner.y - p.y).toFixed(0)} m`);

  const zoomed = frame(atHome(), 1016, [{ on: 'wheel', deltaY: -200 }]).state;
  const lost = frame(atHome(), 1016, [key('KeyD'), { on: 'blur' }]).state;
  check('the wheel zooms in, and losing the window lets every key go', zoomed.zoom > atHome().zoom && lost.keys.size === 0, `zoom ${atHome().zoom} → ${zoomed.zoom.toFixed(1)}; keys down after blur: ${lost.keys.size}`);
}

// --- The refit screen ----------------------------------------------------------------------
{
  const opened = (kind: KindId, gold = 0): State => {
    const s = client(soloGame(1, SEA, kind));
    s.me.ship.gold = gold;
    return play(s, [key('KeyR'), { on: 'button', press: { do: 'look', kind: null } }]).state;
  };
  const press = (button: ButtonPress): Press => ({ on: 'button', press: button });
  const up: Press = { on: 'keyup', code: 'KeyR' };
  /** Open a label, choose a mount under it if it has any, and pick something from the list. */
  const picking = (topic: 'gun' | 'cloth' | 'battery' | 'bow', id: string, mount?: number | 'all'): Press[] => [press({ do: 'open', topic }), ...(mount === undefined ? [] : [press({ do: 'gun', mount })]), press({ do: 'pick', id })];
  /** The same, and press the button on its card. */
  const having = (...of: Parameters<typeof picking>): Press[] => [...picking(...of), press({ do: 'buy' })];
  /** What is open, in short. */
  const open = (s: State): string => (s.refit?.menu ? 'menu' : s.refit ? `${s.refit.looking ?? 'own'}/${s.refit.topic}/${s.refit.gun}` : 'shut');

  const shut = client(soloGame(1, SEA, 'brig'));
  const first = play(shut, [key('KeyR')]);
  const again = play(first.state, [up, key('KeyR')]);
  const sailed = play(first.state, [press({ do: 'shut' })]);
  check('R opens the refit screen on the menu of ships, and R or its button shuts it', open(first.state) === 'menu' && played(first)[0] === 'open' && open(again.state) === 'shut' && open(sailed.state) === 'shut', `R: ${open(first.state)}; R again: ${open(again.state)}; the button: ${open(sailed.state)}`);

  // Escape goes back one thing at a time.
  const deep = play(first.state, [press({ do: 'look', kind: 'galleon' }), press({ do: 'open', topic: 'gun' })]).state;
  const back = play(deep, [key('Escape')]).state;
  const menu = play(back, [{ on: 'keyup', code: 'Escape' }, key('Escape')]).state;
  const gone = play(menu, [{ on: 'keyup', code: 'Escape' }, key('Escape')]).state;
  check('Escape shuts the label, then goes back to the menu, then shuts the screen', [deep, back, menu, gone].map(open).join(' ') === 'galleon/gun/null galleon/null/null menu shut', [deep, back, menu, gone].map(open).join(', '));

  // With a list open there is one thing more to go back from, and the tray's own cross shuts both.
  const listed = play(first.state, [press({ do: 'look', kind: null }), press({ do: 'open', topic: 'gun' }), press({ do: 'gun', mount: 2 })]).state;
  const tray = play(listed, [key('Escape')]).state;
  const crossed = play(listed, [press({ do: 'look', kind: null })]).state;
  check('Escape shuts the list before the label', [listed, tray, crossed].map(open).join(' ') === 'own/gun/2 own/gun/null own/null/null', [listed, tray, crossed].map(open).join(', '));

  // Buying: every gun of a sort, one gun by itself, a part, and a ship.
  const rich = opened('brig', 9000);
  const guns = play(rich, [press({ do: 'open', topic: 'gun' })]).state;
  const all = play(rich, having('gun', 'bronze-cannon', 'all'));
  const one = play(rich, having('gun', 'bronze-cannon', 3));
  const cloth = play(rich, having('cloth', 'fine'));
  const ship = play(rich, [press({ do: 'look', kind: 'galleon' }), press({ do: 'buy' })]);
  const [[pay, fit], [cost, part], [change]] = [sent(one), sent(cloth), sent(ship)];
  const [payAll, ...fitAll] = sent(all);
  const mounts = def(rich.me.ship, 'guns').mounts.length;
  check('the button buys what is offered: all her guns, one gun, a part or a ship',
    payAll.c === 'buy' && payAll.n === mounts && fitAll.length === mounts && fitAll.every((c) => c.c === 'fit') && sent(one).length === 2 && pay.c === 'buy' && pay.n === 1 && fit.c === 'fit' && fit.mount === 3 && fit.ship === rich.me.ship.id && sent(cloth).length === 2 && cost.c === 'buy' && part.c === 'fit-part' && part.slot === 'cloth' && sent(ship).length === 1 && change.c === 'buy-ship' && change.kind === 'galleon' && [all, one, cloth, ship].every((st) => st.state.refit !== null),
    `all: ${JSON.stringify(payAll)}, then ${fitAll.length} of ${mounts} guns; one: ${JSON.stringify(fit)}; sails: ${JSON.stringify(part)}; ship: ${JSON.stringify(change)}`);

  // A gun is chosen straight from the ship with no label open, and one of another sort goes over to its label.
  const straight = play(rich, [press({ do: 'gun', mount: 3 })]).state;
  const letGo = play(straight, [press({ do: 'gun', mount: 3 })]).state;
  const warship = opened('destroyer');
  const [turret, tube] = ['turret', 'tube'].map((type) => def(warship.me.ship, 'guns').mounts.findIndex((m) => m.type === type));
  const across = play(warship, [press({ do: 'gun', mount: turret }), press({ do: 'gun', mount: tube })]).state;
  const missing = play(rich, [press({ do: 'gun', mount: 99 }), press({ do: 'gun', mount: 'all' })]).state;
  check('a gun pressed on the ship opens its list, whatever was open before', open(straight) === 'own/gun/3' && open(letGo) === 'own/gun/null' && open(across) === `own/tube/${tube}` && open(missing) === 'own/null/null', `a cannon: ${open(straight)}; again: ${open(letGo)}; a turret and then a tube: ${open(across)}; one she has not got: ${open(missing)}`);

  // Until something is picked the card is that of what is fitted, and picking sends nothing.
  const looked = play(rich, picking('gun', 'bronze-cannon', 3));
  const unpicked = play(guns, [press({ do: 'gun', mount: 3 }), press({ do: 'buy' })]);
  const twice = play(one.state, [press({ do: 'buy' })]);
  check('picking from the list only shows it, and pressing the button twice buys one', sent(looked).length === 0 && looked.state.refit?.picked === 'bronze-cannon' && sent(unpicked).length === 0 && sent(twice).length === 0, `picked ${looked.state.refit?.picked}: ${sent(looked).length} sent; nothing picked: ${sent(unpicked).length}; a second press: ${sent(twice).length}`);
  const tried = shipTried(looked.state).guns.mounts[3].gun;
  check('what is picked is seen on the ship, and she is not changed', tried === 'bronze-cannon' && looked.state.me.ship.guns.mounts[3].gun === 'cannon', `shown ${tried}, has ${looked.state.me.ship.guns.mounts[3].gun}`);

  // An RPG is bought in place of one cannon, and can be changed back. Changing all her guns changes it too.
  const swapped = play(rich, having('gun', 'rpg', 3));
  const armed = opened('brig', 9000);
  armed.me.ship.guns.mounts[3].gun = 'rpg';
  const others = play(armed, having('gun', 'bronze-cannon', 'all'));
  const undone = play(armed, having('gun', 'cannon', 3));
  const unchosen = play(guns, [press({ do: 'pick', id: 'rpg' }), press({ do: 'buy' })]);
  // The galleass has two sorts of battery, and all of one are changed without the other.
  const great = opened('galleass', 20000);
  const sides = play(great, having('battery', 'bronze-battery', 'all'));
  const bow = play(great, having('bow', 'bronze-bow-battery', 20));
  const mountsOf = (r: typeof sides) => sent(r).flatMap((c) => (c.c === 'fit' ? [c.mount] : []));
  check('every side battery of a galleass is changed at once and her bow battery is not, and that is changed by itself', mountsOf(sides).length === 20 && !mountsOf(sides).includes(20) && mountsOf(bow).join() === '20', `sides: ${mountsOf(sides).length} fitted; bow: mount ${mountsOf(bow)}`);
  const small = play(opened('sloop', 9000), having('gun', 'rpg', 0));
  const short = play(opened('brig', 499), having('gun', 'rpg', 3));
  const fits = (st: typeof swapped) => sent(st).map((c) => (c.c === 'fit' ? `${c.gun} on ${c.mount}` : c.c)).join();
  check('an RPG is bought for one mount in place of its cannon, and can be changed back', fits(swapped) === 'buy,rpg on 3' && fits(undone) === 'buy,cannon on 3', `bought: ${fits(swapped)}; changed back: ${fits(undone)}`);
  check('changing all her guns changes an RPG among them', sent(others).length === mounts + 1 && sent(others).slice(1).every((c) => c.c === 'fit' && c.gun === 'bronze-cannon'), fits(others));
  check('no RPG is sold with no gun chosen, for a mount too small, or without the gold', [unchosen, small, short].every((st) => sent(st).length === 0 && played(st).includes('error')), `${[unchosen, small, short].map((st) => sent(st).length).join(', ')} sent`);

  // One that is in the inventory is not bought, and is not shown as something new. Of a set, only those that are missing are bought.
  const none = opened('brig', 0);
  const stocked = frozen({ ...none, me: { ...none.me, inventory: { gun: { rpg: 1, 'bronze-cannon': 3 }, cloth: {}, rudder: {} } } });
  const free = play(stocked, having('gun', 'rpg', 3));
  const set = offered(play(stocked, picking('gun', 'bronze-cannon', 'all')).state);
  check('a gun in the inventory is fitted with no gold, and of a set only the missing ones are bought', fits(free) === 'rpg on 3' && free.state.refit?.buying === null && set?.price === (mounts - 3) * 200, `with no gold: ${fits(free)}; all ${mounts} in bronze with 3 owned: ${set?.price}`);

  const poor = play(opened('brig', 10), having('gun', 'bronze-cannon', 'all'));
  const nothing = play(rich, [press({ do: 'buy' })]);
  check('nothing is sent for what cannot be paid for, or with nothing offered', sent(poor).length === 0 && played(poor).includes('error') && sent(nothing).length === 0, `10 gold: ${sent(poor).length} sent, heard ${played(poor).join(', ')}; nothing offered: ${sent(nothing).length} sent`);

  // The server takes the gold and changes her. What was bought is then shown, and she is looked at as the player's own.
  const waiting = takeWorld(ship.state, withGold(ship.state, { brig: 9000 }), ship.state.me.id);
  const changed = withGold(waiting, { brig: 7500 });
  rebuild(changed.players[0].ship!, 'galleon');
  const bought = closeStale(takeWorld(waiting, changed, waiting.me.id));
  check('what was bought is shown once the gold for it has gone, and not before', waiting.refit?.prize === null && bought.refit?.prize?.card.name === 'Galleon' && bought.refit.buying === null && open(bought) === 'own/null/null' && bought.toasts.length === 0, `before: ${JSON.stringify(waiting.refit?.prize)}; after: ${bought.refit?.prize?.card.name}, on ${open(bought)}, ${bought.toasts.length} messages`);

  // The brig is now laid up. Her page is one of the player's own, where she can be bettered, and it stays open when she is.
  const brig = shipApart('brig', 77, bought.me.id);
  const both = frozen({ ...bought, me: { ...bought.me, laidUp: [brig] } });
  const page = play(both, [press({ do: 'look', kind: 'brig' })]).state;
  const cloth2 = play(page, having('cloth', 'fine'));
  const [, mend] = sent(cloth2);
  const had = play(page, [press({ do: 'buy' })]);
  const stays = closeStale(takeWorld(cloth2.state, withGold({ ...cloth2.state, world: { ...cloth2.state.world, players: [cloth2.state.me] } }, { galleon: 7350 }), cloth2.state.me.id));
  check('a ship that is laid up is bettered from her own page, which stays open, and is not offered for sale', mend?.c === 'fit-part' && mend.ship === 77 && sent(cloth2).length === 2 && sent(had).length === 0 && open(stays) === 'brig/cloth/null' && stays.refit?.prize !== null, `sent ${JSON.stringify(mend)}; then on ${open(stays)}; buying her again: ${sent(had).length} sent`);

  // A cutter's sixth gun is chosen and she becomes a sloop, which has four. A galleon's guns are open and she becomes a destroyer, which has turrets.
  const sixth = play(opened('cutter'), [press({ do: 'open', topic: 'gun' }), press({ do: 'gun', mount: 5 })]).state;
  const kept = open(closeStale(sixth));
  rebuild(sixth.me.ship, 'sloop');
  const fewer = open(closeStale(sixth));
  const old = play(opened('galleon'), [press({ do: 'open', topic: 'gun' })]).state;
  rebuild(old.me.ship, 'destroyer');
  check('a gun or a label she no longer has is not left open', kept === 'own/gun/5' && fewer === 'own/gun/null' && open(closeStale(old)) === 'own/null/null', `cutter: ${kept}, as a sloop: ${fewer}; galleon's guns, as a destroyer: ${open(closeStale(old))}`);

  // Nothing is fired from behind the screen, but she can still be sailed. Dragging turns the ship there and not the camera.
  const quiet = play(rich, [click(), key('Space'), key('Digit2')]);
  const sail = play(rich, [key('KeyW')]);
  const turned = play(rich, [{ on: 'turn', dx: 50, dy: 20 }, { on: 'wheel', deltaY: 300 }]).state;
  check('with the screen open nothing is fired, she can still be sailed, and a drag turns the ship on it', sent(quiet).length === 0 && quiet.state.firing === 'gun' && sent(sail)[0]?.c === 'sail' && turned.refit!.turn !== rich.refit!.turn && turned.cam.turn === rich.cam.turn && turned.zoom === rich.zoom, `a click, Space and 2: ${sent(quiet).length} sent; W: sent ${sent(sail)[0]?.c}; turned from ${rich.refit!.turn} to ${turned.refit!.turn.toFixed(2)}`);

  const sinking = client(soloGame(1, SEA, 'cutter'));
  const before = play(sinking, [key('KeyR'), press({ do: 'look', kind: null })]).state;
  const afloat = open(closeStale(before));
  sinking.me.ship.hull.sinking = 1;
  const refused = play(sinking, [key('KeyR')]);
  check('the refit screen shuts itself on a sinking ship, and will not open on one', afloat === 'own/null/null' && open(closeStale(before)) === 'shut' && open(refused.state) === 'shut' && played(refused)[0] === 'error', `afloat: ${afloat}; sinking: ${open(closeStale(before))}, R heard "${played(refused)[0]}"`);
}

// --- Commanding from above ------------------------------------------------------------------
{
  const g = soloGame(1, SEA);
  const first = g.player;
  const second = addShip(g, g.local, 'brig');
  place(second.pos, SEA.x + 300, SEA.y);
  const sailing = client(g);
  const left = play(sailing, [key('KeyF')]);
  const inRefit = play(sailing, [key('KeyR'), key('KeyF')]);
  first.hull.sinking = 1;
  const goingDown = play(sailing, [key('KeyF')]);
  first.hull.sinking = 0;
  check('F leaves the helm, even as she goes down, but not with the refit screen up', JSON.stringify(sent(left)) === '[{"c":"helm","ship":null}]' && !sent(inRefit).length && inRefit.state.refit !== null && JSON.stringify(sent(goingDown)) === JSON.stringify(sent(left)), `sent ${JSON.stringify(sent(left))}; in the refit screen ${JSON.stringify(sent(inRefit))}; going down ${JSON.stringify(sent(goingDown))}`);

  const open = play(sailing, [key('KeyR')]).state;
  g.local.ship = null;
  const shut = frame(open, 1016).state;
  check('the refit screen shuts when there is no ship at whose helm they are', open.refit !== null && shut.refit === null, `open: ${open.refit !== null}; at no helm: ${shut.refit !== null}`);

  // At no helm, the keys move the view and do nothing to a ship.
  const above = client(g);
  const quiet = play(above, ['KeyW', 'KeyS', 'Space', 'Digit1', 'Digit2', 'KeyR', 'Escape'].map(key));
  const clicked = play(above, [click()]);
  check('at no helm no key or click sails or fires', !sent(quiet).length && !sent(clicked).length && quiet.state.refit === null && readInput(play(above, [key('KeyD')]).state).turn === 0, `sent ${JSON.stringify([...sent(quiet), ...sent(clicked)])}`);

  /** Where the view has gone after a second with these keys held, as the screen has it: across and up. */
  const moved = (s: State, ...codes: string[]) => {
    const from = s.cam;
    for (let i = 0; i < 60; i++) s = frame(s, s.now + 1000 / 60, i ? [] : codes.map(key)).state;
    const [dx, dy] = [s.cam.x - from.x, s.cam.y - from.y];
    return { across: -dx * Math.sin(from.turn) + dy * Math.cos(from.turn), up: dx * Math.cos(from.turn) + dy * Math.sin(from.turn) };
  };
  const turned = frozen({ ...above, cam: { ...above.cam, turn: 1 } });
  const out = frozen({ ...above, zoom: 2, cam: { ...above.cam, zoom: 2 } });
  const [w, d, both, none, wTurned, wOut] = [moved(above, 'KeyW'), moved(above, 'ArrowRight'), moved(above, 'KeyW', 'KeyD'), moved(above), moved(turned, 'KeyW'), moved(out, 'KeyW')];
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  check('W moves the view up the screen and D across it, whichever way it is turned, no faster both at once, and faster zoomed out', w.up > 50 && near(w.across, 0) && near(d.across, w.up) && near(d.up, 0) && near(Math.hypot(both.up, both.across), w.up) && near(none.up, 0) && near(wTurned.up, w.up) && near(wTurned.across, 0) && near(wOut.up, w.up * 3.5), `W ${w.up.toFixed(0)} m in a second, D ${d.across.toFixed(0)}, both ${Math.hypot(both.up, both.across).toFixed(0)}, turned ${wTurned.up.toFixed(0)}, zoomed out ${wOut.up.toFixed(0)}`);

  g.local.ship = second;
  let s: State = above;
  for (let i = 0; i < 180; i++) s = frame(s, s.now + 1000 / 60).state;
  check('the view goes to the ship whose helm is taken', Math.hypot(s.cam.x - second.pos.x, s.cam.y - second.pos.y) < 1, `${Math.hypot(s.cam.x - second.pos.x, s.cam.y - second.pos.y).toFixed(2)} m from her after three seconds`);
}

// --- Selecting ------------------------------------------------------------------------------
{
  const g = soloGame(1, SEA);
  const first = g.player;
  const [second, third] = [addShip(g, g.local, 'brig'), addShip(g, g.local, 'cutter')];
  place(second.pos, SEA.x + 50, SEA.y);
  place(third.pos, SEA.x + 100, SEA.y);
  const foe = shipAt(g, SEA.x, SEA.y + 50);
  const sailing = frozen({ ...client(g), me: { ...g.local } });
  g.local.ship = null;
  const above = frozen({ ...client(g), zoom: 3, cam: { ...client(g).cam, x: SEA.x + 50, zoom: 3, tilt: 1.2 } });
  const over = (x: number, y: number): Press => { const p = toScreen(above.cam, VIEW, x, y); return { on: 'mouse', x: p.x, y: p.y }; };
  const release: Press = { on: 'release' };
  /** Press and let go on a place, or drag from one to another. */
  const on = (x: number, y: number, shift = false): Press[] => [over(x, y), click(shift), release];
  const drag = (x0: number, y0: number, x1: number, y1: number, shift = false): Press[] => [over(x0, y0), click(shift), over(x1, y1), release];
  const names = new Map([[first.id, 'first'], [second.id, 'second'], [third.id, 'third'], [foe.id, 'foe']]);
  const now = (s: State) => s.selected.map((id) => names.get(id)).join(' ') || 'none';

  const one = play(above, on(second.pos.x, second.pos.y));
  const other = play(one.state, on(third.pos.x, third.pos.y)).state;
  const added = play(one.state, on(third.pos.x, third.pos.y, true)).state;
  const same = play(added, on(third.pos.x, third.pos.y, true)).state;
  const missed = play(added, on(SEA.x + 50, SEA.y - 60, true)).state;
  const cleared = play(added, on(SEA.x + 50, SEA.y - 60)).state;
  const theirs = play(above, on(foe.pos.x, foe.pos.y)).state;
  check('a click selects the ship of theirs that is there, with shift as well as the others, and on open water or somebody else\'s ship none', [one.state, other, added, same, missed, cleared, theirs].map(now).join(', ') === 'second, third, second third, second third, second third, none, none' && !one.outputs.some((o) => 'send' in o), [one.state, other, added, same, missed, cleared, theirs].map(now).join(', '));

  const boxed = play(above, drag(SEA.x - 30, SEA.y - 30, SEA.x + 70, SEA.y + 70)).state;
  const backward = play(above, drag(SEA.x + 70, SEA.y + 70, SEA.x - 30, SEA.y - 30)).state;
  const more = play(one.state, drag(SEA.x + 80, SEA.y - 20, SEA.x + 120, SEA.y + 20, true)).state;
  const nothing = play(one.state, drag(SEA.x + 20, SEA.y - 80, SEA.x + 80, SEA.y - 50)).state;
  check('a drag selects every ship of theirs in the box, whichever way it is dragged, and no one else\'s', [boxed, backward, more, nothing].map(now).join(', ') === 'first second, first second, second third, none' && boxed.pressed === null, [boxed, backward, more, nothing].map(now).join(', '));

  const lost = play(above, [over(SEA.x - 30, SEA.y - 30), click(), { on: 'blur' }, over(SEA.x + 70, SEA.y + 70), release]).state;
  const fired = play(sailing, [over(second.pos.x, second.pos.y), click(), release]);
  check('a box is given up if the window is lost, and at a helm a click still fires and selects nothing', now(lost) === 'none' && lost.pressed === null && sent(fired).length === 1 && sent(fired)[0].c === 'fire' && now(fired.state) === 'none', `after losing the window: ${now(lost)}; at a helm: ${JSON.stringify(sent(fired))}`);

  const right = (x: number, y: number, shift = false): Press[] => [over(x, y), { on: 'rightclick', shift }];
  const goes = play(added, right(SEA.x + 50, SEA.y - 60));
  const then = play(added, right(SEA.x + 50, SEA.y - 60, true));
  const [go] = sent(goes) as Extract<Command, { c: 'order' }>[];
  const there = go?.order.do === 'move' && Math.hypot(go.order.x - SEA.x - 50, go.order.y - SEA.y + 60) < 1;
  const idle = [play(above, right(SEA.x + 50, SEA.y - 60)), play(frozen({ ...sailing, selected: [second.id] }), right(SEA.x + 50, SEA.y - 60))];
  const ashore = play(frozen({ ...added, cam: { ...above.cam, ...HOME.middle }, mouse: { x: 640, y: 400 } }), [{ on: 'rightclick', shift: false }]);
  check('a right click sends the ships that are selected there, and with shift after what they have to do already', there && go.units.join() === `${second.id},${third.id}` && go.queue === false && (sent(then)[0] as typeof go).queue === true && goes.state.selected.length === 2, JSON.stringify(go));
  const against = play(added, right(foe.pos.x, foe.pos.y));
  const meant = JSON.stringify((sent(against)[0] as typeof go).order);
  check('a right click on somebody else\'s ship is an order to attack her', meant === `{"do":"attack","target":${foe.id}}`, meant);
  check('a right click does nothing with none selected or at a helm, and is refused on land', idle.every((st) => !st.outputs.length) && !sent(ashore).length && played(ashore).join() === 'error', `sent ${idle.map((st) => sent(st).length).join(' and ')}; on land ${sent(ashore).length}, heard "${played(ashore)}"`);

  third.hull.sinking = 1;
  const sunk = [added, other].map((s) => now(frame(s, 1016).state)).join(', ');
  third.hull.sinking = 0;
  check('a ship that is going down is no longer selected', sunk === 'second, none', sunk);

  // The menu of one ship.
  const menuOf = (s: State) => names.get(s.unitMenu?.unit ?? 0) ?? 'none';
  const up = play(added, right(first.pos.x, first.pos.y));
  const took = play(up.state, [{ on: 'button', press: { do: 'helm', ship: first.id } }]);
  check('a right click on a ship of theirs brings up her menu and orders nothing, and its button takes her helm', menuOf(up.state) === 'first' && !sent(up).length && now(up.state) === 'second third' && unitMenuFor(up.state).includes('Take the helm') && JSON.stringify(sent(took)) === `[{"c":"helm","ship":${first.id}}]` && menuOf(took.state) === 'none', `the menu of the ${menuOf(up.state)}; pressed: ${JSON.stringify(sent(took))}`);
  const shutBy = { Escape: play(up.state, [key('Escape')]), click: play(up.state, on(third.pos.x, third.pos.y)), order: play(up.state, right(SEA.x + 50, SEA.y - 60)) };
  first.hull.sinking = 1;
  const down = frame(up.state, 1016).state;
  first.hull.sinking = 0;
  const atHelm = frame(frozen({ ...up.state }), 1016, [], [], { ...up.state.world, players: [{ ...g.local, ship: first }] }).state;
  check('the menu is shut by Escape, by a click or an order elsewhere, which still counts, by the ship going down and by taking a helm', [...Object.values(shutBy).map((st) => st.state), down, atHelm].every((s) => menuOf(s) === 'none') && now(shutBy.click.state) === 'third' && sent(shutBy.order)[0]?.c === 'order', `${Object.entries(shutBy).map(([by, st]) => `${by}: ${menuOf(st.state)}`).join(', ')}; sinking: ${menuOf(down)}; at a helm: ${menuOf(atHelm)}`);
  check('F takes no helm', !play(added, [key('KeyF')]).outputs.length, '');
}

// --- An admin puts their ship somewhere ---------------------------------------------------
{
  const g = soloGame();
  const plain = client(g);
  const there = { x: plain.me.ship.pos.x + 40, y: plain.me.ship.pos.y + 60 };
  const refused = sent(play(at(plain, there.x, there.y), [key('KeyT'), click()]));
  g.local.admin = true;
  const admin = client(g);
  const went = sent(play(at(admin, there.x, there.y), [key('KeyT'), click()]))[0] as Extract<Command, { c: 'teleport' }> | undefined;
  const without = sent(play(at(admin, there.x, there.y), [click()]));
  const letGo = sent(play(at(admin, there.x, there.y), [key('KeyT'), { on: 'keyup', code: 'KeyT' }, click()]));
  check('an admin holding T and clicking asks for their ship to be put at the cursor, and nobody else does', !refused.some((c) => c.c === 'teleport') && went?.c === 'teleport' && Math.hypot(went.x - there.x, went.y - there.y) < 5 && !without.some((c) => c.c === 'teleport') && !letGo.some((c) => c.c === 'teleport'), `not an admin: sent ${JSON.stringify(refused)}; an admin: sent ${JSON.stringify(went)}; without T: ${JSON.stringify(without)}`);
}

{
  const read = (address: string) => readFlags(new URLSearchParams(address));
  const [none, asked, wrong] = [read(''), read('ships=realistic'), read('ships=shiny')];
  check('ships are low-poly unless the address asks for realistic, and an answer that is not one of the options is told of', none.flags.ships === 'low-poly' && !none.wrong.length && asked.flags.ships === 'realistic' && !asked.wrong.length && wrong.flags.ships === 'low-poly' && wrong.wrong.length === 1 && atHome().flags.ships === 'low-poly', `asked for nothing: ${none.flags.ships}; realistic: ${asked.flags.ships}; shiny: ${wrong.flags.ships}, "${wrong.wrong[0]}"`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall input checks passed');
process.exit(failures ? 1 : 0);
