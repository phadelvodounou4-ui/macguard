import { Capacitor } from '@capacitor/core';
import type {
  DeviceRecord,
  DeviceStatus,
  EventAction,
  EventEntry,
  ExpirationInfo,
  MacGuardState,
  SsidInfo,
  TrafficEntry,
} from '../types';
import { standalone, StandaloneError } from '../standalone';

const IS_NATIVE = Capacitor.isNativePlatform();

/* ------------------------------------------------------------------ client HTTP */

export class ApiError extends Error {
  status: number;
  auth: boolean;

  constructor(message: string, status = 0, auth = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.auth = auth;
  }
}

/* ------------------------------------------------------------------ session */

// Adresse du serveur MacGuard. Vide = même origine (interface web servie par
// le serveur). Sur l'application Android, l'utilisateur renseigne l'adresse du
// PC sur le réseau local (ex. http://192.168.100.9:8080).
let apiBaseUrl = '';
// Jeton de session renvoyé par /api/login (application Android). Sur le web,
// l'authentification reste assurée par le cookie HttpOnly du serveur.
let authToken = '';

export function setApiBaseUrl(url: string): void {
  apiBaseUrl = String(url || '').trim().replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  return apiBaseUrl;
}

export function setAuthToken(token: string): void {
  authToken = String(token || '').trim();
}

export function getAuthToken(): string {
  return authToken;
}

export function apiUrl(path: string): string {
  return apiBaseUrl + path;
}

/**
 * Appelle l'API locale de MacGuard (mêmes points d'entrée que l'interface
 * vanilla : /api/state, /api/login, /api/authorize, ...).
 */
export async function api<T = Record<string, unknown>>(
  path: string,
  body?: unknown,
  { authRedirect = true, timeoutMs = 20000 }: { authRedirect?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  // Application Android autonome : le moteur local parle directement à la box,
  // sans serveur MacGuard sur PC. La surface /api/... reste identique.
  if (IS_NATIVE) {
    try {
      return (await standalone.handleApi(path, body)) as T;
    } catch (err) {
      if (err instanceof StandaloneError) {
        throw new ApiError(err.message, err.status, err.auth && authRedirect);
      }
      throw new ApiError(
        err instanceof Error && err.message ? err.message : 'Action impossible.',
      );
    }
  }

  const url = apiUrl(path);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  const request: RequestInit = {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers,
    signal: controller?.signal,
  };
  if (body !== undefined) {
    request.headers = { ...headers, 'Content-Type': 'application/json' };
    request.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(url, request);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Le serveur MacGuard ne répond pas (délai dépassé).');
    }
    const where = apiBaseUrl ? ` (${apiBaseUrl})` : '';
    throw new ApiError(
      `Impossible de joindre le serveur MacGuard${where}. Vérifiez l'adresse du serveur et que le PC est allumé.`,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;

  if (response.status === 401 && authRedirect) {
    throw new ApiError(
      typeof payload.error === 'string' ? payload.error : 'Session expirée. Reconnectez-vous.',
      401,
      true,
    );
  }
  if (!response.ok) {
    throw new ApiError(
      typeof payload.error === 'string' && payload.error ? payload.error : `Erreur ${response.status}.`,
      response.status,
    );
  }
  return payload as T;
}

/* ------------------------------------------------------------------ formes brutes */

export interface RawCredentials {
  web_password?: string;
  web_password_hidden?: boolean;
  router_username?: string;
  router_password?: string;
  router_password_hidden?: boolean;
}

type RawRecord = Record<string, any>;

/** Réponse brute de GET /api/state (voir macguard/web/server.py). */
export interface RawState {
  router?: {
    connected?: boolean;
    error?: string | null;
    session?: string;
    filter?: { enabled?: boolean; policy?: string };
    ssids?: Array<{ internal?: string; name?: string; band?: string; enabled?: boolean }>;
  };
  limit?: {
    value?: number;
    router_max_per_ssid?: number;
    used?: number;
    entries_by_ssid?: Record<string, number>;
  };
  authorized?: RawRecord[];
  pending?: RawRecord[];
  devices?: RawRecord[];
  events?: RawRecord[];
  expirations?: RawRecord[];
  traffic?: Record<string, RawRecord>;
  traffic_source?: string;
  capture?: RawRecord;
  tethering?: RawRecord;
  heavy_usage_threshold_mb?: number;
  discovery?: { active?: boolean; remaining?: number; duration?: number };
  loopback_only?: boolean;
  monitor?: { enabled?: boolean; interval?: number; last_run?: string; last_error?: string | null };
  server_time?: string;
}

/* ------------------------------------------------------------------ adaptateur */

const KNOWN_STATUSES: DeviceStatus[] = ['pending', 'allowed', 'expired', 'blocked', 'denied', 'removed'];
const KNOWN_ACTIONS: EventAction[] = [
  'detected',
  'allowed',
  'denied',
  'removed',
  'blocked',
  'expired',
  'limit_reached',
  'error',
  'info',
  'tethering',
];

function asStatus(value: unknown, fallback: DeviceStatus): DeviceStatus {
  return KNOWN_STATUSES.includes(value as DeviceStatus) ? (value as DeviceStatus) : fallback;
}

function deviceKey(mac: unknown, ssid: unknown): string {
  return `${String(mac || '').toUpperCase()}|${String(ssid || '')}`;
}

/**
 * Le moniteur renvoie `last_run` sous forme d'horodatage Unix (secondes,
 * éventuellement décimal) ; les vues attendent une date ISO exploitable par
 * `Date`. On accepte aussi une chaîne ISO déjà formatée.
 */
function toIsoDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(text)) {
    const seconds = Number(text);
    const date = new Date(seconds > 1e12 ? seconds : seconds * 1000);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  }
  return text;
}

/**
 * Traduit l'état renvoyé par le serveur MacGuard vers le modèle attendu par
 * les vues React (MacGuardState). Reprend la logique de fusion de l'interface
 * vanilla : liste `pending`, liste `authorized`, base locale puis fins d'accès.
 */
export function adaptState(raw: RawState): MacGuardState {
  const dbDevices: RawRecord[] = Array.isArray(raw.devices) ? raw.devices : [];
  const authorized: RawRecord[] = Array.isArray(raw.authorized) ? raw.authorized : [];
  const pending: RawRecord[] = Array.isArray(raw.pending) ? raw.pending : [];
  const expirationRows: RawRecord[] = Array.isArray(raw.expirations) ? raw.expirations : [];

  const dbIndex = new Map(dbDevices.map((d) => [deviceKey(d.mac, d.ssid), d]));
  const seen = new Set<string>();
  const devices: DeviceRecord[] = [];

  const push = (source: RawRecord, status: DeviceStatus, explicitRecord?: RawRecord) => {
    const mac = String(source.mac || explicitRecord?.mac || '');
    const ssid = String(source.ssid || explicitRecord?.ssid || '');
    if (!mac) return;
    const key = deviceKey(mac, ssid);
    if (seen.has(key)) return;
    seen.add(key);
    const db = explicitRecord || dbIndex.get(key);
    devices.push({
      mac,
      ssid,
      name: String(source.name || db?.name || '').trim(),
      vendor: String(source.vendor || db?.vendor || '').trim(),
      ip_address: String(source.ip_address || db?.ip_address || '').trim(),
      status,
      connected: source.connected === true,
      first_seen: String(db?.first_seen || source.first_seen || ''),
      last_seen: String(db?.last_seen || source.last_seen || ''),
      is_private_mac: Boolean(source.is_private_mac ?? db?.is_private_mac),
      is_roaming: Boolean(source.is_roaming ?? db?.is_roaming),
      authorized_bands: Array.isArray(source.authorized_bands)
        ? source.authorized_bands.map((band: unknown) => String(band))
        : [],
      source: String(source.source || db?.source || ''),
    });
  };

  // 1. Appareils en attente de décision (liste vivante du routeur).
  for (const device of pending) push(device, 'pending');
  // 2. Appareils autorisés (liste blanche du routeur, avec état connecté).
  for (const device of authorized) push(device, 'allowed');
  // 3. Décisions mémorisées : bloqués, refusés, retirés, expirés.
  for (const device of dbDevices) {
    const status = asStatus(device.status, 'pending');
    if (status === 'blocked' || status === 'denied' || status === 'removed' || status === 'expired') {
      push(device, status, device);
    }
  }
  // 4. Fins d'accès dont l'appareil n'apparaît pas dans les listes ci-dessus.
  for (const expiration of expirationRows) {
    const key = deviceKey(expiration.mac, expiration.ssid);
    if (seen.has(key)) continue;
    const record = dbIndex.get(key);
    const ended = Boolean(expiration.expired || expiration.consumed);
    push(
      {
        mac: expiration.mac,
        ssid: expiration.ssid,
        name: expiration.name || record?.name || '',
        vendor: expiration.vendor || record?.vendor || '',
      },
      ended ? 'expired' : 'allowed',
      record,
    );
  }

  const expirations: ExpirationInfo[] = expirationRows.map((row) => {
    const budget = Number(row.budget_seconds || 0);
    const valid = Number(row.valid_seconds || 0);
    const record = dbIndex.get(deviceKey(row.mac, row.ssid));
    return {
      mac: String(row.mac || ''),
      ssid: String(row.ssid || ''),
      name: String(row.name || record?.name || ''),
      vendor: row.vendor ? String(row.vendor) : undefined,
      expires_at: String(row.expires_at || ''),
      remaining_seconds: Number(row.remaining_seconds || 0),
      expired: Boolean(row.expired),
      consumed: Boolean(row.consumed),
      forfait: Boolean(row.forfait ?? budget > 0),
      budget_seconds: budget,
      valid_seconds: valid > 0 ? valid : undefined,
      authorized_at: row.authorized_at ? String(row.authorized_at) : undefined,
      used_seconds: row.used_seconds !== undefined ? Number(row.used_seconds) : undefined,
      valid: row.valid === undefined ? undefined : Boolean(row.valid),
    };
  });

  const traffic: Record<string, TrafficEntry> = {};
  for (const [mac, entry] of Object.entries(raw.traffic || {})) {
    if (!entry || typeof entry !== 'object') continue;
    const rx = Number(entry.rx_bytes || 0);
    const tx = Number(entry.tx_bytes || 0);
    const key = String(entry.mac || mac);
    traffic[key] = {
      mac: key,
      rx_bytes: rx,
      tx_bytes: tx,
      total_bytes: Number(entry.total_bytes ?? rx + tx) || 0,
    };
  }

  const events: EventEntry[] = (Array.isArray(raw.events) ? raw.events : []).map((event) => ({
    id: String(event.id ?? ''),
    ts: String(event.ts || ''),
    action: KNOWN_ACTIONS.includes(event.action) ? (event.action as EventAction) : 'info',
    name: event.name ? String(event.name) : undefined,
    mac: event.mac ? String(event.mac) : undefined,
    ssid: event.ssid ? String(event.ssid) : undefined,
    detail: event.detail ? String(event.detail) : undefined,
  }));

  const rawRouter = raw.router || {};
  const rawFilter = rawRouter.filter || {};
  const routerSession =
    rawRouter.session === 'ouverte' ? 'ouverte' : rawRouter.session === 'erreur' ? 'erreur' : 'fermée';
  const ssids: SsidInfo[] = (Array.isArray(rawRouter.ssids) ? rawRouter.ssids : []).map((ssid) => ({
    internal: String(ssid.internal || ''),
    name: String(ssid.name || ssid.internal || 'Réseau Wi-Fi'),
    band: String(ssid.band || ''),
    enabled: ssid.enabled !== false,
  }));

  const rawDiscovery = raw.discovery || {};
  const discoveryActive = Boolean(rawDiscovery.active);
  const discoveryRemaining = Math.max(0, Number(rawDiscovery.remaining || 0));

  const rawCapture = raw.capture || {};
  const rawTethering = raw.tethering || {};
  const rawMonitor = raw.monitor || {};

  return {
    router: {
      connected: Boolean(rawRouter.connected),
      error: rawRouter.error ? String(rawRouter.error) : null,
      session: routerSession,
      filter: {
        enabled: Boolean(rawFilter.enabled),
        policy: rawFilter.policy === 'blacklist' ? 'blacklist' : 'whitelist',
      },
      ssids,
    },
    limit: {
      value: Math.max(1, Number(raw.limit?.value) || 1),
      router_max_per_ssid: Number(raw.limit?.router_max_per_ssid) || 0,
      used: raw.limit?.used !== undefined ? Number(raw.limit.used) : undefined,
      entries_by_ssid:
        raw.limit?.entries_by_ssid && typeof raw.limit.entries_by_ssid === 'object'
          ? Object.fromEntries(
              Object.entries(raw.limit.entries_by_ssid).map(([k, v]) => [String(k), Number(v) || 0]),
            )
          : undefined,
    },
    devices,
    expirations,
    traffic,
    traffic_source:
      raw.traffic_source === 'capture' || raw.traffic_source === 'routeur'
        ? raw.traffic_source
        : 'indisponible',
    capture: {
      running: Boolean(rawCapture.running),
      packets: Number(rawCapture.packets || 0),
      resolved: Number(rawCapture.resolved || 0),
      interface: String(rawCapture.interface || '—'),
      note: String(rawCapture.note || rawCapture.mode || ''),
    },
    tethering: {
      active: Boolean(rawTethering.active),
      mac: String(rawTethering.mac || ''),
      name: String(rawTethering.name || ''),
      ip_address: String(rawTethering.ip_address || ''),
      total_bytes: Number(rawTethering.total_bytes || 0),
      detail: String(rawTethering.detail || ''),
    },
    heavy_usage_threshold_mb: Number(raw.heavy_usage_threshold_mb) || 10,
    discovery: {
      active: discoveryActive,
      duration: discoveryActive ? Math.max(10, discoveryRemaining) : 90,
      remaining: discoveryRemaining,
      endsAt: discoveryActive ? Date.now() + discoveryRemaining * 1000 : null,
    },
    loopback_only: Boolean(raw.loopback_only),
    monitor: {
      enabled: Boolean(rawMonitor.enabled),
      interval: Number(rawMonitor.interval) || 15,
      last_run: toIsoDate(rawMonitor.last_run),
      last_error: rawMonitor.last_error ? String(rawMonitor.last_error) : null,
    },
    events,
    server_time: String(raw.server_time || new Date().toISOString()),
  };
}
