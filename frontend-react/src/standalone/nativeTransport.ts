/**
 * Transport HTTP natif Android (plugin `RouterHttp`).
 *
 * La WebView de l'application ne peut pas appeler directement l'interface
 * d'administration de la box : le routeur n'envoie pas d'en-tetes CORS et la
 * page locale n'a pas le droit de lire ses cookies. Le plugin Java contourne
 * ces deux limites en effectuant les requetes HTTP cote natif et en renvoyant
 * le corps + les en-tetes Set-Cookie au JavaScript.
 *
 * Depuis Android 17, l'acces au reseau local (la box) exige la permission
 * d'execution ACCESS_LOCAL_NETWORK : elle est demandee une premiere fois au
 * moment de la connexion, puis le systeme se souvient du choix.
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

interface RouterHttpPermissionResponse {
  granted?: boolean;
}

interface RouterHttpPlugin {
  request(options: RouterHttpRequest): Promise<RouterHttpResponse>;
  requestLocalNetworkPermission(): Promise<RouterHttpPermissionResponse>;
}

const RouterHttp = registerPlugin<RouterHttpPlugin>('RouterHttp');

const LOCAL_NETWORK_DENIED_MESSAGE =
  "MacGuard n'a pas l'autorisation d'accéder au réseau local. " +
  'Autorisez « Appareils à proximité » pour MacGuard ' +
  '(Paramètres > Applications > MacGuard > Autorisations), puis réessayez.';

let localNetworkGranted = false;
let permissionPromise: Promise<void> | null = null;

/** Demande (une seule fois) l'acces au reseau local avant de joindre la box. */
function ensureLocalNetworkPermission(): Promise<void> {
  if (localNetworkGranted) return Promise.resolve();
  if (!permissionPromise) {
    permissionPromise = (async () => {
      let granted = true;
      try {
        const result = await RouterHttp.requestLocalNetworkPermission();
        granted = Boolean(result?.granted);
      } catch {
        granted = false;
      }
      if (!granted) throw new Error(LOCAL_NETWORK_DENIED_MESSAGE);
      localNetworkGranted = true;
    })().finally(() => {
      permissionPromise = null;
    });
  }
  return permissionPromise;
}

export function createNativeTransport(): HttpTransport {
  return async (request) => {
    await ensureLocalNetworkPermission();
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
      // La permission a peut-etre ete retiree entre-temps : on revérifiera
      // au prochain essai.
      localNetworkGranted = false;
      const raw = err as { message?: unknown } | null;
      const message =
        raw && typeof raw.message === 'string' && raw.message
          ? raw.message
          : 'erreur réseau';
      throw new Error(message);
    }
  };
}
