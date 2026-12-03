import { Effects } from './render/effects.ts';
import { drawHud, notify, notifyText } from './render/hud.ts';
import { drawScene } from './render/scene.ts';
import type { Camera } from './render/scene.ts';
import { Wake } from './render/wake.ts';
import type { PlayerInput } from './sim/game.ts';
import { goOverboard } from './sim/character.ts';
import { action as keyAction, addShip, createGame, dropItems, interact, orderFire, stepGame, holdInteract } from './sim/game.ts';
import { BRIG, ENEMY_CLASSES, GALLEON, SLOOP } from './sim/classes.ts';
import type { BuildView, DetailView, Tool } from './build.ts';
import { inspect, pickAt } from './sim/inspect.ts';
import type { Ref } from './sim/inspect.ts';
import { hudClick, TOOL_ORDER } from './render/hud.ts';
import { addItem, storageStacks, transfer } from './sim/items.ts';
import { checkPlacement, demolishBlock, hasJob, markDemolish, markUpgrade, placeGhost, STRUCTURES, structureAt, upgradeBlock } from './sim/structures.ts';
import { nearContainer } from './sim/structures.ts';
import type { Structure, StructureKind } from './sim/structures.ts';
import { ITEMS } from './sim/items.ts';
import type { ItemId } from './sim/items.ts';
import { clamp } from './sim/math.ts';
import { BOAR, CRAB, GULL, spawnMonster } from './sim/monsters.ts';
import { applyCommand } from './sim/commands.ts';
import type { Command } from './sim/commands.ts';
import { Connection } from './net/client.ts';
import { setMover } from './render/hud.ts';
import { Sound, soundCheck } from './audio/sound.ts';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

let width = 0;
let height = 0;
let dpr = 1;
function resize(): void {
  dpr = window.devicePixelRatio || 1;
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
}
window.addEventListener('resize', resize);
resize();

// --- State ------------------------------------------------------------------
// &at=x,y (debug) starts at the helm at that point instead of on the home beach.
const params = new URLSearchParams(location.search);
function newGame() {
  // &ship=sloop|galleon (debug) sails a different class.
  const cls = { sloop: SLOOP, galleon: GALLEON }[params.get('ship') ?? ''] ?? BRIG;
  if (!params.has('at')) return createGame(1, 'home', cls);
  const [x, y] = (params.get('at') || '').split(',').map(Number);
  return createGame(1, { x: x || 0, y: y || 0 }, cls);
}
// &loot=1 (debug) scatters some of everything in the sea around the player's ship.
function debugLoot(): void {
  if (!params.has('loot')) return;
  const s = game.player;
  for (const id of Object.keys(ITEMS) as ItemId[]) dropItems(game, s.x, s.y + 30, id, ITEMS[id].bulk ? 8 : 2, 25);
}
// &monsters=1 (debug) puts a crab, a boar and a seagull just up the beach from the player.
function debugMonsters(): void {
  if (!params.has('monsters')) return;
  const c = game.character;
  [CRAB, BOAR, GULL].forEach((kind, i) => {
    game.monsterSpawns.push({ kind, x: c.x + [-3, 4, 0][i], y: c.y - 5 - i * 2, respawn: 0 });
    spawnMonster(game, game.monsterSpawns.length - 1);
  });
}
// &arm=mace (debug) puts a weapon in the player's hand.
function debugArm(): void {
  const id = params.get('arm') as ItemId | null;
  if (id && ITEMS[id]?.weapon) addItem(game.character.pack, id, 1);
}
let game = newGame();
debugLoot();
debugArm();
debugMonsters();

// --- Online --------------------------------------------------------------------
// ?online plays on a game server instead of alone (?online=ws://host:port to name one).
// The secret that is your account lives in this browser; &as=name keeps a separate one, for trying two players in one browser.
function connect(): Connection | null {
  if (!params.has('online')) return null;
  const url = params.get('online') || `ws://${location.hostname || 'localhost'}:8080`;
  const key = `token:${params.get('as') ?? ''}`;
  let token = localStorage.getItem(key);
  if (!token) localStorage.setItem(key, (token = crypto.randomUUID() + crypto.randomUUID()));
  return new Connection(url, token, params.get('name') || params.get('as') || 'Sailor');
}
const net = connect();
/** Do something in the world: offline, here and now; online, by asking the server. */
function command(cmd: Command): void {
  if (net) net.command(cmd);
  else applyCommand(game, game.local, cmd);
}
if (net) setMover((_g, s, dir, item, qty) => net.command({ c: 'transfer', structure: s.id, item, qty, dir }));
const wakes = new Map<number, Wake>();
const sound = new Sound();
/** Where you hear from: your ship while aboard her, yourself otherwise. */
const ears = () => (game.character.aboard ? game.player : game.character);
// ?soundcheck (debug) renders every sound silently and prints how loud each is.
if (params.has('soundcheck')) {
  void soundCheck().then((report) => {
    const pre = document.createElement('pre');
    pre.id = 'soundcheck';
    pre.textContent = report;
    document.body.append(pre);
    // &report=url also posts it there, for a machine to read.
    if (params.get('report')) void fetch(params.get('report')!, { method: 'POST', mode: 'no-cors', body: report });
  });
}
const effects = new Effects();
// Sailing, walking the deck and walking ashore want different scales, so each remembers its own zoom.
const zoom = { ship: 2.6, deck: 9, foot: 14 };
function mode(): 'ship' | 'deck' | 'foot' {
  const c = game.character;
  return c.atHelm ? 'ship' : c.aboard ? 'deck' : 'foot';
}
const cam: Camera = { x: game.player.x, y: game.player.y, zoom: zoom.ship };

const help = document.getElementById('help')!;
const HELP = {
  ship:
    '<b>W / S</b> raise / lower sails · <b>A / D</b> rudder · <b>Q / E</b> fire port / starboard · ' +
    '<b>Space</b> fire both · <b>F</b> leave the helm · <b>Hold F</b> dock / cast off / jump overboard · <b>Scroll</b> zoom · <b>R</b> reset',
  deck: '<b>W A S D</b> walk the deck · <b>F</b> take the helm (at the wheel) · <b>Hold F</b> jump overboard · <b>Scroll</b> zoom · <b>R</b> reset',
  foot: '<b>W A S D</b> walk / swim · <b>Left click</b> attack toward the cursor · <b>F</b> climb aboard (when beside your ship) · <b>Scroll</b> zoom · <b>R</b> reset',
};
const BUILD_HELP =
  '<b>1–5</b> pick · <b>Left click</b> place / mark · <b>Drag</b> move the view · <b>Right click</b> cancel a plan · <b>Q</b> empty hand · <b>B / Esc</b> leave build mode · <b>W A S D</b> still move';
function refreshHelp(): void {
  help.innerHTML = (build.on ? BUILD_HELP : HELP[mode()] + ' · <b>Hold B</b> build · <b>M</b> sound').replaceAll(' · ', ' &nbsp;·&nbsp; ');
}

// &plan=chest@340,460;harbor-small@560,350 (debug) leaves ghosts before the warp, so the crew can build them during it.
// &build=<tool> starts in build mode holding that tool, and &cursor=x,y puts the cursor at a world point.
let debugCursor: { x: number; y: number } | null = null;
function debugBuild(): void {
  for (const part of (params.get('plan') || '').split(';').filter(Boolean)) {
    const [kind, at] = part.split('@');
    const [x, y] = at.split(',').map(Number);
    if (kind === 'upgrade' || kind === 'demolish') {
      const s = structureAt(game, x, y);
      if (s && kind === 'upgrade') markUpgrade(s);
      if (s && kind === 'demolish') markDemolish(game, s);
    } else placeGhost(game, kind as StructureKind, x, y);
  }
}

// --- Build mode ---------------------------------------------------------------
// Hold B to enter. Inside it the mouse plans construction instead of fighting:
// pick a structure and click to leave a ghost, or mark what is there to be
// upgraded or removed. The ship's crew does the building (see sim/structures.ts).
const build = {
  on: false,
  tool: null as Tool | null,
  /** The left button is down: a click if it comes up without moving, a camera drag if it moves. */
  pressed: false,
  dragged: false,
  pressX: 0,
  pressY: 0,
  /** How far the camera has been dragged away from the character, in metres. */
  panX: 0,
  panY: 0,
};
const DRAG_PIXELS = 5;
let bDownAt: number | null = null;
/** The structure whose detail view is open. */
let selected: Ref | null = null;
/** The chest or storehouse whose contents are on screen. */
let openContainer: Structure | null = null;
refreshHelp();

function mouseWorld(): { x: number; y: number } {
  if (debugCursor) return debugCursor;
  const rect = canvas.getBoundingClientRect();
  return { x: cam.x + (mouse.x - rect.width / 2) / cam.zoom, y: cam.y + (mouse.y - rect.height / 2) / cam.zoom };
}

function isStructure(tool: Tool | null): tool is StructureKind {
  return tool !== null && tool !== 'upgrade' && tool !== 'demolish';
}

/** What build mode shows this frame: the ghost under the cursor, or what a tool would do. */
function buildView(): BuildView | null {
  if (!build.on) return null;
  const { x, y } = mouseWorld();
  const tool = build.tool;
  const view: BuildView = { tool, x, y, placement: null, target: null, note: '', ok: true };
  if (isStructure(tool)) {
    view.placement = checkPlacement(game, tool, x, y);
    view.ok = view.placement.ok;
    view.note = view.placement.reason;
    return view;
  }
  view.target = structureAt(game, x, y);
  if (tool === null) {
    view.note = view.target && hasJob(view.target) ? 'Right click to cancel this plan' : '';
    return view;
  }
  if (!view.target) return view;
  const block = tool === 'upgrade' ? upgradeBlock(view.target) : demolishBlock(game, view.target);
  view.ok = !block;
  if (block) view.note = block;
  else if (tool === 'upgrade') {
    const to = STRUCTURES[STRUCTURES[view.target.kind].upgradeTo!];
    view.note = `Upgrade to ${to.name}`;
  } else view.note = view.target.built ? `Remove ${STRUCTURES[view.target.kind].name}` : 'Cancel this plan';
  return view;
}

/** Left click in build mode. */
function useTool(): void {
  const { x, y } = mouseWorld();
  const tool = build.tool;
  // A click on something that is already there, with nothing to do to it, shows its details.
  const there = pick(x, y);
  if (there && (tool === null || isStructure(tool))) {
    selected = there;
    sound.play('click');
  } else if (isStructure(tool)) {
    // The same test the rules will make, so the sound says whether it will take.
    sound.play(checkPlacement(game, tool, x, y).ok ? 'place' : 'error');
    command({ c: 'place', kind: tool, x, y });
  } else if (tool) {
    const s = structureAt(game, x, y);
    if (s) {
      sound.play((tool === 'upgrade' ? upgradeBlock(s) : demolishBlock(game, s)) ? 'error' : 'place');
      command({ c: tool, id: s.id });
    }
  }
}

/** Whatever is under a world point. Small things get a few pixels of grace so they stay clickable zoomed out. */
function pick(x: number, y: number): Ref | null {
  return pickAt(game, x, y, 4 / cam.zoom);
}

/** The detail view to draw. Something that no longer exists deselects itself. */
function detailView(): DetailView | null {
  if (!selected) return null;
  const ref = selected;
  const found = inspect(game, ref);
  if (!found) {
    selected = null;
    return null;
  }
  return {
    ...found,
    act: (id) => {
      // Opening a container is only a panel on this screen; everything else changes the world.
      if (id === 'open') openContainer = nearContainer(game);
      else command({ c: 'act', ref, id });
      refreshHelp();
    },
    close: () => {
      selected = null;
    },
  };
}

function setBuild(on: boolean): void {
  build.on = on;
  build.tool = null;
  build.pressed = false;
  build.dragged = false;
  build.panX = 0;
  build.panY = 0;
  mouseDown = false;
  sound.play(on ? 'open' : 'click');
  refreshHelp();
}

// --- Input ------------------------------------------------------------------
// Tap F for the context action. Hold it at the helm to dock or cast off when a
// harbour allows, and otherwise to jump overboard from anywhere aboard.
const HOLD_MS = 450;
let fDownAt: number | null = null;
const held = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const first = !held.has(e.code);
  held.add(e.code);
  sound.unlock();
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (!first) return;
  if (e.code === 'Escape' && openContainer) openContainer = null;
  else if (e.code === 'Escape' && selected) {
    selected = null;
    return;
  }
  if (e.code === 'KeyM') {
    notifyText(sound.toggleMute() ? 'Sound off' : 'Sound on');
    return;
  }
  if (e.code === 'KeyB') {
    openContainer = null;
    if (build.on) setBuild(false);
    else bDownAt = performance.now();
    return;
  }
  if (build.on) {
    // Build mode takes the keys that would otherwise fire guns or reset the game.
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit && TOOL_ORDER[Number(digit[1]) - 1]) {
      build.tool = TOOL_ORDER[Number(digit[1]) - 1];
      sound.play('click');
    }
    if (e.code === 'KeyQ') build.tool = null;
    if (e.code === 'Escape') setBuild(false);
    if (digit || ['KeyQ', 'KeyE', 'KeyR', 'Space', 'Escape'].includes(e.code)) return;
  }
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      if (game.character.atHelm && !game.player.mooring && game.player.sailNotch < 3) sound.play('sail');
      command({ c: 'sail', d: 1 });
      break;
    case 'KeyS':
    case 'ArrowDown':
      if (game.character.atHelm && game.player.sailNotch > 0) sound.play('sail');
      command({ c: 'sail', d: -1 });
      break;
    case 'KeyQ':
      command({ c: 'fire', side: 0 });
      break;
    case 'KeyE':
      command({ c: 'fire', side: 1 });
      break;
    case 'Space':
      command({ c: 'fire', side: 0 });
      command({ c: 'fire', side: 1 });
      break;
    case 'KeyF':
      // Aboard, F waits to see if it is a tap or a hold. In the water there is
      // nothing to hold for, so it acts at once.
      if (game.character.aboard) fDownAt = performance.now();
      else if (openContainer) openContainer = null;
      else if (nearContainer(game) && !keyAction(game)) {
        openContainer = nearContainer(game);
        sound.play('open');
      }
      else {
        command({ c: 'interact' });
        refreshHelp();
      }
      break;
    case 'KeyR':
      // The shared world is not yours to reset.
      if (net) break;
      game = newGame();
      debugLoot();
      debugMonsters();
      wakes.clear();
      effects.clear();
      refreshHelp();
      break;
  }
});
window.addEventListener('keyup', (e) => {
  held.delete(e.code);
  if (e.code === 'KeyB') bDownAt = null;
  // Released before the hold completed: it was a tap, so do the usual context action.
  if (e.code === 'KeyF' && fDownAt !== null) {
    fDownAt = null;
    command({ c: 'interact' });
    refreshHelp();
  }
});
// Hold the left mouse button to keep attacking.
let mouseDown = false;
const mouse = { x: 0, y: 0 }; // CSS pixels from the canvas corner
function trackMouse(e: MouseEvent): void {
  const rect = canvas.getBoundingClientRect();
  mouse.x = e.clientX - rect.left;
  mouse.y = e.clientY - rect.top;
}
/** The direction from the character to the cursor, in world terms. */
function aimAngle(): number {
  const rect = canvas.getBoundingClientRect();
  const wx = cam.x + (mouse.x - rect.width / 2) / cam.zoom;
  const wy = cam.y + (mouse.y - rect.height / 2) / cam.zoom;
  return Math.atan2(wy - game.character.y, wx - game.character.x);
}
window.addEventListener('mousemove', (e) => {
  const fromX = mouse.x;
  const fromY = mouse.y;
  trackMouse(e);
  if (!build.on || !build.pressed) return;
  // Once the pointer has moved far enough it is a drag: the view slides with it.
  if (!build.dragged && Math.hypot(mouse.x - build.pressX, mouse.y - build.pressY) < DRAG_PIXELS) return;
  const dx = (build.dragged ? mouse.x - fromX : mouse.x - build.pressX) / cam.zoom;
  const dy = (build.dragged ? mouse.y - fromY : mouse.y - build.pressY) / cam.zoom;
  build.dragged = true;
  build.panX -= dx;
  build.panY -= dy;
  cam.x -= dx;
  cam.y -= dy;
});
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (!build.on) return;
  trackMouse(e);
  const { x, y } = mouseWorld();
  const s = structureAt(game, x, y);
  // Right click calls off a plan; on nothing, it empties the hand.
  if (s && hasJob(s)) command({ c: 'cancel', id: s.id });
  else build.tool = null;
});
canvas.addEventListener('mousedown', (e) => {
  trackMouse(e);
  sound.unlock();
  // Panels get the click first, in or out of build mode.
  if (e.button === 0 && (selected || openContainer) && hudClick(mouse.x, mouse.y, e.shiftKey)) {
    sound.play('click');
    return;
  }
  if (e.button === 0 && build.on) {
    build.pressed = true;
    build.dragged = false;
    build.pressX = mouse.x;
    build.pressY = mouse.y;
  } else if (e.button === 0 && openContainer) {
    // With a container open the mouse works the panel, not the fists.
  } else if (e.button === 0) {
    // A click on something selects it. On empty ground it is a punch (and puts the details away),
    // and on a monster it is both: you swing at it and see how it is doing.
    const { x, y } = mouseWorld();
    selected = pick(x, y);
    if (selected) sound.play('click');
    if (!selected || selected.kind === 'monster') mouseDown = true;
  }
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    mouseDown = false;
    // Released without dragging: that was a click, so use what is in hand.
    if (build.on && build.pressed && !build.dragged) useTool();
    build.pressed = false;
    build.dragged = false;
  }
});

window.addEventListener('blur', () => {
  mouseDown = false;
  held.clear();
  fDownAt = null;
});

/** 0..1 progress of the hold-F gesture. When it completes the ship docks or casts off, or the player jumps. */
function updateHold(now: number): number {
  if (fDownAt === null) return 0;
  const p = (now - fDownAt) / HOLD_MS;
  if (p < 1) return p;
  fDownAt = null;
  if (game.character.aboard) {
    command({ c: 'hold' });
    refreshHelp();
  }
  return 0;
}
window.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const m = mode();
    zoom[m] = clamp(zoom[m] * Math.exp(-e.deltaY * 0.0015), 1.2, 24);
  },
  { passive: false },
);

function axis(neg: string[], pos: string[]): number {
  return (pos.some((k) => held.has(k)) ? 1 : 0) - (neg.some((k) => held.has(k)) ? 1 : 0);
}

/** The same keys steer the ship at the helm and move the character off it. */
function readInput(): PlayerInput {
  const x = axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  const y = axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
  return game.character.atHelm ? { turn: x } : { turn: 0, moveX: x, moveY: y, attack: mouseDown, aim: mouseDown ? aimAngle() : undefined };
}

// --- Loop -------------------------------------------------------------------
// The sim runs on a fixed timestep so it stays deterministic regardless of
// frame rate (and can later move to a server unchanged).
const STEP = 1 / 60;
let acc = 0;
let last = performance.now();

function step(input: PlayerInput): void {
  stepGame(game, input, STEP);

  // Everything below is presentation reacting to the sim.
  for (const e of game.events) {
    effects.spawn(e);
    notify(e, game.local.id);
    sound.event(e, ears());
  }
  game.events.length = 0;
  effects.update(STEP);
  for (const s of game.ships) {
    let wake = wakes.get(s.id);
    if (!wake) wakes.set(s.id, (wake = new Wake()));
    wake.update(s, STEP);
  }
  for (const id of wakes.keys()) {
    if (!game.ships.some((s) => s.id === id)) wakes.delete(id);
  }
}

// Until there is a way to come by one in play: ?fleet=sloop,galleon starts you with those ships as well as your own.
for (const name of (params.get('fleet') || '').split(',')) {
  const cls = ENEMY_CLASSES.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  if (cls && !net) addShip(game, game.local, cls);
}

// Debug: ?warp=20 fast-forwards the sim 20 s before the first frame.
// &turn=1 holds the rudder over meanwhile; &fire=1 fires every loaded broadside;
// &zoom=1 sets the starting zoom.
const warpTurn = clamp(Number(params.get('turn')) || 0, -1, 1);
for (let i = 0; i < (Number(params.get('warp')) || 0) / STEP; i++) {
  if (params.has('fire')) {
    orderFire(game.player, 0);
    orderFire(game.player, 1);
  }
  step({ turn: warpTurn, attack: params.has('attack') });
}
// &dock=1 (debug) holds F once the warp is done, then lets the ship settle for &settle seconds.
if (params.has('dock')) {
  holdInteract(game);
  for (let i = 0; i < (Number(params.get('settle')) || 0) / STEP; i++) step({ turn: 0 });
}
// &deck=x,y leaves the helm after the warp and walks the deck that direction for &walk seconds.
// &ashore=x,y goes over the side instead and swims / walks that direction.
if (params.has('deck') || params.has('ashore')) {
  const [mx, my] = (params.get('deck') || params.get('ashore') || '').split(',').map(Number);
  if (game.character.atHelm) interact(game);
  if (params.has('ashore') && game.character.aboard) goOverboard(game.character, game.player);
  for (let i = 0; i < (Number(params.get('walk')) || 4) / STEP; i++) step({ turn: 0, moveX: mx || 0, moveY: my || 0 });
  refreshHelp();
}
cam.x = game.character.x;
cam.y = game.character.y;
cam.zoom = zoom[mode()];
if (params.has('zoom')) {
  cam.zoom = clamp(Number(params.get('zoom')) || cam.zoom, 0.5, 24);
  zoom.ship = zoom.deck = zoom.foot = cam.zoom;
}

debugBuild();
// &work=N lets the planned work happen for N seconds; &open=1 then opens the container the player stands at
// (after &stock=1 has moved the whole hold into it).
for (let i = 0; i < (Number(params.get('work')) || 0) / STEP; i++) step({ turn: 0 });
if (params.has('open')) {
  openContainer = nearContainer(game);
  if (openContainer && params.has('stock')) {
    for (const st of storageStacks(game.player.hold)) transfer(game.player.hold, openContainer.storage!, st.id, st.qty - 3);
  }
}
// &select=x,y opens the detail view on whatever is at that world point.
if (params.has('select')) {
  const [x, y] = (params.get('select') || '').split(',').map(Number);
  selected = pick(x, y);
}
if (params.has('build')) {
  for (const part of (params.get('then') || '').split(';').filter(Boolean)) {
    const [kind, at] = part.split('@');
    const [x, y] = at.split(',').map(Number);
    const t = structureAt(game, x, y);
    if (t && kind === 'upgrade') markUpgrade(t);
    if (t && kind === 'demolish') markDemolish(game, t);
  }
  setBuild(true);
  build.tool = (params.get('build') || null) as Tool | null;
  if (params.has('cursor')) {
    const [x, y] = (params.get('cursor') || '').split(',').map(Number);
    debugCursor = { x, y };
  }
}

/** One frame of an online game: send the controls, take the server's picture of the world. False until there is one. */
let shownMode = '';
function online(now: number, dt: number): boolean {
  const view = net!.view(now);
  if (net!.status !== 'playing' || !view) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1d5a7a';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 18px -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(net!.status === 'closed' ? net!.reason : 'Joining the world…', width / 2, height / 2);
    if (net!.status === 'closed') {
      ctx.font = '14px -apple-system, "Segoe UI", sans-serif';
      ctx.fillText('Reload the page to try again', width / 2, height / 2 + 30);
    }
    return false;
  }
  const first = shownMode === '';
  game = view;
  net!.input(readInput(), now);
  for (const e of net!.events) {
    effects.spawn(e);
    notify(e, game.local.id);
    sound.event(e, ears());
  }
  net!.events.length = 0;
  effects.update(dt);
  for (const s of game.ships) {
    let wake = wakes.get(s.id);
    if (!wake) wakes.set(s.id, (wake = new Wake()));
    wake.update(s, dt);
  }
  for (const id of wakes.keys()) if (!game.ships.some((s) => s.id === id)) wakes.delete(id);
  // The server decides when you have boarded or taken the helm, so the key hints follow what it says.
  if (mode() !== shownMode) {
    shownMode = mode();
    refreshHelp();
  }
  if (first) {
    cam.x = game.character.x;
    cam.y = game.character.y;
    cam.zoom = zoom[mode()];
  }
  return true;
}

function frame(now: number): void {
  const frameDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += frameDt;
  const hold = updateHold(now);
  let entering = 0;
  if (bDownAt !== null) {
    entering = (now - bDownAt) / HOLD_MS;
    if (entering >= 1) {
      bDownAt = null;
      entering = 0;
      setBuild(true);
    }
  }

  if (net) {
    acc = 0;
    if (!online(now, frameDt)) {
      requestAnimationFrame(frame);
      return;
    }
  } else {
    while (acc >= STEP) {
      step(readInput());
      acc -= STEP;
    }
  }

  // Camera leads the ship slightly so you can see where you're going.
  // Off the helm it follows the character instead, and eases to a closer zoom.
  const c = game.character;
  const focus = c.atHelm ? game.player : c;
  const lead = c.atHelm ? 0.6 : 0.25;
  const k = 1 - Math.exp(-3 * frameDt);
  cam.x += (focus.x + focus.vx * lead + build.panX - cam.x) * k;
  cam.y += (focus.y + focus.vy * lead + build.panY - cam.y) * k;
  const targetZoom = zoom[mode()];
  cam.zoom *= Math.pow(targetZoom / cam.zoom, 1 - Math.exp(-4 * frameDt));

  // Walk away from an open container, or lose it, and it closes.
  sound.ambient(game);
  const at = nearContainer(game);
  openContainer = openContainer && at?.id === openContainer.id ? at : null;
  const view = buildView();
  const detail = detailView();
  drawScene(ctx, width, height, dpr, cam, game, wakes, effects, view, detail && { x: detail.info.x, y: detail.info.y, r: Math.max(detail.info.r, 10 / cam.zoom) });
  drawHud(ctx, width, height, dpr, game, cam, hold, view, entering, openContainer, detail);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
