import { setFlags, showRefit } from '../src/actions.ts';
import { Sound } from '../src/audio/sound.ts';
import { listen } from '../src/events.ts';
import type { Press } from '../src/events.ts';
import { readFlags } from '../src/flags.ts';
import { showMessages } from '../src/render/messages.ts';
import { Yard } from '../src/render3d/yard.ts';
import { applyCommand } from '../src/sim/commands.ts';
import { breakAt, isBroken, spotsOf } from '../src/sim/components/breakage.ts';
import { addPlayer, createWorld } from '../src/sim/game.ts';
import type { Game } from '../src/sim/game.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import { def } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import { SHIPS } from '../src/sim/kinds/ships.ts';
import { defaults } from '../src/state.ts';
import type { State } from '../src/state.ts';
import { update } from '../src/update.ts';

// The refit screen on a page of its own, for working on it without playing the game. It is the
// game's own code and stylesheet from the mouse to the picture, as main.ts runs them, with a world
// made up here in place of a server. What is bought is bought by the game's own rules.

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const [kind, gold, messages] = [find<HTMLSelectElement>('kind'), find<HTMLInputElement>('gold'), find('messages')];
const yard = new Yard(find('refit'));
const sound = new Sound();
const queue: Press[] = [];
// There is no world to click on here, so the game's canvas and the menu of a unit are ones that are not on the page.
listen(document.createElement('canvas'), find('refit'), document.createElement('div'), queue, sound);

let game: Game;
let state: State;
const viewport = () => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio });
/** The world as a server would send it: with ships and players of its own, so that a change in her gold can be seen. */
const sent = () => {
  const entities = game.entities.map((e) => ({ ...e }));
  return { ...game, entities, players: game.players.map((p) => ({ ...p, ship: entities.find((e) => e.id === p.ship?.id) as Ship })) };
};
const me = () => game.players[0];

function start(kind: KindId): void {
  game = createWorld(1);
  addPlayer(game, 'You', kind).ship.gold = Number(gold.value);
  state = setFlags(defaults(sent(), me().id, viewport(), performance.now(), false), readFlags(new URLSearchParams(location.search)).flags);
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  // It is always open here.
  if (!state.refit) state = showRefit(state, true);
  const { state: next, outputs } = update(state, { now, world: sent(), you: me().id, events: [], keyPresses: queue.splice(0), viewport: viewport() });
  state = next;
  for (const output of outputs) {
    if ('send' in output) applyCommand(game, me(), output.send);
    else if ('play' in output) sound.play(output.play);
    else sound.toggleMute();
  }
  if (document.activeElement !== gold) gold.value = String(me().ship!.gold);
  kind.value = me().ship!.kind;
  yard.show(state);
  showMessages(messages, state);
}

for (const [id, ship] of Object.entries(SHIPS)) kind.add(new Option(ship.name, id));
kind.onchange = () => { start(kind.value as KindId); kind.blur(); };
gold.oninput = () => { me().ship!.gold = Number(gold.value); };
find('hit').onclick = () => {
  // A heavy shot at one of her spots, by the game's own rules of what breaks.
  const ship = me().ship!;
  const spots = spotsOf(ship.kind).filter((one) => !isBroken(ship, one.sort, one.n));
  const at = spots[Math.floor(Math.random() * spots.length)];
  if (!at) return;
  const [fx, fy] = [Math.cos(ship.heading), Math.sin(ship.heading)];
  const side = at.y || (Math.random() < 0.5 ? -1 : 1) * def(ship, 'hull').beam * 0.4;
  for (const [y, z, damage] of [[at.y, at.top * 0.8, 60], [side, 1.4, 0]]) breakAt(game, ship, ship.pos.x + at.x * fx - y * fy, ship.pos.y + at.x * fy + y * fx, z, damage, 0.8);
  ship.health.hp = Math.max(1, ship.health.hp - 9);
};
start('brig');
requestAnimationFrame(frame);
