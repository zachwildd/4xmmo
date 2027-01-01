import { Connection } from './net/client.ts';

/**
 * Load the page again, to get the code that goes with a newer server. Only once for each version: if the page
 * that comes back is still the old one, loading it over and over would not help.
 */
function reloadFor(version: number): void {
  if (sessionStorage.getItem('reloadedFor') === String(version)) return;
  sessionStorage.setItem('reloadedFor', String(version));
  location.reload();
}

/** Where this browser keeps something of the player's. &as=name keeps a separate account, for trying two players in one browser. */
const kept = (what: 'token' | 'name', params: URLSearchParams) => `${what}:${params.get('as') ?? ''}`;

/**
 * Connect to the game server: the one on this host unless ?server=ws://host:port names another.
 * The secret that is your account lives in this browser, and so does the name you last gave. With no name
 * here, in ?name= or in &as=, the connection waits to be told one.
 */
export function connect(params: URLSearchParams): Connection {
  const url = params.get('server') || `ws://${location.hostname || 'localhost'}:8080`;
  const key = kept('token', params);
  let token = localStorage.getItem(key);
  if (!token) localStorage.setItem(key, (token = crypto.randomUUID() + crypto.randomUUID()));
  return new Connection(url, token, params.get('name') || localStorage.getItem(kept('name', params)) || params.get('as') || '', reloadFor);
}

/** Join under the name the player has typed, and keep it for the next time. */
export function joinAs(connection: Connection, name: string, params: URLSearchParams): void {
  localStorage.setItem(kept('name', params), name);
  connection.join(name);
}
