import * as THREE from 'three';
import { writeRefit } from '../render/refit.ts';
import { spotsOf } from '../sim/components/breakage.ts';
import type { Mount } from '../sim/components/guns.ts';
import type { Ship } from '../sim/components/hull.ts';
import { def } from '../sim/kinds.ts';
import { SHIPS } from '../sim/kinds/ships.ts';
import type { State } from '../state.ts';
import { brokenOn, shipShown, shipTried, topicOpen, topicsShown } from '../upgrades.ts';
import type { Place } from '../upgrades.ts';
import { Batches } from './batches.ts';
import { portrait } from './portraits.ts';
import { beginShips, paintShip, shipMatrix } from './ship.ts';
import { gunHeight } from './ships.ts';
import type { ShipId } from './ships.ts';

// The ship on the refit screen, lying still in the evening with a camera of her own. It reads the
// state and changes nothing in it. It keeps only where its camera is, which eases to where the
// state has it. render/refit.ts writes what is on the page over her, and this moves the labels to
// where they belong on her as she turns.

const SKY = '#f2cf9a';
const SEA = '#2f7a90';
/** How quickly the camera goes where it is wanted. */
const EASE = 5;
/** How high it looks down from, as an angle. */
const LIFT = 0.2;
/** With a label open the camera comes in to this much of its distance. */
const NEAR = 0.62;

export class Yard {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.5, 5000);
  private sun = new THREE.DirectionalLight('#ffe2b0', 3.2);
  private batches = new Batches();
  private turn = 0;
  private near = 1;
  private middle = new THREE.Vector3();

  /** `page` is the refit screen's element, with a canvas in it for the ship. */
  constructor(private page: HTMLElement) {
    this.canvas = page.querySelector('canvas')!;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 90, 1100);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 300 });
    this.sun.shadow.normalBias = 0.3;
    const water = new THREE.Mesh(new THREE.CircleGeometry(4000, 64).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: SEA }));
    water.receiveShadow = true;
    this.scene.add(this.sun, this.sun.target, new THREE.HemisphereLight('#dcebf5', '#8a6a4a', 1.9), water, this.batches.group);
  }

  /** Show the refit screen as the state has it, or put it away. */
  show(s: State): void {
    this.page.hidden = s.refit === null;
    if (!s.refit) return;
    writeRefit(this.page, s, (of) => portrait(of, s.flags.ships));
    // The menu covers her.
    if (s.refit.menu) return;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h || this.renderer.getPixelRatio() !== s.viewport.dpr) {
      this.renderer.setPixelRatio(s.viewport.dpr);
      this.renderer.setSize(w, h, false);
    }

    // She lies at the middle of everything under full sail, whatever she is doing in the world. Each
    // kind has an id of its own, so that changing from one to another does not look like damage.
    const ship = shipTried(s);
    const id = -10 - Object.keys(SHIPS).indexOf(ship.kind) - (s.refit.looking ? 50 : 0);
    const posed: Ship = { ...ship, id, pos: { ...ship.pos, x: 0, y: 0 }, heading: 0, hull: { ...ship.hull, sinking: 0 }, sails: { ...ship.sails, set: 1 } };
    const t = s.now / 1000;
    beginShips(new Set([id]));
    this.batches.begin(0, 0, 500);
    paintShip({ batches: this.batches, t, x: 0, y: 0, ships: s.flags.ships }, posed, 'mine', s.dt);
    this.batches.end();
    // Her sails are too thin to take shadows well: they would lie in their own.
    for (const o of this.batches.group.children) o.receiveShadow = false;
    this.look(s, posed, w / h);
    // The light comes from ahead of her on the side that is looked at, so that it falls on her sails.
    this.sun.position.set(95, 60, this.side * 70);
    this.renderer.render(this.scene, this.camera);
    this.place(s, posed, shipMatrix(posed, t), w, h);
  }

  /** The side of her the camera is on: 1 is starboard and -1 port. */
  private get side(): number {
    return Math.cos(this.turn) < 0 ? -1 : 1;
  }

  /** Move the camera toward where the state has it. She is fitted to the page, clear of what is at its foot. */
  private look(s: State, ship: Ship, aspect: number): void {
    const { length } = def(ship, 'hull');
    const top = Math.max(...spotsOf(ship.kind).map((spot) => spot.top), 12);
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const far = Math.max((length * 0.62) / (half * aspect * 0.72), (top * 0.74) / half) + length * 0.25;
    const open = topicOpen(s);
    const at = open && high(ship, open.slots.find((slot) => slot.mount === s.refit!.gun)?.at ?? open.at);
    const k = 1 - Math.exp(-EASE * s.dt);
    // The short way round.
    const { turn } = s.refit!;
    this.turn = turn + Math.atan2(Math.sin(this.turn - turn), Math.cos(this.turn - turn)) * (1 - k);
    this.near += ((open ? NEAR : 1) - this.near) * k;
    this.middle.lerp(at ? new THREE.Vector3(at[0] * 0.6, at[2] * 0.7 + 1.5, at[1] * 0.6) : new THREE.Vector3(0, top * 0.42, 0), k);
    const { camera } = this;
    camera.aspect = aspect;
    camera.position.set(Math.sin(this.turn) * Math.cos(LIFT), Math.sin(LIFT), Math.cos(this.turn) * Math.cos(LIFT)).multiplyScalar(far * this.near).add(this.middle);
    camera.lookAt(this.middle);
    // She stands a little above the middle of the page.
    camera.setViewOffset(100, 100, 0, 7, 100, 100);
    camera.updateMatrixWorld();
  }

  /** Put the labels and the marks where they belong on her. */
  private place(s: State, ship: Ship, base: THREE.Matrix4, w: number, h: number): void {
    const { side } = this;
    const onPage = (place: Place) => {
      const [x, y, z] = high(ship, place);
      const p = new THREE.Vector3(x, z, y).applyMatrix4(base).project(this.camera);
      return [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h];
    };
    const inside = (part: string) => this.page.querySelector(part)!.children as unknown as HTMLElement[];
    const labels = inside('.labels');
    topicsShown(s).forEach(({ at, off }, i) => {
      // Seen from her port side everything is the other way about.
      const [x, y] = onPage([at[0], at[1] * side, at[2]]);
      const [dx, dy] = [off[0] * side, off[1]];
      labels[i].style.transform = `translate(${x}px, ${y}px)`;
      const [line, button] = labels[i].children as unknown as HTMLElement[];
      line.style.width = `${Math.hypot(dx, dy)}px`;
      line.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      button.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    const marks = inside('.marks');
    const pointed = this.page.querySelector<HTMLElement>('[data-gun]:hover')?.dataset.gun ?? String(s.refit!.gun);
    [...brokenOn(shipShown(s)), ...topicsShown(s).flatMap((t) => t.slots)].forEach(({ at }, i) => {
      const [x, y] = onPage(at);
      marks[i].style.transform = `translate(${x}px, ${y}px)`;
      const mark = marks[i].firstElementChild as HTMLElement;
      mark.classList.toggle('lit', mark.dataset.gun === pointed);
      // What is on her far side is behind her. Her guns there can still be seen across the deck.
      mark.classList.toggle('away', at[1] * side < -0.1);
    });
    this.tie(s, onPage);
  }

  /** Draw the line from the part that is chosen to the list of what could be there. With every gun chosen there is no one place to draw it from. */
  private tie(s: State, onPage: (place: Place) => number[]): void {
    const line = this.page.querySelector<HTMLElement>('.tie')!;
    const topic = topicOpen(s);
    const at = topic?.slots.length ? topic.slots.find((slot) => slot.mount === s.refit!.gun)?.at : topic?.at;
    line.hidden = !at;
    if (!at) return;
    const [x, y] = onPage(at);
    const list = this.page.querySelector('.options')!;
    const { left, right, top } = list.getBoundingClientRect();
    const [dx, dy] = [(list.classList.contains('left') ? right : left) - x, top + 32 - y];
    line.style.width = `${Math.hypot(dx, dy)}px`;
    line.style.transform = `translate(${x}px, ${y}px) rotate(${Math.atan2(dy, dx)}rad)`;
  }
}

/** A place on a ship with its height, which for a gun is that of its deck. */
function high(ship: Ship, [x, y, z]: Place): [number, number, number] {
  return [x, y, z ?? gunHeight(ship.kind as ShipId, { x, y } as Mount) + 0.8];
}
