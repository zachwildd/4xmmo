import * as THREE from 'three';
import { NIGHT } from './parts.ts';

// What ships are made of in the realistic style. There is one master material, `ShipMaterial`,
// which holds the whole of the shader, and each surface is a child of it: a row of numbers in
// `SURFACES` saying how much of each thing the master can do. A new surface is a new row. What is
// changed in the master is changed in every child, and what is in `SHARED` is one value they all read.
//
// three.js has no such pair of its own: `clone()` makes a copy that no longer follows the first.

/** One child: which textures it has, and how much of what the master does. Whatever is left out is 0. */
interface Surface {
  /** Its pictures in textures/, and how many metres one of them covers. */
  file: string;
  tile: number;
  /** How bright the colour picture is on the whole. */
  mean: number;
  /** What the picture is multiplied by. */
  gain: [number, number, number];
  /** A colour its blotches are evened out to, and by how much. */
  even?: [number, number, number];
  evenBy?: number;
  /** How wide its planks are, in metres. */
  planks?: number;
  /** How far paint is worn through to the wood. */
  wear?: number;
  /** How shiny it is where it is not painted. Paint is always shiny. */
  varnish?: number;
  /** How much the shade differs from place to place. */
  mottle?: number;
  /** How dark the streaks are that run down it. */
  streaks?: number;
  /** How dark it is where the sea wets it. */
  waterline?: number;
  /** 1 if it is sewn from upright cloths, and the sun shines through it. */
  sewn?: number;
  /** 1 if it is lit from inside at night. */
  glow?: number;
  /** How strong its bumps are, how much of a metal it is, and how dull. */
  bumps: number;
  metalness?: number;
  roughness?: number;
  /** The files have a picture of where it is metal. */
  metalPicture?: boolean;
}

export const SURFACES = {
  hull: { file: 'weathered_brown_planks', tile: 4.6, mean: 0.055, gain: [0.87, 0.76, 0.66], even: [0.112, 0.05, 0.02], evenBy: 0.8, planks: 0.42, wear: 0.7, mottle: 0.2, streaks: 0.1, waterline: 0.7, bumps: 2 },
  deck: { file: 'brown_planks_09', tile: 3.2, mean: 0.29, gain: [0.9, 0.8, 0.66], even: [0.44, 0.27, 0.135], evenBy: 0.75, planks: 0.34, mottle: 0.2, bumps: 2 },
  /** Masts, yards, and whatever stands on a deck. */
  timber: { file: 'wood_table_worn', tile: 2.4, mean: 0.026, gain: [1.7, 1.7, 1.7], even: [0.0455, 0.0234, 0.0104], evenBy: 0.88, wear: 0.6, varnish: 0.45, mottle: 0.18, bumps: 2 },
  cloth: { file: 'hessian_380', tile: 1.6, mean: 0.33, gain: [1, 1, 1], sewn: 1, bumps: 0.6 },
  /** Bare metal: guns, bands, a ram. */
  metal: { file: 'metal_plate_02', tile: 0.9, mean: 0.1, gain: [8, 8, 8], bumps: 1.4, metalness: 0.9, roughness: 0.75, metalPicture: true },
  /** Painted steel, as the destroyer is made of. */
  steel: { file: 'metal_plate_02', tile: 3, mean: 0.1, gain: [7, 7, 7], mottle: 0.12, streaks: 0.1, waterline: 0.5, bumps: 0.8, metalness: 0.25, roughness: 0.8, metalPicture: true },
  glass: { file: 'metal_plate_02', tile: 3, mean: 0.1, gain: [8, 8, 8], glow: 1, bumps: 0.1, metalness: 0.3, roughness: 0.2, metalPicture: true },
} satisfies Record<string, Surface>;

export type Sort = keyof typeof SURFACES;
export type ShipMaterials = Record<Sort, THREE.Material>;

/** What every child reads from the one place. */
const SHARED = { night: NIGHT };

/** The numbers of a child the shader reads, and what they are where its row leaves them out. */
const NUMBERS = { tile: 1, mean: 1, evenBy: 0, planks: 0, wear: 0, varnish: 0, mottle: 0, streaks: 0, waterline: 0, sewn: 0, glow: 0 };

const DECLARED = /* glsl */ `
  uniform float ${Object.keys(NUMBERS).join(', ')}, night;
  uniform vec3 gain, even;
  varying float vPaint;
  varying vec3 vAt;
  float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float clouds(vec3 p) { return noise3(p) * 0.55 + noise3(p * 2.7) * 0.3 + noise3(p * 6.1) * 0.15; }
  float light(vec3 c) { return dot(c, vec3(0.3, 0.6, 0.1)); }`;

/**
 * The colour of a surface at a place on a ship, and what the steps after it need: how wet it is,
 * how shiny, and `rise`, which way its planks and nails tilt (along the grain, across it) and how
 * much of a nail is here. `vAt` is in metres from the middle of her at the water. Seams and nails
 * fade out before they are too fine for the screen, or they would shimmer.
 */
const COLOUR = /* glsl */ `
  float wetness = 0.0, glaze = 0.0;
  vec3 rise = vec3(0.0);
  {
    vec3 tint = vColor.rgb;
    // The same picture again, larger, breaks up the repeats.
    vec3 picture = texture2D(map, vMapUv).rgb * (0.6 + 0.4 * light(texture2D(map, vMapUv * 0.29).rgb) / mean);
    float over = min(light(picture) / mean, 2.2);
    picture = mix(picture, even * (0.6 + 0.4 * over), evenBy);

    float worn = wear * smoothstep(0.67, 0.86, clouds(vAt * vec3(0.5, 1.6, 0.5)) * 0.75 + noise3(vAt * vec3(1.2, 14.0, 1.2)) * 0.25 + (over - 1.0) * 0.1);
    vec3 painted = pow(tint, vec3(1.2)) * 0.72 * (0.62 + 0.38 * over);
    vec3 c = mix(picture * gain * tint, mix(painted, picture * gain, worn), vPaint);
    glaze = mix(varnish, 1.0, vPaint) * (1.0 - worn);
    c *= 1.0 - mottle * 0.5 + mottle * clouds(vAt * 0.3);

    if (planks > 0.0) {
      float n = vMapUv.y * tile / planks, along = vMapUv.x * tile;
      float e = (fract(n) - 0.5) * 2.0;
      float fine = 1.0 - smoothstep(0.12, 0.45, fwidth(n));
      float length_ = floor(along / 5.0 + hash3(vec3(floor(n), 1.0, 2.0)) * 4.0);
      c *= (1.0 - 0.6 * smoothstep(0.85, 0.97, abs(e)) * fine) * (0.8 + 0.4 * hash3(vec3(floor(n), length_, 5.0)));
      vec2 d = vec2((fract(along / 0.9) - 0.5) * 0.9, (abs(e) - 0.5) * planks * 0.5) / 0.04;
      float nail = (1.0 - smoothstep(0.75, 1.0, length(d))) * (1.0 - smoothstep(0.02, 0.07, fwidth(along)));
      rise = vec3(d.x * nail, sign(e) * (smoothstep(0.66, 0.97, abs(e)) * fine + d.y * nail), nail);
      c = mix(c, vec3(0.16, 0.13, 0.11), nail * 0.8);
    }

    if (sewn > 0.0) {
      // A sail is sewn from cloths, each a little different, with a double seam between them, and bellies a little between its seams. A flag is one piece.
      float n = vMapUv.x * tile / 0.95;
      float fine = (1.0 - smoothstep(0.15, 0.6, fwidth(n))) * (1.0 - vPaint);
      float seam = smoothstep(0.86, 0.93, abs(fract(n) - 0.5) * 2.0);
      c = tint * mix(vec3(1.06, 0.92, 0.79), vec3(0.85), vPaint) * (0.55 + 0.45 * over);
      c *= mix(1.0, (0.86 + 0.18 * hash3(vec3(floor(n), 3.0, 7.0))) * (1.0 - 0.3 * seam * fine), 1.0 - vPaint);
      rise.x = (fract(n) - 0.5) * 1.1 * fine;
      glaze = 0.0;
    }

    c *= 1.0 - streaks * smoothstep(0.52, 0.82, noise3(vec3(vAt.x * 2.6, vAt.y * 0.3, vAt.z * 2.6)));
    if (waterline > 0.0) {
      wetness = 1.0 - smoothstep(0.15, 0.6, vAt.y + (clouds(vAt * vec3(0.9, 0.5, 0.9)) - 0.5) * 0.6);
      c = mix(c, vec3(0.022, 0.028, 0.016) * (0.6 + 0.5 * over), wetness * waterline);
    }
    diffuseColor.rgb = c;
  }`;

/** Each step of three.js's own shader that the master adds to, and what goes after it. */
const AFTER: Record<string, string> = {
  roughnessmap_fragment: /* glsl */ `
    #ifdef USE_NORMALMAP
      // Paint and varnish are smoother than bare wood, a nail is worn smooth, and water is smoothest of all.
      roughnessFactor = mix(mix(roughnessFactor, roughnessFactor * 0.55, glaze), 0.4, rise.z);
    #endif
    roughnessFactor = mix(roughnessFactor, 0.22, wetness);`,
  metalnessmap_fragment: /* glsl */ `
    #ifdef USE_NORMALMAP
      metalnessFactor = max(metalnessFactor, rise.z * 0.85);
    #endif`,
  normal_fragment_maps: /* glsl */ `
    #ifdef USE_NORMALMAP
      normal = normalize(normal + tbn[0] * rise.x * 0.8 + tbn[1] * rise.y * 0.9);
    #endif`,
  // The light of the whole sky is already in the scene, so only its reflection is wanted from here, and less of that at night.
  lights_fragment_maps: /* glsl */ `
    iblIrradiance *= 0.22 * (1.0 - 0.8 * min(night, 1.0));
    radiance *= 1.0 - 0.8 * min(night, 1.0);`,
};

/** The master. */
class ShipMaterial extends THREE.MeshStandardMaterial {
  /** `maps` is whether it has bumps, and dull and shiny places, or is flat and equally dull all over. */
  constructor(row: Surface, maps: boolean) {
    super({
      map: picture(row.file, 'diff'),
      ...(maps ? { normalMap: picture(row.file, 'nor_gl'), roughnessMap: picture(row.file, 'rough'), roughness: row.roughness ?? 1 } : { roughness: 0.9 }),
      ...(maps && row.metalPicture ? { metalnessMap: picture(row.file, 'metal') } : {}),
      metalness: row.metalness ?? 0,
      vertexColors: true,
      side: THREE.DoubleSide,
      envMap: sky(),
      envMapIntensity: maps ? 0.8 : 0.18,
    });
    this.normalScale.setScalar(row.bumps);
    const own = Object.fromEntries(Object.entries(NUMBERS).map(([name, otherwise]) => [name, { value: row[name as keyof typeof NUMBERS] ?? otherwise }]));
    const colours = { gain: { value: new THREE.Vector3(...row.gain) }, even: { value: new THREE.Vector3(...(row.even ?? [0, 0, 0])) } };
    this.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, own, colours, SHARED);
      // The game stretches one sail to the size of each, so places on it are measured after that.
      s.vertexShader = `attribute float paint; varying float vPaint; varying vec3 vAt;\n${s.vertexShader.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vPaint = paint;
        vAt = position;
        #ifdef USE_INSTANCING
          vec3 big = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vAt *= big;
          vMapUv *= big.zy;
          #ifdef USE_NORMALMAP
            vNormalMapUv *= big.zy;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv *= big.zy;
          #endif
          #ifdef USE_METALNESSMAP
            vMetalnessMapUv *= big.zy;
          #endif
        #endif`)}`;
      let f = s.fragmentShader.replace('#include <map_fragment>', COLOUR).replace('#include <color_fragment>', '');
      for (const [step, more] of Object.entries(AFTER)) f = f.replace(`#include <${step}>`, `#include <${step}>${more}`);
      s.fragmentShader = `${DECLARED}\n${f.replace('#include <opaque_fragment>', /* glsl */ `
        #if NUM_DIR_LIGHTS > 0
          outgoingLight += sewn * diffuseColor.rgb * vec3(1.0, 0.86, 0.62) * directionalLights[0].color * max(0.0, -dot(normal, directionalLights[0].direction)) * 0.24;
        #endif
        outgoingLight += vec3(1.0, 0.77, 0.37) * glow * night;
        #include <opaque_fragment>`)}`;
    };
  }

  /** One name for the shader of every child, so that three.js compiles it once and not once for each. */
  customProgramCacheKey(): string {
    return 'ship';
  }
}

// ---------- the pictures ----------

const loading = new THREE.LoadingManager();
let loaded = false;
loading.onLoad = () => { loaded = true; };
const pictures = new Map<string, THREE.Texture>();

/** One picture of a texture: `diff` its colour, `nor_gl` which way its bumps face, `rough` how dull it is, `metal` where it is metal. */
function picture(file: string, which: 'diff' | 'nor_gl' | 'rough' | 'metal'): THREE.Texture {
  const name = `${file}_${which}`;
  let t = pictures.get(name);
  if (t) return t;
  t = new THREE.TextureLoader(loading).load(new URL(`./textures/${name}.jpg`, import.meta.url).href);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (which === 'diff') t.colorSpace = THREE.SRGBColorSpace;
  pictures.set(name, t);
  return t;
}

let reflected: THREE.Texture | null = null;
/** The sky as something shiny shows it: pale at the horizon, blue overhead and dark below. It is greyer than the sky itself, or everything that shines turns blue. */
function sky(): THREE.Texture {
  if (reflected) return reflected;
  const [wide, high] = [256, 128];
  const [below, low, top] = ['#16364d', '#a9c4cc', '#3a83b0'].map((c) => new THREE.Color(c));
  const data = new Uint8Array(wide * high * 4);
  for (let y = 0; y < high; y++) {
    const up = Math.sin(((y + 0.5) / high - 0.5) * Math.PI);
    const c = (up < -0.02 ? below : low.clone().lerp(top, Math.min(1, up * 1.6) * 0.45)).getHex();
    for (let x = 0; x < wide; x++) data.set([c >> 16, (c >> 8) & 255, c & 255, 255], (y * wide + x) * 4);
  }
  reflected = new THREE.DataTexture(data, wide, high);
  reflected.mapping = THREE.EquirectangularReflectionMapping;
  reflected.colorSpace = THREE.SRGBColorSpace;
  reflected.magFilter = reflected.minFilter = THREE.LinearFilter;
  reflected.needsUpdate = true;
  return reflected;
}

// ---------- the children ----------

const made = new Map<boolean, ShipMaterials>();

/** Every child of the master, made when first asked for. */
export function shipMaterials(maps = true): ShipMaterials {
  let all = made.get(maps);
  if (!all) made.set(maps, (all = Object.fromEntries(Object.entries(SURFACES).map(([sort, row]) => [sort, new ShipMaterial(row, maps)])) as Record<string, THREE.Material> as ShipMaterials));
  return all;
}

/** Have the pictures come? The first time this is asked it sends for them. Until they have, a ship made of these would be black. */
export function shipMaterialsReady(): boolean {
  shipMaterials();
  return loaded;
}
