import type { ButtonPress } from '../buttons.ts';
import type { Picture } from '../render3d/portraits.ts';
import { def, kindDef } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { barsFor, brokenOn, changesOf, cheapest, fleetOf, isForSale, offered, offeredInstead, ownShip, shipShown, topicOpen, topicsOf, topicsShown } from '../upgrades.ts';
import type { Bar, Card, Topic } from '../upgrades.ts';

// The refit screen, where a player's gold is spent: a menu of every ship, and a whole page for each,
// whether she is theirs or one they might buy. This writes everything on it but the ship: the menu,
// the labels, and at the foot the tray and the board over it. render3d/yard.ts draws the ship and puts the labels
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

/** A price: a button with the price, or that it is owned already, or how near the player is to being able to pay it. */
function priceTag(price: number, have: number): string {
  if (price === 0) return '<span class="buy">Owned: fit it</span>';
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
    const foot = own ? `<span class="do">Upgrade${cheapest(topicsOf(own, true, null, s.me.inventory)) <= s.me.gold ? '<i class="coin"></i>' : ''}</span>` : `<span class="do${price > s.me.gold ? ' dear' : ''}">${gold(price)}</span>`;
    return `<button class="${own ? 'owned' : 'unowned'}" ${does({ do: 'look', kind: sailing ? null : kind })}>${sailing ? '<span class="flag">Sailing</span>' : ''}<img src="${pictureOf(kind as Picture)}" alt="" draggable="false" /><span class="name">${kindDef(kind).name}</span>${foot}</button>`;
  });
  return `<div class="menu"><h2>Your ships <small>${fleet.filter((k) => ownShip(s, k)).length} of ${fleet.length}</small></h2><div class="fleet">${cards.join('')}</div></div>`;
}

/** The labels. One has a coin on it if there is something under it that the player can pay for. */
function labelsFor(s: State, pictureOf: PictureOf): string {
  return topicsShown(s).map((t) => {
    return `<div class="label ${t.key}"><div class="line"></div><button ${does({ do: 'open', topic: t.key })}><img src="${pictureOf(t.picture)}" alt="" draggable="false" />${t.title}${cheapest([t]) <= s.me.gold ? '<i class="coin"></i>' : ''}</button></div>`;
  }).join('');
}

/** A mark on each thing that is broken, and then a ring round each gun of the open label, which is seen when its tile is chosen or pointed at. yard.ts puts them in place in this order. */
function marksFor(s: State): string {
  return (
    brokenOn(shipShown(s)).map((b) => `<div class="pin"><div class="mark broken" data-tip="${b.name}">✕</div></div>`).join('') +
    (topicOpen(s)?.slots ?? []).map((slot) => `<div class="pin"><div class="mark gun" data-ring="${slot.mount}"></div></div>`).join('')
  );
}

/**
 * The tray: a tile for each slot of the open label, with a picture of what is in it. It is the same
 * for every part of her. A part there is only one of has one tile, and guns have a last tile for all of them.
 */
function trayFor(t: Topic, chosen: number | null, pictureOf: PictureOf): string {
  const picture = (of: Picture) => `<img src="${pictureOf(of)}" alt="" draggable="false" />`;
  const group = (name: string, tiles: string) => `<div class="group"><small>${name}</small><div>${tiles}</div></div>`;
  const groups = [...new Set(t.slots.map((slot) => slot.group))].map((name) => {
    const tiles = t.slots.filter((slot) => slot.group === name).map((slot, i, all) => {
      const look = slot.broken ? ' broken' : slot.gun ? '' : ' empty';
      const inside = slot.broken ? '<i>✕</i>' : slot.gun ? picture(slot.gun) : '<i>–</i>';
      return `<button class="tile${look}${slot.mount === chosen ? ' on' : ''}" data-gun="${slot.mount}" ${does({ do: 'gun', mount: slot.mount })} data-tip="${slot.name}">${inside}<span>${all.length > 1 ? i + 1 : ''}</span></button>`;
    });
    return group(name, tiles.join(''));
  });
  if (!t.slots.length) groups.push(group('', `<div class="tile on">${picture(t.picture)}<span>${t.has}</span></div>`));
  // Opening the label again is how one gun is let go of, and all of them are chosen.
  if (t.slots.length > 1) groups.push(group('', `<button class="tile all${chosen === null ? ' on' : ''}" ${does({ do: 'open', topic: t.key })}>All<b>${t.slots.length}</b></button>`));
  return `<div class="tray"><button class="close" ${does({ do: 'back' })}>✕</button><h3>${t.title}</h3>${groups.join('')}</div>`;
}

/** The foot of the page: her name, or what there is to say of the open label, or of a ship for sale. */
function footFor(s: State, pictureOf: PictureOf): string {
  const { looking, gun } = s.refit!;
  const { me } = s;
  const ship = shipShown(s);
  const card = offered(s);
  const t = topicOpen(s);
  const button = (label: string) => (card ? `<button class="offer" ${does({ do: 'buy' })}${me.gold < card.price! ? ' disabled' : ''}><small>${label}</small>${priceTag(card.price!, me.gold)}</button>` : '');
  if (!t && looking && isForSale(s)) return `<div class="board"><h3>${kindDef(looking).name}</h3><div class="bars">${barsFor(me.ship, looking).map(bar).join('')}</div>${button(`You keep your ${kindDef(me.ship.kind).name}`)}</div>`;
  if (!t) {
    const left = ship.health.hp / def(ship, 'health').max;
    return `<div class="name-plate">${kindDef(ship.kind).name}${looking ? '<small>Laid up</small>' : ''}<div class="hull-left${left < 0.35 ? ' low' : ''}"><i style="width:${left * 100}%"></i></div></div>`;
  }
  const count = t.card?.commands.filter((c) => c.c === 'fit').length ?? 0;
  const label = gun !== null ? 'Upgrade this one' : t.slots.length < 2 ? 'Upgrade' : count === t.slots.length ? `Upgrade all ${count}` : `Upgrade the other ${count}`;
  // The other guns that could stand on the mount that is chosen, each with what it would change.
  const instead = offeredInstead(s).map((c, i) => `<button class="offer instead" ${does({ do: 'buy', instead: i })}${me.gold < c.price! ? ' disabled' : ''}><small>Swap for: ${c.name}</small><span class="facts">${changesOf(c).join('')}</span>${priceTag(c.price!, me.gold)}</button>`).join('');
  // With nothing better to be had, it says so in place of a price.
  const best = !isForSale(s) && !card && !instead && t.key !== 'hull' && t.key !== 'tube' ? '<p>The best there is</p>' : '';
  return `<div class="board"><div><h3>${t.heading}</h3>${t.text ? `<p>${t.text}</p>` : ''}<div class="facts">${t.facts.join('')}</div></div>${button(label)}${instead}${best}</div>${trayFor(t, gun, pictureOf)}`;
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
  write(page, '.purse', `${gold(s.me.gold)}<button ${does({ do: 'shut' })}>Set sail</button>`);
  write(page, '.labels', labelsFor(s, pictureOf));
  write(page, '.marks', marksFor(s));
  write(page, '.foot', footFor(s, pictureOf));
  write(page, '.won', prize && s.now - prize.at < PRIZE_MS ? `<!-- ${prize.at} -->${prizeFor(prize.card, pictureOf)}` : '');
}
