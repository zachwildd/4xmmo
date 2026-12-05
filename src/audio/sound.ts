import type { GameEvent, Player } from '../sim/game.ts';
import { ITEMS } from '../sim/items.ts';
import { speed as speedOf } from '../sim/components/motion.ts';
import { nearIsland } from '../sim/islands.ts';
import { isAboard, isSwimming } from '../sim/components/place.ts';

// Sound effects. Everything is made in code with Web Audio: short tones and
// filtered noise, light and a little toy-like to suit the art. Nothing here
// affects play: it listens to the same events the particle effects do.
//
// To use a recording instead of a synthesised sound, put the file under
// public/sounds/ and list it in SAMPLES. Several files for one sound are
// picked from at random.

export type SoundId =
  | 'cannon' | 'splash' | 'hit' | 'thud' | 'sunk'
  | 'swing' | 'punch' | 'gunshot' | 'bow' | 'tick' | 'creatureDie' | 'hurt' | 'death'
  | 'toss' | 'explosion'
  | 'pickup' | 'noRoom' | 'docked' | 'castOff' | 'refused'
  | 'hammer' | 'built' | 'demolished' | 'sail'
  | 'click' | 'place' | 'error' | 'open';

/** Recordings that replace the synthesised sound of the same name, e.g. { cannon: ['/sounds/cannon1.ogg', '/sounds/cannon2.ogg'] }. */
export const SAMPLES: Partial<Record<SoundId, string[]>> = {};

/** Where one sound is being made: the context, where to send it, when, and a pitch nudge so repeats differ. */
interface Voice {
  ac: BaseAudioContext;
  out: AudioNode;
  t: number;
  p: number;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ac: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(ac);
  if (!b) {
    b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ac, b);
  }
  return b;
}

/** A note that slides from f0 to f1 and dies away. */
function tone(v: Voice, type: OscillatorType, f0: number, f1: number, dur: number, peak: number, delay = 0, attack = 0.005): void {
  const t = v.t + delay;
  const o = v.ac.createOscillator();
  const g = v.ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0 * v.p, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * v.p), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(v.out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** A burst of noise through a filter that sweeps from f0 to f1. */
function noise(v: Voice, filter: BiquadFilterType, f0: number, f1: number, q: number, dur: number, peak: number, delay = 0, attack = 0.005): void {
  const t = v.t + delay;
  const src = v.ac.createBufferSource();
  const f = v.ac.createBiquadFilter();
  const g = v.ac.createGain();
  src.buffer = noiseBuffer(v.ac);
  src.loop = true;
  f.type = filter;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0 * v.p, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * v.p), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(v.out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.02);
}

/** A knock on wood. */
function knock(v: Voice, pitch: number, peak: number, delay = 0): void {
  tone(v, 'triangle', pitch, pitch * 0.5, 0.07, peak, delay, 0.002);
  noise(v, 'bandpass', 900, 600, 2, 0.04, peak * 0.5, delay, 0.002);
}

interface Def {
  make: (v: Voice) => void;
  /** Metres at which it can no longer be heard; 0 for sounds that are not anywhere (interface, your own doings). */
  reach: number;
  bus: 'effects' | 'interface';
  /** Seconds it lasts, for the self-test. */
  length: number;
}

const DEFS: Record<SoundId, Def> = {
  // A soft "poomf": a thump with a puff of air, not a crack.
  cannon: { reach: 500, bus: 'effects', length: 0.5, make: (v) => { tone(v, 'sine', 150, 45, 0.3, 0.5); noise(v, 'lowpass', 900, 120, 0.7, 0.45, 0.5); noise(v, 'highpass', 2000, 2000, 0.7, 0.03, 0.2); } },
  splash: { reach: 300, bus: 'effects', length: 0.4, make: (v) => { noise(v, 'bandpass', 500, 1800, 1, 0.35, 0.8, 0, 0.03); tone(v, 'sine', 500, 900, 0.08, 0.12, 0.02); } },
  hit: { reach: 400, bus: 'effects', length: 0.2, make: (v) => { noise(v, 'bandpass', 1200, 300, 2, 0.12, 0.7); tone(v, 'triangle', 220, 90, 0.12, 0.5); } },
  thud: { reach: 300, bus: 'effects', length: 0.2, make: (v) => noise(v, 'lowpass', 400, 150, 0.7, 0.15, 2) },
  // Down she goes: a long sigh of water and a string of bubbles.
  sunk: { reach: 500, bus: 'effects', length: 1.8, make: (v) => { noise(v, 'lowpass', 600, 80, 0.7, 1.6, 1, 0, 0.2); for (let i = 0; i < 7; i++) tone(v, 'sine', 300 + i * 50, 500 + i * 70, 0.07, 0.18, 0.25 + i * 0.17); } },
  swing: { reach: 25, bus: 'effects', length: 0.2, make: (v) => noise(v, 'bandpass', 600, 2400, 1.5, 0.14, 0.8, 0, 0.04) },
  // A pop and a puff: a toy pistol, not a rifle.
  gunshot: { reach: 120, bus: 'effects', length: 0.25, make: (v) => { noise(v, 'bandpass', 1800, 500, 1, 0.16, 0.6, 0, 0.002); tone(v, 'sine', 240, 80, 0.1, 0.5, 0, 0.002); } },
  // An arm going over: a shorter, lower whoosh than a swing.
  toss: { reach: 25, bus: 'effects', length: 0.2, make: (v) => noise(v, 'bandpass', 400, 1100, 1.2, 0.18, 0.6, 0, 0.06) },
  // A grenade: a sharp crack over a short boom. Smaller than a cannon, and heard less far.
  explosion: { reach: 250, bus: 'effects', length: 0.5, make: (v) => { noise(v, 'highpass', 1800, 1800, 0.7, 0.04, 0.5, 0, 0.002); tone(v, 'sine', 110, 40, 0.35, 0.6, 0, 0.003); noise(v, 'lowpass', 1200, 150, 0.7, 0.4, 0.6); } },
  bow: { reach: 40, bus: 'effects', length: 0.25, make: (v) => { tone(v, 'triangle', 330, 290, 0.2, 0.3, 0, 0.002); noise(v, 'bandpass', 1500, 3000, 2, 0.08, 0.12, 0, 0.02); } },
  tick: { reach: 40, bus: 'effects', length: 0.06, make: (v) => noise(v, 'bandpass', 1400, 700, 2, 0.04, 1.2, 0, 0.002) },
  punch: { reach: 30, bus: 'effects', length: 0.12, make: (v) => { tone(v, 'sine', 180, 70, 0.09, 0.5, 0, 0.002); noise(v, 'highpass', 1500, 1500, 0.7, 0.03, 0.2); } },
  creatureDie: { reach: 30, bus: 'effects', length: 0.3, make: (v) => { tone(v, 'triangle', 520, 130, 0.28, 0.35); tone(v, 'square', 260, 65, 0.28, 0.08); } },
  hurt: { reach: 30, bus: 'effects', length: 0.25, make: (v) => { tone(v, 'sawtooth', 200, 90, 0.2, 0.25); noise(v, 'lowpass', 500, 300, 0.7, 0.1, 0.3); } },
  death: { reach: 40, bus: 'effects', length: 0.9, make: (v) => [392, 311, 196].forEach((f, i) => tone(v, 'triangle', f, f, 0.32, 0.35, i * 0.2, 0.01)) },
  pickup: { reach: 0, bus: 'effects', length: 0.25, make: (v) => { tone(v, 'triangle', 660, 660, 0.08, 0.28); tone(v, 'triangle', 990, 990, 0.14, 0.28, 0.07); } },
  noRoom: { reach: 0, bus: 'effects', length: 0.3, make: (v) => { tone(v, 'triangle', 220, 220, 0.09, 0.3); tone(v, 'triangle', 196, 196, 0.12, 0.3, 0.12); } },
  docked: { reach: 0, bus: 'effects', length: 0.35, make: (v) => { knock(v, 300, 0.6); knock(v, 240, 0.5, 0.16); } },
  // A ship's bell, small.
  castOff: { reach: 0, bus: 'effects', length: 0.7, make: (v) => { tone(v, 'sine', 880, 880, 0.6, 0.22, 0, 0.002); tone(v, 'sine', 1320, 1320, 0.4, 0.1, 0, 0.002); } },
  refused: { reach: 0, bus: 'effects', length: 0.35, make: (v) => { tone(v, 'square', 160, 160, 0.11, 0.2); tone(v, 'square', 150, 150, 0.14, 0.2, 0.15); } },
  hammer: { reach: 80, bus: 'effects', length: 0.1, make: (v) => knock(v, 380, 0.45) },
  built: { reach: 150, bus: 'effects', length: 0.6, make: (v) => [523, 659, 784, 1047].forEach((f, i) => tone(v, 'triangle', f, f, 0.22, 0.28, i * 0.08, 0.01)) },
  demolished: { reach: 150, bus: 'effects', length: 0.5, make: (v) => { noise(v, 'lowpass', 800, 150, 0.7, 0.4, 0.5); tone(v, 'triangle', 392, 392, 0.14, 0.22); tone(v, 'triangle', 294, 294, 0.2, 0.22, 0.12); } },
  sail: { reach: 0, bus: 'effects', length: 0.35, make: (v) => noise(v, 'bandpass', 400, 900, 0.8, 0.3, 0.9, 0, 0.08) },
  click: { reach: 0, bus: 'interface', length: 0.05, make: (v) => tone(v, 'sine', 1200, 1200, 0.03, 0.15, 0, 0.002) },
  place: { reach: 0, bus: 'interface', length: 0.1, make: (v) => tone(v, 'triangle', 440, 660, 0.08, 0.25) },
  error: { reach: 0, bus: 'interface', length: 0.12, make: (v) => tone(v, 'square', 140, 140, 0.1, 0.18) },
  open: { reach: 0, bus: 'interface', length: 0.15, make: (v) => { knock(v, 260, 0.4); tone(v, 'sine', 520, 520, 0.1, 0.1, 0.04); } },
};

/** Which sound an event makes, and whether it happens at a place in the world. */
const EVENT_SOUND: Record<GameEvent['type'], SoundId> = {
  shoot: 'gunshot', 'shot-spent': 'tick',
  throw: 'toss', explode: 'explosion',
  fire: 'cannon', splash: 'splash', hit: 'hit', thud: 'thud', sunk: 'sunk',
  swing: 'swing', 'creature-hit': 'punch', 'creature-die': 'creatureDie', 'player-hit': 'hurt', 'player-die': 'death',
  docked: 'docked', 'cast-off': 'castOff', 'dock-refused': 'refused',
  supplied: 'hammer', built: 'built', demolished: 'demolished',
  pickup: 'pickup', 'no-room': 'noRoom',
};

/** No more than this many sounds at once; beyond it, new ones are dropped rather than piling up. */
const MAX_VOICES = 24;

export class Sound {
  muted = localStorage.getItem('sound') === 'off';
  private ac: AudioContext | null = null;
  private master!: GainNode;
  private buses!: Record<'effects' | 'interface' | 'ambience', GainNode>;
  private voices = 0;
  private samples = new Map<SoundId, AudioBuffer[]>();
  private sea!: GainNode;
  private wash!: GainNode;
  private surf!: GainNode;

  /** Browsers allow no sound until the player has clicked or pressed something. Call from every input; it only acts once. */
  unlock(): void {
    if (this.ac) {
      if (this.ac.state === 'suspended') void this.ac.resume();
      return;
    }
    const ac = (this.ac = new AudioContext());
    this.master = ac.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    // A limiter of sorts, so a broadside cannot clip.
    const squash = ac.createDynamicsCompressor();
    this.master.connect(squash).connect(ac.destination);
    const bus = (level: number) => {
      const g = ac.createGain();
      g.gain.value = level;
      g.connect(this.master);
      return g;
    };
    this.buses = { effects: bus(0.9), interface: bus(0.6), ambience: bus(1) };

    // Three beds of noise that are always running; `ambient` turns them up and down.
    const bed = (filter: BiquadFilterType, freq: number, q: number, swell: number) => {
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer(ac);
      src.loop = true;
      const f = ac.createBiquadFilter();
      f.type = filter;
      f.frequency.value = freq;
      f.Q.value = q;
      const breathe = ac.createGain();
      const level = ac.createGain();
      level.gain.value = 0;
      src.connect(f).connect(breathe).connect(level).connect(this.buses.ambience);
      if (swell > 0) {
        // Rises and falls slowly, like water does.
        const lfo = ac.createOscillator();
        const depth = ac.createGain();
        lfo.frequency.value = swell;
        depth.gain.value = 0.35;
        lfo.connect(depth).connect(breathe.gain);
        lfo.start();
      }
      src.start(0, Math.random());
      return level;
    };
    this.sea = bed('lowpass', 450, 0.5, 0.11);
    this.wash = bed('bandpass', 900, 0.6, 0);
    this.surf = bed('lowpass', 1600, 0.5, 0.19);

    for (const [id, urls] of Object.entries(SAMPLES) as [SoundId, string[]][]) {
      for (const url of urls) {
        fetch(url)
          .then((r) => r.arrayBuffer())
          .then((data) => ac.decodeAudioData(data))
          .then((buffer) => this.samples.set(id, [...(this.samples.get(id) ?? []), buffer]))
          .catch(() => console.warn(`sound: could not load ${url}; using the synthesised ${id}`));
      }
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('sound', this.muted ? 'off' : 'on');
    if (this.ac) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ac.currentTime, 0.05);
    return this.muted;
  }

  /**
   * Play a sound. With `at` and `ears` it comes from a place: quieter with
   * distance, to the left or right, and silent beyond its reach. You hear
   * about as far as you can see, no further.
   */
  play(id: SoundId, at?: { x: number; y: number }, ears?: { x: number; y: number }): void {
    const ac = this.ac;
    if (!ac || this.muted || ac.state !== 'running' || this.voices >= MAX_VOICES) return;
    const def = DEFS[id];
    let level = 1;
    let pan = 0;
    if (at && ears && def.reach > 0) {
      const dx = at.x - ears.x;
      const d = Math.hypot(dx, at.y - ears.y);
      if (d >= def.reach) return;
      level = (1 - d / def.reach) ** 1.5;
      pan = Math.max(-0.8, Math.min(0.8, dx / (def.reach * 0.3)));
    }
    const g = ac.createGain();
    g.gain.value = level;
    const p = ac.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.buses[def.bus]);
    const pitch = 1 + (Math.random() - 0.5) * 0.16;
    let length = def.length;
    const recorded = this.samples.get(id);
    if (recorded?.length) {
      const src = ac.createBufferSource();
      src.buffer = recorded[Math.floor(Math.random() * recorded.length)];
      src.playbackRate.value = pitch;
      src.connect(g);
      src.start();
      length = src.buffer.duration / pitch;
    } else def.make({ ac, out: g, t: ac.currentTime + 0.005, p: pitch });
    this.voices++;
    setTimeout(() => {
      this.voices--;
      p.disconnect();
    }, (length + 0.2) * 1000);
  }

  /** The sound of something that happened in the world. */
  event(e: GameEvent, ears: { x: number; y: number }): void {
    const id = e.type === 'shoot' && ITEMS[e.item].weapon?.style === 'bow' ? 'bow' : EVENT_SOUND[e.type];
    this.play(id, 'x' in e ? e : undefined, ears);
  }

  /** The sounds that are always there: open sea, the hull through the water, surf on a shore. Call every frame. */
  ambient(me: Player): void {
    const ac = this.ac;
    if (!ac) return;
    const c = me.person;
    const ashore = !isAboard(c) && !isSwimming(c);
    const speed = isAboard(c) ? speedOf(me.ship.motion) : 0;
    const shore = nearIsland(c.pos.x, c.pos.y, 15) ? 1 : nearIsland(c.pos.x, c.pos.y, 70) ? 0.45 : 0;
    // Well inland the sea is only a murmur.
    const inland = ashore && nearIsland(c.pos.x, c.pos.y, -35) ? 0.35 : 1;
    const set = (g: GainNode, v: number) => g.gain.setTargetAtTime(v, ac.currentTime, 0.4);
    set(this.sea, 0.07 * inland);
    set(this.wash, Math.min(1, speed / 10) * 0.09);
    set(this.surf, shore * 0.07 * inland);
  }
}

/**
 * Render every synthesised sound without playing it and report how loud each
 * is. For checking, by machine, that none is silent and none clips.
 */
export async function soundCheck(): Promise<string> {
  const lines: string[] = [];
  for (const id of Object.keys(DEFS) as SoundId[]) {
    const def = DEFS[id];
    const rate = 44100;
    const ac = new OfflineAudioContext(1, Math.ceil(rate * (def.length + 0.3)), rate);
    def.make({ ac, out: ac.destination, t: 0.01, p: 1 });
    const data = (await ac.startRendering()).getChannelData(0);
    let peak = 0;
    let sum = 0;
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      peak = Math.max(peak, a);
      sum += a * a;
      if (a > 0.003) last = i;
    }
    const bad = peak < 0.03 ? 'SILENT' : peak > 1 ? 'CLIPS' : !data.every(Number.isFinite) ? 'BROKEN' : 'ok';
    lines.push(`${bad.padEnd(6)} ${id.padEnd(11)} peak ${peak.toFixed(2)}  rms ${Math.sqrt(sum / data.length).toFixed(3)}  lasts ${(last / rate).toFixed(2)} s`);
  }
  return lines.join('\n');
}
