import type { ButtonPress } from '../buttons.ts';
import type { Choice, Figure } from '../choices.ts';
import type { Picture } from '../render3d/portraits.ts';
import { purse } from '../sim/components/gold.ts';
import type { MountType } from '../sim/components/guns.ts';
import { def, kindDef } from '../sim/kinds.ts';
import { GUNS } from '../sim/kinds/guns.ts';
import type { State } from '../state.ts';
import { brokenOn, choiceShown, choicesShown, fleetOf, isForSale, offered, ownShip, shipShown, topicOpen, topicsOf, topicsShown } from '../upgrades.ts';
import type { Bar, Card, Slot, Topic } from '../upgrades.ts';

// The refit screen, where the gold a ship carries is spent: a menu of every ship, and a whole page for each,
// whether she is theirs or one they might buy. This writes everything on it but the ship: the menu,
// the labels, the tray at the foot, and the list of what could go in a slot with the card of one of them. render3d/yard.ts draws the ship and puts the labels
// where they belong on her. How it looks is in src/refit.css.

type PictureOf = (of: Picture) => string;

const gold = (n: number) => `<i class="coin"></i>${n.toLocaleString('en-GB')}`;
/** What makes something on the page a button: events.ts reads it when it is clicked. */
const does = (press: ButtonPress) => `data-press='${JSON.stringify(press)}'`;
/** How long what was bought is shown for, in milliseconds. */
const PRIZE_MS = 3000;

/** A strength as a bar: what both ships have, and then what is gained in green or lost in red. */
function bar({ what, was, is }: Bar): string {
  const width = (share: number) => `style="width:${(share * 100).toFixed(0)}%"`;
  return `<span class="bar">${what}<span class="track"><i class="same" ${width(Math.min(was, is))}></i><i class="${is >= was ? 'more' : 'less'}" ${width(Math.abs(is - was))}></i></span></span>`;
}

/** A price: a button with the price, or how near the player is to being able to pay it. */
function priceTag(price: number, have: number): string {
  if (have >= price) return `<span class="buy">${gold(price)}</span>`;
  return `<span class="saving"><i style="width:${((have / price) * 100).toFixed(0)}%"></i><span>${gold(price - have)} to go</span></span>`;
}

/** What is shown for a moment over the middle of the view when something is bought, as HTML. */
function prizeFor(card: Card, pictureOf: PictureOf): string {
  const coins = Array.from({ length: 14 }, (_, i) => `<i class="coin" style="--turn:${(i * 360) / 14}deg;--far:${150 + (i % 3) * 45}px"></i>`).join('');
  return (
    `<div class="prize${card.bars ? ' ship' : ''}"><div class="rays"></div>${coins}<img src="${pictureOf(card.picture)}" alt="" />` +
    `<div class="banner"><small>${card.bars ? 'You now command the' : 'Fitted'}</small>${card.name}</div></div>`
  );
}

/**
 * The menu of ships, or the way back to it from the page for one of them. Every ship is always in
 * the same place. One the player owns can be upgraded, and one they do not has her price on her.
 */
function shipsFor(s: State, pictureOf: PictureOf): string {
  if (!s.refit!.menu) return `<button class="all-ships" ${does({ do: 'menu' })}>‹ All ships</button>`;
  const fleet = fleetOf(s);
  const cards = fleet.map((kind) => {
    const own = ownShip(s, kind);
    const sailing = own === s.me.ship;
    const price = kindDef(kind).hull!.price!;
    const foot = own ? `<span class="do">Upgrade${Math.min(...topicsOf(own, s.me).map((t) => t.upgrade)) <= purse(s.me) ? '<i class="coin"></i>' : ''}</span>` : `<span class="do${price > purse(s.me) ? ' dear' : ''}">${gold(price)}</span>`;
    return `<button class="${own ? 'owned' : 'unowned'}" ${does({ do: 'look', kind: sailing ? null : kind })}>${sailing ? '<span class="flag">Sailing</span>' : ''}<img src="${pictureOf(kind as Picture)}" alt="" draggable="false" /><span class="name">${kindDef(kind).name}</span>${foot}</button>`;
  });
  return `<div class="menu"><h2>Your ships <small>${fleet.filter((k) => ownShip(s, k)).length} of ${fleet.length}</small></h2><div class="fleet">${cards.join('')}</div></div>`;
}

/** The labels. One has a coin on it if there is something under it that the player can pay for. */
function labelsFor(s: State, pictureOf: PictureOf): string {
  return topicsShown(s).map((t) => {
    return `<div class="label ${t.key}"><div class="line"></div><button ${does({ do: 'open', topic: t.key })}><img src="${pictureOf(t.picture)}" alt="" draggable="false" />${t.title}${!isForSale(s) && t.upgrade <= purse(s.me) ? '<i class="coin"></i>' : ''}</button></div>`;
  }).join('');
}

/** What a mount is called and what is on it: "Port gun 2: iron cannon". */
const tipOf = (slot: Slot) => `${slot.name}: ${slot.broken ? 'knocked out' : slot.gun ? GUNS[slot.gun].name.toLowerCase() : 'empty'}`;

/** A mark on each thing that is broken, and then a ring round each of her guns, which can be pressed, and is seen when it or its tile is pointed at or chosen. yard.ts puts them in place in this order. */
function marksFor(s: State): string {
  return (
    brokenOn(shipShown(s)).map((b) => `<div class="pin"><div class="mark broken" data-tip="${b.name}">✕</div></div>`).join('') +
    topicsShown(s).flatMap((t) => t.slots).map((slot) => `<div class="pin"><div class="mark gun" data-gun="${slot.mount}" ${does({ do: 'gun', mount: slot.mount })} data-tip="${tipOf(slot)}"></div></div>`).join('')
  );
}

/**
 * The tray: a tile for each slot of the open label, with a picture of what is in it. It is the same
 * for every part of her. A part there is only one of has one tile, and guns have a last tile for all of them.
 */
function trayFor(t: Topic, chosen: number | 'all' | null, back: ButtonPress, pictureOf: PictureOf): string {
  const picture = (of: Picture) => `<img src="${pictureOf(of)}" alt="" draggable="false" />`;
  const group = (name: string, tiles: string) => `<div class="group"><small>${name}</small><div>${tiles}</div></div>`;
  const groups = [...new Set(t.slots.map((slot) => slot.group))].map((name) => {
    const tiles = t.slots.filter((slot) => slot.group === name).map((slot, i, all) => {
      const look = slot.broken ? ' broken' : slot.gun ? '' : ' empty';
      const inside = slot.broken ? '<i>✕</i>' : slot.gun ? picture(slot.gun) : '<i>–</i>';
      return `<button class="tile${look}${slot.mount === chosen ? ' on' : ''}" data-gun="${slot.mount}" ${does({ do: 'gun', mount: slot.mount })} data-tip="${tipOf(slot)}">${inside}<span>${all.length > 1 ? i + 1 : ''}</span></button>`;
    });
    return group(name, tiles.join(''));
  });
  if (!t.slots.length) groups.push(group('', `<div class="tile on">${picture(t.picture)}<span>${t.has}</span></div>`));
  if (t.slots.length > 1) groups.push(group('', `<button class="tile all${chosen === 'all' ? ' on' : ''}" ${does({ do: 'gun', mount: 'all' })}>All<b>${t.slots.length}</b></button>`));
  return `<div class="tray"><button class="close" ${does(back)}>✕</button><h3>${t.title}</h3>${groups.join('')}</div>`;
}

/** The foot of the page: the tray of the open label, or else her name, or what there is to say of a ship for sale. */
function footFor(s: State, pictureOf: PictureOf): string {
  const { looking, gun } = s.refit!;
  const { me } = s;
  const ship = shipShown(s);
  const t = topicOpen(s);
  // Its cross shuts everything that is open, so it goes to her page afresh.
  if (t) return trayFor(t, gun, { do: 'look', kind: looking }, pictureOf);
  const card = offered(s);
  if (card) return `<div class="board"><h3>${card.name}</h3><div class="bars">${card.bars!.map(bar).join('')}</div><button class="offer" ${does({ do: 'buy' })}${purse(me) < card.price ? ' disabled' : ''}><small>You keep your ${kindDef(me.ship!.kind).name}</small>${priceTag(card.price, purse(me))}</button></div>`;
  const left = ship.health.hp / def(ship, 'health').max;
  return `<div class="name-plate">${kindDef(ship.kind).name}${looking ? '<small>Laid up</small>' : ''}<div class="hull-left${left < 0.35 ? ' low' : ''}"><i style="width:${left * 100}%"></i></div></div>`;
}

/**
 * The card of one choice. Everything there is to fit is told of by this one function, in this one
 * order: what it is, its numbers, what else it does, what it needs, and what it costs. A section
 * with nothing in it is left out, and the order is never changed.
 */
function cardFor(c: Choice, have: number, pictureOf: PictureOf): string {
  const tidy = (n: number) => String(+n.toFixed(1));
  const figure = ({ label, is, was, unit = '', lowIsGood = false }: Figure) => {
    const by = was === null ? 0 : +(is - was).toFixed(1);
    return `<dt>${label}</dt><dd>${tidy(is)}${unit}</dd><dd class="${by > 0 !== lowIsGood ? 'better' : 'worse'}">${by ? `${by > 0 ? '+' : '−'}${tidy(Math.abs(by))}` : ''}</dd>`;
  };
  const section = (name: string, inside: string) => (inside ? `<section class="${name}">${inside}</section>` : '');
  const act = { fitted: 'Fitted', locked: 'Too big', owned: 'Fit', dear: `${gold(c.price - have)} short`, buying: `Buy ${gold(c.price)}` }[c.look];
  return (
    `<div class="panel card"><header><img src="${pictureOf(c.picture)}" alt="" draggable="false" /><div><h3>${c.name}</h3><small>${c.sort}</small></div></header>` +
    section('figures', c.figures.map(figure).join('')) +
    section('effects', c.effects.map((e) => `<p>${e}</p>`).join('')) +
    section('needs', c.needs.map((n) => `<p class="${n.met ? 'met' : 'unmet'}">${n.what}</p>`).join('')) +
    section('cost', `<span>${c.owned}</span><button class="act ${c.look}" ${c.look === 'owned' || c.look === 'buying' ? does({ do: 'buy' }) : 'disabled'}>${act}</button>`) +
    '</div>'
  );
}

/** The list of everything that could go in the slot that is chosen, and beside it the card of the one that is picked. */
function optionsFor(s: State, pictureOf: PictureOf): string {
  const t = topicOpen(s);
  const { gun } = s.refit!;
  if (!t || (t.slots.length && gun === null)) return '';
  const all = choicesShown(s);
  const shown = choiceShown(s, all);
  const title = gun === 'all' ? `All ${t.slots.length} ${{ gun: 'guns', turret: 'turrets', tube: 'tubes', battery: 'batteries', bow: 'bow guns' }[t.key as MountType]}` : (t.slots.find((slot) => slot.mount === gun)?.name ?? t.title);
  const status = (c: Choice) => ({ locked: 'Too big', fitted: 'Fitted', owned: 'Owned', dear: gold(c.price), buying: gold(c.price) })[c.look];
  const lines = all.map((c) => `<button class="option ${c.look}${c === shown ? ' on' : ''}" ${does({ do: 'pick', id: c.id })}><img src="${pictureOf(c.picture)}" alt="" draggable="false" /><b>${c.name}</b><span>${status(c)}</span></button>`);
  return `<div class="panel choices"><h3>${title}</h3>${lines.join('') || '<p>Nothing is fitted here.</p>'}</div>${shown ? cardFor(shown, purse(s.me), pictureOf) : ''}<button class="close" ${does({ do: 'back' })}>✕</button>`;
}

/** Does the list open on the left of the page? It is on the side away from what is chosen, as she lies now. */
function onLeft(s: State): boolean {
  const { gun, turn } = s.refit!;
  const t = topicOpen(s);
  const at = t?.slots.length ? (t.slots.find((slot) => slot.mount === gun)?.at ?? (t.key === 'turret' ? t.slots[0].at : null)) : t?.at;
  return !!at && at[0] * (Math.cos(turn) < 0 ? -1 : 1) > 0;
}

/** What each part of the page is showing, so that it is only rewritten when that changes. */
const shown = new WeakMap<Element, string>();
function write(page: HTMLElement, part: string, html: string): void {
  const el = page.querySelector(part)!;
  if (shown.get(el) === html) return;
  shown.set(el, html);
  el.innerHTML = html;
}

/** Write the page as the state has it. `pictureOf` gives the address of a picture. */
export function writeRefit(page: HTMLElement, s: State, pictureOf: PictureOf): void {
  const { topic, prize } = s.refit!;
  page.classList.toggle('looking-in', topic !== null);
  page.classList.toggle('choosing', s.refit!.menu);
  write(page, '.ships', shipsFor(s, pictureOf));
  write(page, '.purse', `${gold(purse(s.me))}<button ${does({ do: 'shut' })}>Set sail</button>`);
  write(page, '.labels', labelsFor(s, pictureOf));
  write(page, '.marks', marksFor(s));
  write(page, '.foot', footFor(s, pictureOf));
  const options = optionsFor(s, pictureOf);
  write(page, '.options', options);
  page.classList.toggle('listing', options !== '');
  page.querySelector('.options')!.classList.toggle('left', onLeft(s));
  write(page, '.won', prize && s.now - prize.at < PRIZE_MS ? `<!-- ${prize.at} -->${prizeFor(prize.card, pictureOf)}` : '');
}
