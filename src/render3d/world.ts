import * as THREE from 'three';
import { eyeOf, FIELD } from '../camera.ts';
import { groundHeight } from '../ground.ts';
import { ships } from '../sim/components/hull.ts';
import type { Ship } from '../sim/components/hull.ts';
import { speed } from '../sim/components/motion.ts';
import { byId } from '../sim/entities.ts';
import type { GameEvent } from '../sim/game.ts';
import { def, eachOf } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { drawReloadRing, paintRange } from './aim.ts';
import { Batches } from './batches.ts';
import type { Brush } from './brush.ts';
import { Effects3D } from './effects.ts';
import { Ground } from './ground.ts';
import { drawMarks } from './marks.ts';
import { NIGHT } from './parts.ts';
import { Sea, Wake } from './sea.ts';
import { beginShips, paintShip } from './ship.ts';
import { lightAt, Sky } from './sky.ts';
import { paintBall, paintChest, paintRock, paintRocket, paintShell, paintTorpedo, paintTree } from './things.ts';

// The view of the world. It reads the state and changes nothing in
// it. It keeps only what the world does not hold: the land it has made, smoke, spray and wakes.

/** How thick the haze is: what is 1 / HAZE metres off is about two thirds hidden. */
const HAZE = 0.0008;
/** How far from what is looked at shadows are cast, in metres. */
const SHADED = 150;
/** Wakes are drawn out to here. */
const WAKES = 900;

export class World3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera((FIELD * 180) / Math.PI, 1, 0.5, 7000);
  private fog = new THREE.FogExp2('#ffffff', HAZE);
  private sun = new THREE.DirectionalLight();
  private soft = new THREE.HemisphereLight();
  private sky = new Sky();
  private sea: Sea | null = null;
  private ground = new Ground();
  private batches = new Batches();
  private effects = new Effects3D();
  private wakes = new Map<number, Wake>();

  /** `over` is the canvas the HUD is on: the world goes on one of its own beneath it. `hour` is the time of day, 0 to 24. */
  constructor(over: HTMLCanvasElement, private hour: number) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.domElement.style.cssText = 'position: fixed; inset: 0;';
    over.before(this.renderer.domElement);
    over.style.position = 'relative';
    this.scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -SHADED, right: SHADED, top: SHADED, bottom: -SHADED, near: 10, far: 800 });
    this.sun.shadow.normalBias = 0.4;
    this.scene.add(this.sun, this.sun.target, this.soft, this.sky.group, this.ground.group, this.batches.group);
  }

  /** How many goes the last frame was drawn in, and of how many triangles: for measuring. */
  get cost(): { calls: number; triangles: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  /** Draw the world, and on the HUD's sheet the marks of what is selected and the ring at the cursor. */
  draw(ctx: CanvasRenderingContext2D, s: State, events: GameEvent[]): void {
    const { cam, viewport: v, world, me } = s;
    this.look(s);
    const light = lightAt(this.hour);
    this.shine(light, cam);

    for (const e of events) this.effects.spawn(e, e.type === 'impact' && e.ship !== undefined ? byId(world, e.ship)?.motion : undefined);
    this.trail(world, cam, light.cloud, s.dt);
    this.effects.update(s.dt);
    this.ground.update(cam.x, cam.y);

    const b: Brush = { batches: this.batches, t: world.time, x: cam.x, y: cam.y, ships: s.flags.ships };
    const whose = (ship: Ship) => (ship.owner === me.id ? 'mine' : ship.owner !== undefined ? 'other' : 'enemy');
    this.batches.begin(cam.x, cam.y, SHADED * 1.5);
    beginShips(new Set(ships(world).map((ship) => ship.id)));
    // Everything in the world. What is in front of what is the camera's business, so the order is only for reading.
    for (const ship of ships(world)) {
      paintShip(b, ship, whose(ship), s.dt);
      const left = ship.health.hp / def(ship, 'health').max;
      if (left < 0.5 && ship.hull.sinking === 0) this.effects.smoke(ship.pos.x, ship.pos.y, def(ship, 'hull').height + 1, 1 - left, s.dt);
    }
    for (const e of eachOf(world, 'tree', 'pos')) paintTree(b, e);
    for (const e of eachOf(world, 'rock', 'pos')) paintRock(b, e);
    for (const e of eachOf(world, 'cannonball', 'pos', 'motion', 'flight')) paintBall(b, e);
    for (const e of eachOf(world, 'shell', 'pos', 'motion', 'flight')) paintShell(b, e);
    for (const e of eachOf(world, 'rocket', 'pos', 'motion', 'flight')) paintRocket(b, e);
    for (const e of eachOf(world, 'torpedo', 'pos', 'motion', 'flight')) paintTorpedo(b, e);
    for (const e of eachOf(world, 'chest', 'pos')) paintChest(b, e);
    paintRange(b, s);
    this.effects.paint(b);
    this.batches.end();

    if (!this.sea) this.scene.add((this.sea = new Sea(cam.x, cam.y)).mesh);
    this.sky.update(this.camera, light, world.time);
    this.sea.update(this.camera, light, HAZE, world.time % 10000);
    this.renderer.render(this.scene, this.camera);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, v.width * v.dpr, v.height * v.dpr);
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    drawMarks(ctx, s);
    drawReloadRing(ctx, s);
  }

  /** Put the camera where the state has it. */
  private look({ cam, viewport: v }: State): void {
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== v.width || size.y !== v.height || this.renderer.getPixelRatio() !== v.dpr) {
      this.renderer.setPixelRatio(v.dpr);
      this.renderer.setSize(v.width, v.height);
      this.camera.aspect = v.width / v.height;
      this.camera.updateProjectionMatrix();
    }
    const { eye } = eyeOf(cam, v);
    this.camera.position.set(eye[0], eye[2], eye[1]);
    this.camera.lookAt(cam.x, cam.z, cam.y);
  }

  private shine(light: ReturnType<typeof lightAt>, cam: State['cam']): void {
    this.fog.color.copy(light.low);
    this.sun.color.copy(light.sun);
    this.sun.intensity = light.strong;
    this.sun.target.position.set(cam.x, Math.max(0, groundHeight(cam.x, cam.y)), cam.y);
    this.sun.position.copy(this.sun.target.position).addScaledVector(light.toward, 400);
    this.soft.color.copy(light.top).lerp(new THREE.Color('#ffffff'), 0.45);
    this.soft.groundColor.copy(light.low).multiplyScalar(0.6);
    this.soft.intensity = light.soft * 1.35;
    NIGHT.value = light.night * 1.4;
  }

  /** The wake behind each ship near enough to see one. */
  private trail(world: State['world'], cam: State['cam'], tint: THREE.Color, dt: number): void {
    const seen = new Set<number>();
    for (const ship of ships(world)) {
      if (Math.hypot(ship.pos.x - cam.x, ship.pos.y - cam.y) > WAKES) continue;
      seen.add(ship.id);
      let wake = this.wakes.get(ship.id);
      if (!wake) {
        this.wakes.set(ship.id, (wake = new Wake()));
        this.scene.add(wake.mesh);
      }
      const { length, beam } = def(ship, 'hull');
      const [dx, dy] = [Math.cos(ship.heading), Math.sin(ship.heading)];
      if (dt > 0) wake.update(ship.pos.x - dx * length * 0.42, ship.pos.y - dy * length * 0.42, dx, dy, beam / 2, ship.hull.sinking ? 0 : speed(ship.motion), tint);
    }
    for (const [id, wake] of this.wakes) if (!seen.has(id)) {
      this.scene.remove(wake.mesh);
      wake.mesh.geometry.dispose();
      (wake.mesh.material as THREE.Material).dispose();
      this.wakes.delete(id);
    }
  }
}
