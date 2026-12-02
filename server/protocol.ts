// The wire protocol between the game server and its clients: JSON text frames
// over a WebSocket. This file is the reference for any client, in any language.
//
// Client -> server
//   hello  first message; the server answers with `welcome`
//   input  the player's current controls; send whenever they change, and at least a few times a second
//
// Server -> client
//   welcome  who you are and how the server runs
//   snap     the state of every entity you can see, SNAPSHOT_HZ times a second
//   error    something the client sent was refused

export const PROTOCOL_VERSION = 1;
/** Simulation steps per second on the server. */
export const TICK_HZ = 60;
/** Snapshots sent to each client per second. Clients draw between them. */
export const SNAPSHOT_HZ = 20;
export const MAX_PLAYERS = 20;

export interface Hello {
  t: 'hello';
  v: number;
  name: string;
}

export interface Input {
  t: 'input';
  /** Counts up with each input the client sends; echoed back in snapshots as `ack`. */
  seq: number;
  /** Rudder, -1 (port) .. 1 (starboard). */
  turn: number;
  /** Sail setting, 0 (furled) .. 3 (full). */
  sail: number;
}

export type ClientMessage = Hello | Input;

export interface Welcome {
  t: 'welcome';
  v: number;
  /** Your player id. */
  you: number;
  /** The entity you control. */
  entity: number;
  tickHz: number;
  snapshotHz: number;
}

/** One entity as a client sees it: its id and kind, then whatever fields that kind publishes. */
export interface EntityState {
  id: number;
  kind: string;
  [field: string]: number | string | boolean;
}

export interface Snapshot {
  t: 'snap';
  /** Server tick this state is from. */
  tick: number;
  /** The last input sequence number the server had applied for you. */
  ack: number;
  ents: EntityState[];
}

export interface ErrorMessage {
  t: 'error';
  reason: string;
}

export type ServerMessage = Welcome | Snapshot | ErrorMessage;
