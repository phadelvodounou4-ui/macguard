/**
 * Transport HTTP natif Android (plugin `RouterHttp`).
 *
 * La WebView de l'application ne peut pas appeler directement l'interface
 * d'administration de la box : le routeur n'envoie pas d'en-tetes CORS et la
 * page locale n'a pas le droit de lire ses cookies. Le plugin Java contourne
 * ces deux limites en effectuant les requetes HTTP cote natif et en renvoyant
 * le corps + les en-tetes Set-Cookie au JavaScript.
 */

import { registerPlugin } from '@capacitor/core';
import type { HttpTransport } from './transport.ts';

interface RouterHttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  timeoutMs: number;
}

interface RouterHttpResponse {
  status: number;
  statusText: string;
  body: string;
  setCookies: string[];
}

interface RouterHttpPlugin {
  request(options: RouterHttpRequest): Promise<RouterHttpResponse>;
}

const RouterHttp = registerPlugin<RouterHttpPlugin>('RouterHttp');

export function createNativeTransport(): HttpTransport {
  return async (request) => {
    try {
      const response = await RouterHttp.request({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: request.body === null ? null : request.body,
        timeoutMs: Math.round(request.timeoutMs),
      });
      return {
        status: Number(response?.status) || 0,
        statusText: String(response?.statusText || ''),
        body: String(response?.body ?? ''),
        setCookies: Array.isArray(response?.setCookies)
          ? response.setCookies.map((value) => String(value))
          : [],
      };
    } catch (err) {
      const raw = err as { message?: unknown } | null;
      const message =
        raw && typeof raw.message === 'string' && raw.message
          ? raw.message
          : 'erreur réseau';
      throw new Error(message);
    }
  };
}
