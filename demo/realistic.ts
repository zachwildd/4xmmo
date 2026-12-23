import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLOW } from '../src/render3d/parts.ts';
import type { Light } from '../src/render3d/sky.ts';

// A second style for the galleass, as true to life as the page can make her. It takes the ship as
// she is built in galleass.ts and changes only what she is made of: photographed wood and cloth
// from demo/textures, paint worn through to the wood, a wet and dirty waterline, canvas the sun
// shines through, and metal that shows the sky. Her shape is the same but for its edges, which are
// rounded by the light where they are shallow.

type Sort = 'hull' | 'deck' | 'timber' | 'cloth' | 'metal' | 'glass';

/** Colours that are paint, and so lie over the wood. Any other colour is bare wood, and says only how dark it is. */
const PAINTS = ['#a92f27', '#cfa548', '#6d8792', '#b9a267', '#a37a2c', '#e4ddc8'].map(hex);
const METALS = ['#24282c', '#c8873a'].map(hex);
const ROPE = hex('#d3bd8c');

function hex(name: string): string {
  return new THREE.Color(name).getHexString();
}

/** Each surface: its texture, how many metres one picture of it covers, how bright that picture is on the whole, how much brighter to draw it, and the bare wood that is neither darker nor paler than it. */
const SURFACES = {
  hull: { file: 'weathered_brown_planks', tile: 4.6, mean: 0.055, gain: 0.78, bare: '#7b4a2b' },
  deck: { file: 'brown_planks_09', tile: 3.2, mean: 0.29, gain: 0.8, bare: '#b98f5c' },
  timber: { file: 'wood_table_worn', tile: 2.4, mean: 0.026, gain: 1.7, bare: '#7b4a2b' },
  cloth: { file: 'hessian_380', tile: 1.6, mean: 0.33, gain: 1, bare: '#ffffff' },
} as const;

const NOISE = /* glsl */ `
  float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float clouds(vec3 p) { return noise3(p) * 0.55 + noise3(p * 2.7) * 0.3 + noise3(p * 6.1) * 0.15; }`;

/** The colour of a surface at a place on her. `at` is in metres from the middle of her at the water, and `over` is how bright the picture is here beside the rest of it. */
const COLOURS: Record<keyof typeof SURFACES, string> = {
  hull: /* glsl */ `
    vec3 bare = picture * gain * tint * vec3(1.12, 0.98, 0.84);
    float wear = smoothstep(0.5, 0.72, clouds(vAt * vec3(0.5, 1.6, 0.5)) * 0.75 + noise3(vAt * vec3(1.2, 14.0, 1.2)) * 0.25 + (over - 1.0) * 0.12);
    vec3 painted = tint * tint * vec3(0.62, 0.66, 0.8) * (0.62 + 0.38 * over) + tint * 0.1;
    picture *= 1.25;
    vec3 c = mix(bare, mix(painted, picture * gain, wear * 0.85), vPaint);
    c *= 0.72 + 0.5 * clouds(vAt * 0.22);
    // Seams fade out before they are too fine for the screen, or they would shimmer.
    // The seam between one plank and the next, and the shade of each plank.
    float planks = vMapUv.y * 4.6 / 0.42;
    float seam = smoothstep(0.86, 0.97, abs(fract(planks) - 0.5) * 2.0) * (1.0 - smoothstep(0.12, 0.45, fwidth(planks)));
    c *= (1.0 - 0.62 * seam) * (0.8 + 0.4 * hash3(vec3(floor(planks), floor(vMapUv.x * 0.8 + hash3(vec3(floor(planks), 1.0, 2.0)) * 4.0), 5.0)));
    float run = smoothstep(0.52, 0.82, noise3(vec3(vAt.x * 2.6, vAt.y * 0.3, vAt.z * 2.6)));
    c *= 1.0 - 0.42 * run;
    float wet = 1.0 - smoothstep(0.1, 1.5, vAt.y + (clouds(vAt * vec3(0.9, 0.5, 0.9)) - 0.5) * 2.0);
    c = mix(c, vec3(0.022, 0.028, 0.016) * (0.6 + 0.5 * over), wet * 0.85);
    wetness = wet;`,
  deck: /* glsl */ `
    vec3 c = picture * gain * tint;
    c *= 0.62 + 0.66 * clouds(vAt * vec3(0.28, 0.28, 0.5));
    float planks = vMapUv.y * 3.2 / 0.34;
    float seam = smoothstep(0.84, 0.96, abs(fract(planks) - 0.5) * 2.0) * (1.0 - smoothstep(0.12, 0.45, fwidth(planks)));
    c *= (1.0 - 0.6 * seam) * (0.8 + 0.4 * hash3(vec3(floor(planks), floor(vMapUv.x * 0.6 + hash3(vec3(floor(planks), 1.0, 2.0)) * 4.0), 5.0)));
    c *= vec3(1.12, 1.0, 0.82);
    float damp = smoothstep(0.56, 0.7, clouds(vAt * 0.35 + 9.0));
    c *= 1.0 - 0.4 * damp;
    wetness = damp * 0.6;`,
  timber: /* glsl */ `
    float wear = smoothstep(0.5, 0.75, clouds(vAt * 1.3) + (over - 1.0) * 0.1);
    vec3 c = mix(picture * gain * tint, mix((tint * tint * 0.66 + tint * 0.1) * (0.62 + 0.38 * over), picture * gain, wear * 0.8), vPaint);
    c *= 0.75 + 0.45 * clouds(vAt * 0.8);`,
  cloth: /* glsl */ `
    vec3 c = mix(vec3(0.86, 0.68, 0.44), tint * tint * 0.7 + tint * 0.12, vPaint) * (0.55 + 0.45 * over);
    // A sail is sewn from upright cloths, each a little different, with a double seam between them.
    float cloths = vAt.x / 0.95;
    float shadeOf = hash3(vec3(floor(cloths), 3.0, 7.0));
    float edge = abs(fract(cloths) - 0.5) * 2.0;
    c *= mix(1.0, (0.86 + 0.18 * shadeOf) * (1.0 - 0.3 * smoothstep(0.86, 0.93, edge) * (1.0 - smoothstep(0.15, 0.6, fwidth(cloths)))), 1.0 - vPaint);
    float stain = smoothstep(0.45, 0.75, clouds(vAt * vec3(0.3, 0.16, 0.3)));
    c = mix(c, c * vec3(0.72, 0.62, 0.48), stain * 0.75);`,
};

function surface(sort: keyof typeof SURFACES, sky: THREE.Texture): THREE.MeshStandardMaterial {
  const { file, mean, gain } = SURFACES[sort];
  const load = (which: string, colour: boolean) => {
    const t = new THREE.TextureLoader().load(new URL(`./textures/${file}_${which}.jpg`, import.meta.url).href);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const m = new THREE.MeshStandardMaterial({ map: load('diff', true), normalMap: load('nor_gl', false), roughnessMap: load('rough', false), vertexColors: true, side: THREE.DoubleSide, envMap: sky, envMapIntensity: 0.18 });
  m.normalScale.setScalar(sort === 'cloth' ? 0.5 : 1.3);
  m.onBeforeCompile = (s) => {
    s.vertexShader = `attribute float paint; varying float vPaint; varying vec3 vAt;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint; vAt = position;')}`;
    s.fragmentShader = `varying float vPaint; varying vec3 vAt;\n${NOISE}\n${s.fragmentShader}`
      .replace('#include <map_fragment>', /* glsl */ `
        float wetness = 0.0;
        vec3 tint = vColor.rgb;
        const float gain = ${gain.toFixed(3)};
        // The same picture again, larger, breaks up the repeats.
        vec3 picture = texture2D(map, vMapUv).rgb * (0.6 + 0.4 * dot(texture2D(map, vMapUv * 0.29).rgb, vec3(0.3, 0.6, 0.1)) / ${mean.toFixed(3)});
        ${sort === 'timber' ? 'picture = mix(vec3(dot(picture, vec3(0.3, 0.6, 0.1))) * vec3(1.3, 0.96, 0.6), picture, 0.3);' : ''}
        float over = min(dot(picture, vec3(0.3, 0.6, 0.1)) / ${mean.toFixed(3)}, 2.2);
        {
          ${COLOURS[sort]}
          diffuseColor.rgb = c;
        }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, wetness);')
      .replace('#include <opaque_fragment>', `${sort === 'cloth' ? '#if NUM_DIR_LIGHTS > 0\noutgoingLight += diffuseColor.rgb * vec3(1.0, 0.86, 0.62) * directionalLights[0].color * max(0.0, -dot(normal, directionalLights[0].direction)) * 0.24;\n#endif\n' : ''}#include <opaque_fragment>`);
  };
  // Each sort has a shader of its own, and three.js would otherwise take them for one.
  m.customProgramCacheKey = () => `galleass-${sort}`;
  return m;
}

/** The sky as something shiny shows it: pale at the horizon, blue overhead and dark below. */
function skyIn(renderer: THREE.WebGLRenderer, light: Light): THREE.Texture {
  const ball = new THREE.SphereGeometry(50, 24, 16);
  const at = ball.attributes.position;
  const colours: number[] = [];
  for (let i = 0; i < at.count; i++) {
    const up = at.getY(i) / 50;
    // Greyer than the sky itself, or everything that shines turns blue.
    const c = up < -0.02 ? light.deep : light.low.clone().lerp(light.top, Math.min(1, up * 1.6) * 0.45);
    colours.push(c.r, c.g, c.b);
  }
  ball.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  return new THREE.PMREMGenerator(renderer).fromScene(scene).texture;
}

export type Look = Record<Sort, THREE.Material>;

/** Everything she can be made of in this style, under one light. */
export function realisticLook(renderer: THREE.WebGLRenderer, light: Light): Look {
  const sky = skyIn(renderer, light);
  return {
    hull: surface('hull', sky),
    deck: surface('deck', sky),
    timber: surface('timber', sky),
    cloth: surface('cloth', sky),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.5, envMap: sky, envMapIntensity: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: '#2b2a22', metalness: 0.3, roughness: 0.12, envMap: sky, envMapIntensity: 1.6 }),
  };
}

const bright = (c: THREE.Color) => 0.3 * c.r + 0.6 * c.g + 0.1 * c.b;

/** The same ship made of these things: one mesh for each, however many pieces she was built from. */
export function realistic(ship: THREE.Group, look: Look): THREE.Group {
  const parts = Object.fromEntries(Object.keys(look).map((sort) => [sort, { position: [], normal: [], color: [], paint: [], uv: [] }])) as unknown as Record<Sort, Record<'position' | 'normal' | 'color' | 'paint' | 'uv', number[]>>;
  const done = new THREE.Group();
  ship.updateMatrixWorld(true);
  ship.traverse((o) => {
    // The frames round her slots are lines, and are drawn as they are.
    if ((o as THREE.LineSegments).isLineSegments) { const line = o.clone(); line.matrix.copy(o.matrixWorld); line.matrixAutoUpdate = false; done.add(line); }
    if (!(o as THREE.Mesh).isMesh) return;
    const m = o as THREE.Mesh;
    const g = toCreasedNormals(m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), m.userData.cloth ? 1.5 : 0.62);
    const [at, normal, tint] = [g.attributes.position, g.attributes.normal, g.attributes.color];
    const size = new THREE.Box3().setFromBufferAttribute(at as THREE.BufferAttribute).getSize(new THREE.Vector3()).toArray();
    const turn = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
    const sheer = m.userData.sheer as ((x: number) => number) | undefined;
    const corner = [0, 1, 2].map(() => new THREE.Vector3());
    for (let i = 0; i < at.count; i += 3) {
      corner.forEach((v, k) => v.fromBufferAttribute(at, i + k));
      const flat = new THREE.Triangle(corner[0], corner[1], corner[2]).getNormal(new THREE.Vector3());
      const colour = tint ? new THREE.Color(tint.getX(i), tint.getY(i), tint.getZ(i)) : (m.material as THREE.MeshLambertMaterial).color;
      const name = colour.getHexString();
      const deck = !!sheer && Math.abs(flat.y) > 0.8 && corner[0].y > 2;
      const sort: Sort = m.material === GLOW ? 'glass' : m.userData.cloth || name === ROPE ? 'cloth' : METALS.includes(name) ? 'metal' : sheer ? (deck ? 'deck' : 'hull') : 'timber';
      const painted = sort === 'cloth' ? m.userData.cloth !== 'sail' : PAINTS.includes(name);
      const kind = sort === 'metal' || sort === 'glass' ? null : SURFACES[sort];
      const shown = sort === 'metal' ? colour.clone().multiplyScalar(name === METALS[0] ? 2.2 : 1.1) : painted ? colour : new THREE.Color().setScalar(kind ? Math.min(1.7, Math.max(0.12, bright(colour) / bright(new THREE.Color(kind.bare)))) : 1);
      // The grain runs the long way of each piece. Along her sides it follows the sheer.
      const facing = [flat.x, flat.y, flat.z].map(Math.abs);
      const out = facing.indexOf(Math.max(...facing));
      const [u, v] = [0, 1, 2].filter((axis) => axis !== out).sort((a, b) => size[b] - size[a]);
      const part = parts[sort];
      corner.forEach((p, k) => {
        const tile = kind?.tile ?? 1;
        if (sheer) part.uv.push(...(deck ? [p.x / tile, p.z / tile] : [(p.x - Math.abs(p.z)) / tile, (Math.abs(flat.z) < 0.3 ? p.y : p.y - sheer(p.x)) / tile]));
        else part.uv.push(p.getComponent(u) / tile, p.getComponent(v) / tile);
        part.normal.push(...new THREE.Vector3().fromBufferAttribute(normal, i + k).applyMatrix3(turn).normalize().toArray());
        part.position.push(...p.clone().applyMatrix4(m.matrixWorld).toArray());
        part.color.push(shown.r, shown.g, shown.b);
        part.paint.push(painted ? 1 : 0);
      });
    }
  });
  for (const sort of Object.keys(parts) as Sort[]) {
    const g = new THREE.BufferGeometry();
    for (const [name, wide] of [['position', 3], ['normal', 3], ['color', 3], ['paint', 1], ['uv', 2]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(parts[sort][name], wide));
    const mesh = new THREE.Mesh(g, look[sort]);
    mesh.castShadow = mesh.receiveShadow = true;
    done.add(mesh);
  }
  return done;
}
