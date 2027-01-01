import type { Command } from '../sim/commands.ts';
import type { GameEvent, PlayerInput, World } from '../sim/game.ts';
import { Picture } from './changes.ts';
import { between, decode, PROTOCOL_VERSION, SNAPSHOT_HZ } from './wire.ts';
import type { InputMessage, ServerMessage, Snapshot } from './wire.ts';

// The client's end of the connection. It sends what the player is doing and
// keeps the last two pictures of the world the server sent, so the game can be
// drawn smoothly between them. It never decides anything about the world.
//
// When the server goes away it keeps trying until there is one again, so that a server can be
// restarted under a page that is open. It joins that one as if for the first time.

const INTERVAL = 1000 / SNAPSHOT_HZ;
/** To the nearest tenth of a metre, which is near enough to point a turret by. */
const tenth = (v: number) => Math.round(v * 10) / 10;
/** To the nearest ten metres, which is near enough to say where the view is, and does not change every frame. */
const ten = (v: number) => Math.round(v / 10) * 10;

/** How long to wait before trying the server again, in milliseconds. */
const RETRY = 1000;

export class Connection {
  /** 'naming' while the player has to give a name to join with; 'connecting' until the first picture arrives, and again whenever the server is lost; 'closed' is for good. */
  status: 'naming' | 'connecting' | 'playing' | 'closed' = 'connecting';
  /** Why it is closed, what it is waiting for while it connects, or what was wrong with the last name. Empty on the first try. */
  reason = '';
  /** What has happened since they were last taken, for effects and messages. */
  events: GameEvent[] = [];
  /** Which player in the world this client is, by id. Known once the first picture has arrived. */
  you = 0;
  /** Milliseconds between the last two pictures arriving: a rough health check. */
  gap = INTERVAL;
  private url: string;
  private token: string;
  private name: string;
  private onNewer: (version: number) => void;
  private ws!: WebSocket;
  private prev: Snapshot | null = null;
  private next: Snapshot | null = null;
  private arrived = 0;
  /** The world as put together from everything sent so far. */
  private picture = new Picture();
  private seq = 0;
  private sent = '';
  private sentAt = 0;

  /** With no name it waits for `join`. `onNewer` is called with the server's version when it is newer than this page, which then has to be loaded again to play on it. */
  constructor(url: string, token: string, name: string, onNewer: (version: number) => void) {
    this.url = url;
    this.token = token;
    this.name = name;
    this.onNewer = onNewer;
    if (name) this.open();
    else this.status = 'naming';
  }

  /** Join under this name, when the player has been asked for one. */
  join(name: string): void {
    this.name = name;
    this.status = 'connecting';
    this.reason = '';
    this.open();
  }

  private open(): void {
    const ws = (this.ws = new WebSocket(this.url));
    this.ws.onopen = () => this.ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token: this.token, name: this.name }));
    this.ws.onmessage = (ev) => this.receive(JSON.parse(String(ev.data)) as ServerMessage);
    this.ws.onclose = () => {
      // Nothing to try again if it is over, if it waits for a name, or if there is another by now.
      if (this.status === 'closed' || this.status === 'naming' || ws !== this.ws) return;
      if (this.status === 'playing') this.reason = 'Lost the connection to the server';
      else this.reason ||= `No game server at ${this.url}`;
      this.forget();
      setTimeout(() => this.open(), RETRY);
    };
  }

  /** Go back to knowing nothing of any world. The next server's is another one. */
  private forget(): void {
    this.status = 'connecting';
    this.picture = new Picture();
    this.prev = this.next = null;
    this.events = [];
    this.sent = '';
  }

  private receive(msg: ServerMessage): void {
    if (msg.t === 'error') {
      const version = Number(/^protocol (\d+)/.exec(msg.reason)?.[1]);
      if (version) {
        // An older server is likely to be about to restart, so it is tried again.
        this.reason = version < PROTOCOL_VERSION ? 'The game server is older than this page and has to be restarted' : 'The game server is newer than this page';
        if (version > PROTOCOL_VERSION) this.onNewer(version);
        this.ws.close();
        return;
      }
      const wrong = { 'name taken': 'Somebody already has that name', 'no name': 'A name needs letters or numbers' }[msg.reason];
      this.reason = wrong ?? { 'server full': 'The server is full', 'signed in elsewhere': 'You signed in somewhere else' }[msg.reason] ?? `Server: ${msg.reason}`;
      this.status = wrong ? 'naming' : 'closed';
      this.ws.close();
    } else if (msg.t === 'snap') {
      const now = performance.now();
      if (this.next) this.gap = now - this.arrived;
      this.prev = this.next;
      this.next = this.picture.add(msg);
      this.arrived = now;
      this.you = msg.you;
      this.events.push(...msg.events);
      this.status = 'playing';
      this.reason = '';
    }
  }

  /** The world to draw right now: part-way from the picture before last to the last one. */
  view(now: number): World | null {
    if (!this.next) return null;
    if (!this.prev) return decode(this.next);
    const t = Math.min(1, (now - this.arrived) / INTERVAL);
    return decode(between(this.prev, this.next, t, ((t - 1) * INTERVAL) / 1000));
  }

  /** Tell the server the controls: at once when they change, and a few times a second regardless. */
  input(input: PlayerInput, now: number): void {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    const body = { turn: input.turn, aimAt: input.aimAt ? { x: tenth(input.aimAt.x), y: tenth(input.aimAt.y) } : null, lookAt: input.lookAt ? { x: ten(input.lookAt.x), y: ten(input.lookAt.y) } : null };
    const text = JSON.stringify(body);
    // With turrets, the aim changes every frame: 30 a second is plenty.
    const wait = text === this.sent ? 250 : body.aimAt ? 33 : 0;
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
