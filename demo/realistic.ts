import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLOW } from '../src/render3d/parts.ts';
import type { Light } from '../src/render3d/sky.ts';

// A second style for the galleass, as true to life as the page can make her. It takes the ship as
// she is built in galleass.ts and changes only what she is made of: photographed wood and cloth
// from demo/textures, paint a little worn, a wet waterline, canvas the sun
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
  /** How the faces of planks tilt: along the grain, across it, and how much of a nail is here. \`planks\` counts planks across and \`along\` is metres down them. */
  vec3 plankRise(float planks, float along, float pitch, float fade) {
    float e = (fract(planks) - 0.5) * 2.0;
    float edge = sign(e) * smoothstep(0.66, 0.97, abs(e)) * fade;
    const float r = 0.04;
    vec2 d = vec2((fract(along / 0.9) - 0.5) * 0.9, (abs(e) - 0.5) * pitch * 0.5);
    float nail = (1.0 - smoothstep(r * 0.75, r, length(d))) * (1.0 - smoothstep(0.02, 0.07, fwidth(along)));
    return vec3(d.x / r * nail, edge + sign(e) * d.y / r * nail, nail);
  }
  float clouds(vec3 p) { return noise3(p) * 0.55 + noise3(p * 2.7) * 0.3 + noise3(p * 6.1) * 0.15; }`;

/** The colour of a surface at a place on her. `at` is in metres from the middle of her at the water, and `over` is how bright the picture is here beside the rest of it. */
const COLOURS: Record<keyof typeof SURFACES, string> = {
  hull: /* glsl */ `
    // The picture is of old, blotched planks: most of its blotches are evened out, and its grain kept.
    picture = mix(picture, vec3(0.112, 0.05, 0.02) * (0.6 + 0.4 * over), 0.8);
    vec3 bare = picture * gain * tint * vec3(1.12, 0.98, 0.84);
    float wear = 0.7 * smoothstep(0.66, 0.84, clouds(vAt * vec3(0.5, 1.6, 0.5)) * 0.75 + noise3(vAt * vec3(1.2, 14.0, 1.2)) * 0.25 + (over - 1.0) * 0.12);
    vec3 painted = tint * tint * vec3(0.62, 0.66, 0.8) * (0.62 + 0.38 * over) + tint * 0.1;
    picture *= 1.25;
    vec3 c = mix(bare, mix(painted, picture * gain, wear * 0.85), vPaint);
    c *= 0.9 + 0.2 * clouds(vAt * 0.22);
    // Seams fade out before they are too fine for the screen, or they would shimmer.
    // The seam between one plank and the next, and the shade of each plank.
    float planks = vMapUv.y * 4.6 / 0.42;
    float seam = smoothstep(0.86, 0.97, abs(fract(planks) - 0.5) * 2.0) * (1.0 - smoothstep(0.12, 0.45, fwidth(planks)));
    c *= (1.0 - 0.62 * seam) * (0.8 + 0.4 * hash3(vec3(floor(planks), floor(vMapUv.x * 0.8 + hash3(vec3(floor(planks), 1.0, 2.0)) * 4.0), 5.0)));
    rise = plankRise(planks, vMapUv.x * 4.6, 0.42, 1.0 - smoothstep(0.12, 0.45, fwidth(planks)));
    glaze = vPaint * (1.0 - wear);
    c = mix(c, vec3(0.16, 0.13, 0.11), rise.z * 0.8);
    float run = smoothstep(0.52, 0.82, noise3(vec3(vAt.x * 2.6, vAt.y * 0.3, vAt.z * 2.6)));
    c *= 1.0 - 0.1 * run;
    float wet = 1.0 - smoothstep(0.15, 0.6, vAt.y + (clouds(vAt * vec3(0.9, 0.5, 0.9)) - 0.5) * 0.6);
    c = mix(c, vec3(0.022, 0.028, 0.016) * (0.6 + 0.5 * over), wet * 0.7);
    wetness = wet;`,
  deck: /* glsl */ `
    // Evened out as the hull is, to the colour of scrubbed boards.
    picture = mix(picture, vec3(0.44, 0.27, 0.135) * (0.7 + 0.3 * over), 0.75);
    vec3 c = picture * gain * tint;
    c *= 0.92 + 0.22 * clouds(vAt * vec3(0.28, 0.28, 0.5));
    float planks = vMapUv.y * 3.2 / 0.34;
    float seam = smoothstep(0.84, 0.96, abs(fract(planks) - 0.5) * 2.0) * (1.0 - smoothstep(0.12, 0.45, fwidth(planks)));
    c *= (1.0 - 0.6 * seam) * (0.8 + 0.4 * hash3(vec3(floor(planks), floor(vMapUv.x * 0.6 + hash3(vec3(floor(planks), 1.0, 2.0)) * 4.0), 5.0)));
    c *= vec3(1.12, 1.0, 0.82);
    rise = plankRise(planks, vMapUv.x * 3.2, 0.34, 1.0 - smoothstep(0.12, 0.45, fwidth(planks)));
    c = mix(c, vec3(0.16, 0.13, 0.11), rise.z * 0.8);
    float damp = smoothstep(0.56, 0.7, clouds(vAt * 0.35 + 9.0));
    c *= 1.0 - 0.08 * damp;
    wetness = damp * 0.2;`,
  timber: /* glsl */ `
    float wear = 0.6 * smoothstep(0.68, 0.88, clouds(vAt * 1.3) + (over - 1.0) * 0.1);
    vec3 c = mix(picture * gain * tint, mix((tint * tint * 0.66 + tint * 0.1) * (0.62 + 0.38 * over), picture * gain, wear * 0.8), vPaint);
    glaze = mix(0.45, 1.0, vPaint) * (1.0 - wear);
    c *= 0.92 + 0.18 * clouds(vAt * 0.8);`,
  cloth: /* glsl */ `
    vec3 c = mix(vec3(0.86, 0.68, 0.44), tint * tint * 0.7 + tint * 0.12, vPaint) * (0.55 + 0.45 * over);
    // A sail is sewn from upright cloths, each a little different, with a double seam between them.
    float cloths = vAt.x / 0.95;
    float shadeOf = hash3(vec3(floor(cloths), 3.0, 7.0));
    float edge = abs(fract(cloths) - 0.5) * 2.0;
    c *= mix(1.0, (0.86 + 0.18 * shadeOf) * (1.0 - 0.3 * smoothstep(0.86, 0.93, edge) * (1.0 - smoothstep(0.15, 0.6, fwidth(cloths)))), 1.0 - vPaint);
    // Each cloth bellies a little between its seams.
    rise.x = (fract(cloths) - 0.5) * 1.1 * (1.0 - vPaint) * (1.0 - smoothstep(0.15, 0.6, fwidth(cloths)));
    float stain = smoothstep(0.45, 0.75, clouds(vAt * vec3(0.3, 0.16, 0.3)));
    c = mix(c, c * vec3(0.72, 0.62, 0.48), stain * 0.18);`,
};

/** One picture of a texture: `diff` its colour, `nor_gl` which way its bumps face, `rough` how dull it is, `metal` where it is metal. */
function picture(file: string, which: 'diff' | 'nor_gl' | 'rough' | 'metal'): THREE.Texture {
  const t = new THREE.TextureLoader().load(new URL(`./textures/${file}_${which}.jpg`, import.meta.url).href);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (which === 'diff') t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** `maps` is whether it has bumps, and dull and shiny places, or is flat and equally dull all over. */
function surface(sort: keyof typeof SURFACES, sky: THREE.Texture, maps: boolean): THREE.MeshStandardMaterial {
  const { file, mean, gain } = SURFACES[sort];
  const m = new THREE.MeshStandardMaterial({ map: picture(file, 'diff'), ...(maps ? { normalMap: picture(file, 'nor_gl'), roughnessMap: picture(file, 'rough') } : { roughness: 0.9 }), vertexColors: true, side: THREE.DoubleSide, envMap: sky, envMapIntensity: maps ? 0.8 : 0.18 });
  m.normalScale.setScalar(sort === 'cloth' ? 0.6 : 2);
  m.onBeforeCompile = (s) => {
    s.vertexShader = `attribute float paint; varying float vPaint; varying vec3 vAt;\n${s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint; vAt = position;')}`;
    s.fragmentShader = `varying float vPaint; varying vec3 vAt;\n${NOISE}\n${s.fragmentShader}`
      .replace('#include <map_fragment>', /* glsl */ `
        float wetness = 0.0, glaze = 0.0;
        vec3 rise = vec3(0.0);
        vec3 tint = vColor.rgb;
        const float gain = ${gain.toFixed(3)};
        // The same picture again, larger, breaks up the repeats.
        vec3 picture = texture2D(map, vMapUv).rgb * (0.6 + 0.4 * dot(texture2D(map, vMapUv * 0.29).rgb, vec3(0.3, 0.6, 0.1)) / ${mean.toFixed(3)});
        ${sort === 'timber' ? `picture = mix(vec3(0.6 * ${mean.toFixed(3)} + 0.4 * dot(picture, vec3(0.3, 0.6, 0.1))) * vec3(1.75, 0.9, 0.4), picture, 0.12);` : ''}
        float over = min(dot(picture, vec3(0.3, 0.6, 0.1)) / ${mean.toFixed(3)}, 2.2);
        {
          ${COLOURS[sort]}
          diffuseColor.rgb = c;
        }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        #ifdef USE_NORMALMAP
          // Paint and varnish are smoother than bare wood, a nail is worn smooth, and water is smoothest of all.
          roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, glaze);
          roughnessFactor = mix(roughnessFactor, 0.4, rise.z);
        #endif
        roughnessFactor = mix(roughnessFactor, 0.22, wetness);`)
      .replace('#include <metalnessmap_fragment>', /* glsl */ `#include <metalnessmap_fragment>
        #ifdef USE_NORMALMAP
          metalnessFactor = max(metalnessFactor, rise.z * 0.85);
        #endif`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        #ifdef USE_NORMALMAP
          normal = normalize(normal + tbn[0] * rise.x * 0.8 + tbn[1] * rise.y * 0.9);
        #endif`)
      // The light of the whole sky is already in the scene, so only its reflection is wanted from here.
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\niblIrradiance *= 0.22;')
      .replace('#include <opaque_fragment>', `${sort === 'cloth' ? '#if NUM_DIR_LIGHTS > 0\noutgoingLight += diffuseColor.rgb * vec3(1.0, 0.86, 0.62) * directionalLights[0].color * max(0.0, -dot(normal, directionalLights[0].direction)) * 0.24;\n#endif\n' : ''}#include <opaque_fragment>`);
  };
  // Each sort has a shader of its own, and three.js would otherwise take them for one.
  m.customProgramCacheKey = () => `galleass-${sort}-${maps}`;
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

/** Worn iron plate. Its picture is dark, and is brought up so that the colour of each piece shows as it is. */
function metal(sky: THREE.Texture): THREE.MeshStandardMaterial {
  const file = 'metal_plate_02';
  const m = new THREE.MeshStandardMaterial({ map: picture(file, 'diff'), normalMap: picture(file, 'nor_gl'), roughnessMap: picture(file, 'rough'), metalnessMap: picture(file, 'metal'), metalness: 0.9, roughness: 0.75, vertexColors: true, side: THREE.DoubleSide, envMap: sky, envMapIntensity: 1.3 });
  m.color.setScalar(8);
  m.normalScale.setScalar(1.4);
  return m;
}

export type Look = Record<Sort, THREE.Material>;

/** Everything she can be made of in this style, under one light. */
export function realisticLook(renderer: THREE.WebGLRenderer, light: Light, maps: boolean): Look {
  const sky = skyIn(renderer, light);
  return {
    hull: surface('hull', sky, maps),
    deck: surface('deck', sky, maps),
    timber: surface('timber', sky, maps),
    cloth: surface('cloth', sky, maps),
    metal: maps ? metal(sky) : new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.5, envMap: sky, envMapIntensity: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: '#2b2a22', metalness: 0.3, roughness: 0.12, envMap: sky, envMapIntensity: 1.6 }),
  };
}

/**
 * Which ways a picture's right and up point on a face, as directions on the ship. The bumps in a
 * normal map are read against these, and three.js turns them with the ship into the world, so a
 * bump is lit from the side the sun is really on whichever way she heads.
 */
function directions(at: THREE.Vector3[], uv: THREE.Vector2[]): [THREE.Vector3, THREE.Vector3] {
  const [a, b] = [at[1].clone().sub(at[0]), at[2].clone().sub(at[0])];
  const [p, q] = [uv[1].clone().sub(uv[0]), uv[2].clone().sub(uv[0])];
  const area = Math.sign(p.x * q.y - q.x * p.y) || 1;
  return [a.clone().multiplyScalar(q.y * area).addScaledVector(b, -p.y * area), b.clone().multiplyScalar(p.x * area).addScaledVector(a, -q.x * area)];
}

const bright = (c: THREE.Color) => 0.3 * c.r + 0.6 * c.g + 0.1 * c.b;

/** The same ship made of these things: one mesh for each, however many pieces she was built from. */
export function realistic(ship: THREE.Group, look: Look): THREE.Group {
  const parts = Object.fromEntries(Object.keys(look).map((sort) => [sort, { position: [], normal: [], color: [], paint: [], uv: [], tangent: [] }])) as unknown as Record<Sort, Record<'position' | 'normal' | 'color' | 'paint' | 'uv' | 'tangent', number[]>>;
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
      const sort: Sort = m.material === GLOW ? 'glass' : m.userData.cloth || name === ROPE ? 'cloth' : METALS.includes(name) || m.userData.metal ? 'metal' : sheer ? (deck ? 'deck' : 'hull') : 'timber';
      const painted = sort === 'cloth' ? m.userData.cloth !== 'sail' : PAINTS.includes(name);
      const kind = sort === 'metal' || sort === 'glass' ? null : SURFACES[sort];
      const shown = sort === 'metal' ? colour.clone().multiplyScalar(m.userData.metal ? 1 : name === METALS[0] ? 3.5 : 1.1) : painted ? colour : new THREE.Color().setScalar(kind ? Math.min(1.7, Math.max(0.12, bright(colour) / bright(new THREE.Color(kind.bare)))) : 1);
      // The grain runs the long way of each piece. Along her sides it follows the sheer.
      const facing = [flat.x, flat.y, flat.z].map(Math.abs);
      const out = facing.indexOf(Math.max(...facing));
      const [u, v] = [0, 1, 2].filter((axis) => axis !== out).sort((a, b) => size[b] - size[a]);
      const part = parts[sort];
      const tile = kind?.tile ?? (m.userData.metal ? 3 : 0.9);
      const uv = corner.map((p) => {
        if (sheer) return new THREE.Vector2(...((deck ? [p.x / tile, p.z / tile] : [(p.x - Math.abs(p.z)) / tile, (Math.abs(flat.z) < 0.3 ? p.y : p.y - sheer(p.x)) / tile]) as [number, number]));
        return new THREE.Vector2(p.getComponent(u) / tile, p.getComponent(v) / tile);
      });
      const placed = corner.map((p) => p.clone().applyMatrix4(m.matrixWorld));
      const [right, up] = directions(placed, uv);
      placed.forEach((p, k) => {
        const n = new THREE.Vector3().fromBufferAttribute(normal, i + k).applyMatrix3(turn).normalize();
        const t = right.clone().addScaledVector(n, -right.dot(n)).normalize();
        part.uv.push(uv[k].x, uv[k].y);
        part.normal.push(n.x, n.y, n.z);
        part.tangent.push(t.x, t.y, t.z, n.clone().cross(t).dot(up) < 0 ? -1 : 1);
        part.position.push(p.x, p.y, p.z);
        part.color.push(shown.r, shown.g, shown.b);
        part.paint.push(painted ? 1 : 0);
      });
    }
  });
  for (const sort of Object.keys(parts) as Sort[]) {
    const g = new THREE.BufferGeometry();
    for (const [name, wide] of [['position', 3], ['normal', 3], ['color', 3], ['paint', 1], ['uv', 2], ['tangent', 4]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(parts[sort][name], wide));
    const mesh = new THREE.Mesh(g, look[sort]);
    mesh.castShadow = mesh.receiveShadow = true;
    done.add(mesh);
  }
  return done;
}
