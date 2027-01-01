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

/**
 * Connect to the game server: the one on this host unless ?server=ws://host:port names another.
 * The secret that is your account lives in this browser; &as=name keeps a separate one, for trying two players in one browser.
 */
export function connect(params: URLSearchParams): Connection {
  const url = params.get('server') || `ws://${location.hostname || 'localhost'}:8080`;
  const key = `token:${params.get('as') ?? ''}`;
  let token = localStorage.getItem(key);
  if (!token) localStorage.setItem(key, (token = crypto.randomUUID() + crypto.randomUUID()));
  return new Connection(url, token, params.get('name') || params.get('as') || 'Sailor', reloadFor);
}
