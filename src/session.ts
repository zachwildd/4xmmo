import { Connection } from './net/client.ts';

/**
 * Connect to the game server: the one on this host unless ?server=ws://host:port names another.
 * The secret that is your account lives in this browser; &as=name keeps a separate one, for trying two players in one browser.
 */
export function connect(params: URLSearchParams): Connection {
  const url = params.get('server') || `ws://${location.hostname || 'localhost'}:8080`;
  const key = `token:${params.get('as') ?? ''}`;
  let token = localStorage.getItem(key);
  if (!token) localStorage.setItem(key, (token = crypto.randomUUID() + crypto.randomUUID()));
  return new Connection(url, token, params.get('name') || params.get('as') || 'Sailor');
}
