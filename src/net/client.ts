import type { Command } from '../sim/commands.ts';
import type { GameEvent, PlayerInput, World } from '../sim/game.ts';
import { harborsOf } from '../sim/components/pier.ts';
import type { Entity } from '../sim/entities.ts';
import type { Harbor } from '../sim/islands.ts';
import { between, decode, PROTOCOL_VERSION, SNAPSHOT_HZ } from './wire.ts';
import type { InputMessage, ServerMessage, Snapshot } from './wire.ts';

// The client's end of the connection. It sends what the player is doing and
// keeps the last two pictures of the world the server sent, so the game can be
// drawn smoothly between them. It never decides anything about the world.

const INTERVAL = 1000 / SNAPSHOT_HZ;

export class Connection {
  /** 'connecting' until the first picture arrives; 'closed' carries the reason. */
  status: 'connecting' | 'playing' | 'closed' = 'connecting';
  reason = '';
  /** What has happened since they were last taken, for effects and messages. */
  events: GameEvent[] = [];
  /** Which player in the world this client is, by id. Known once the first picture has arrived. */
  you = 0;
  /** Milliseconds between the last two pictures arriving: a rough health check. */
  gap = INTERVAL;
  private ws: WebSocket;
  private prev: Snapshot | null = null;
  private next: Snapshot | null = null;
  private arrived = 0;
  /** What is built, as last sent: it comes only when it has changed. */
  private buildings: Entity[] = [];
  private harbors: Harbor[] = harborsOf([]);
  private seq = 0;
  private sent = '';
  private sentAt = 0;

  constructor(url: string, token: string, name: string) {
    this.ws = new WebSocket(url);
    this.ws.onopen = () => this.ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token, name }));
    this.ws.onmessage = (ev) => this.receive(JSON.parse(String(ev.data)) as ServerMessage);
    this.ws.onclose = () => {
      if (this.status !== 'closed') this.reason = this.status === 'connecting' ? `No game server at ${url}` : 'Lost the connection to the server';
      this.status = 'closed';
    };
  }

  private receive(msg: ServerMessage): void {
    if (msg.t === 'error') {
      this.reason = { 'server full': 'The server is full', 'signed in elsewhere': 'You signed in somewhere else' }[msg.reason] ?? `Server: ${msg.reason}`;
      this.status = 'closed';
      this.ws.close();
    } else if (msg.t === 'snap') {
      const now = performance.now();
      if (this.next) this.gap = now - this.arrived;
      this.prev = this.next;
      this.next = msg;
      this.arrived = now;
      this.you = msg.you;
      this.events.push(...msg.events);
      if (msg.buildings) {
        this.buildings = msg.buildings;
        // The harbours follow from what is built, so they are worked out only when that changes.
        this.harbors = harborsOf(this.buildings);
      }
      if (this.status === 'connecting') this.status = 'playing';
    }
  }

  /** The world to draw right now: part-way from the picture before last to the last one. */
  view(now: number): World | null {
    if (!this.next) return null;
    if (!this.prev) return decode(this.next, this.buildings, this.harbors);
    const t = Math.min(1, (now - this.arrived) / INTERVAL);
    return decode(between(this.prev, this.next, t, ((t - 1) * INTERVAL) / 1000), this.buildings, this.harbors);
  }

  /** Tell the server the controls: at once when they change, and a few times a second regardless. */
  input(input: PlayerInput, now: number): void {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    const body = { turn: input.turn, moveX: input.moveX ?? 0, moveY: input.moveY ?? 0, attack: input.attack ?? false, aim: input.aim ?? null };
    const text = JSON.stringify(body);
    // While aiming, the angle changes every frame: 30 a second is plenty.
    const wait = text === this.sent ? 250 : body.attack ? 33 : 0;
    if (now - this.sentAt < wait) return;
    this.sent = text;
    this.sentAt = now;
    const msg: InputMessage = { t: 'input', seq: ++this.seq, ...body };
    this.ws.send(JSON.stringify(msg));
  }

  command(cmd: Command): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'cmd', cmd }));
  }
}
