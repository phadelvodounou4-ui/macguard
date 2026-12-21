import { Capacitor } from '@capacitor/core';
import type {
  DeviceRecord,
  DeviceStatus as OldDeviceStatus,
  EventAction,
  EventEntry,
  ExpirationInfo,
  MacGuardState as OldMacGuardState,
  SsidInfo,
  TetheringSettings,
  TetheringSuspicion,
  TrafficEntry,
} from '../types';
import { DEFAULT_BOX_URL, standalone, StandaloneError } from '../standalone';
import {
  analyzeTethering,
  DEFAULT_TETHERING_SETTINGS,
  getActiveSuspicions,
  resolveTetheringSettings,
} from '../utils/tethering';
import type {
  AccessPlan,
  AppSettings,
  DeviceCategory,
  DiagnosticCheck,
  HistoryCategory,
  HistoryEvent,
  MacDevice,
  MacGuardState as NewMacGuardState,
  ScheduleRule,
  SsidBand,
} from '../types/macguard';

/**
 * Rebranchement du moteur réel (remplace l'ancien moteur local fictif) :
 * - Android (Capacitor) : le moteur autonome `standalone` parle directement
 *   à la box via le transport natif (session unique, identifiants mémorisés).
 * - Web/PC : les mêmes routes /api/... sont servies par le serveur Python.
 * L'état brut (/api/state) est traduit par `adaptRawState` (ancien modèle),
 * puis converti vers les types de la nouvelle UI (`toNewState`) sans aucune
 * donnée inventée : tout champ inconnu du moteur reste vide/à 0/null.
 */

const IS_NATIVE = Capacitor.isNativePlatform();
export const IS_NATIVE_PLATFORM = IS_NATIVE;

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

let apiBaseUrl = '';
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

export async function api<T = Record<string, unknown>>(
  path: string,
  body?: unknown,
  { authRedirect = true, timeoutMs = 20000 }: { authRedirect?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  if (IS_NATIVE) {
    try {
      return (await standalone.handleApi(path, body)) as T;
    } catch (err) {
      if (err instanceof StandaloneError) {
        throw new ApiError(err.message, err.status, err.auth && authRedirect);
      }
      throw new ApiError(err instanceof Error && err.message ? err.message : 'Action impossible.');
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

/* ------------------------------------------------------------------ adaptateur brut -> ancien modèle */

const KNOWN_STATUSES: OldDeviceStatus[] = ['pending', 'allowed', 'expired', 'blocked', 'denied', 'removed'];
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

function asStatus(value: unknown, fallback: OldDeviceStatus): OldDeviceStatus {
  return KNOWN_STATUSES.includes(value as OldDeviceStatus) ? (value as OldDeviceStatus) : fallback;
}

function deviceKey(mac: unknown, ssid: unknown): string {
  return `${String(mac || '').toUpperCase()}|${String(ssid || '')}`;
}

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

export function adaptRawState(raw: RawState): OldMacGuardState {
  const dbDevices: RawRecord[] = Array.isArray(raw.devices) ? raw.devices : [];
  const authorized: RawRecord[] = Array.isArray(raw.authorized) ? raw.authorized : [];
  const pending: RawRecord[] = Array.isArray(raw.pending) ? raw.pending : [];
  const expirationRows: RawRecord[] = Array.isArray(raw.expirations) ? raw.expirations : [];

  const dbIndex = new Map(dbDevices.map((d) => [deviceKey(d.mac, d.ssid), d]));
  const seen = new Set<string>();
  const devices: DeviceRecord[] = [];

  const push = (source: RawRecord, status: OldDeviceStatus, explicitRecord?: RawRecord) => {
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

  for (const device of pending) push(device, 'pending');
  for (const device of authorized) push(device, 'allowed');
  for (const device of dbDevices) {
    const status = asStatus(device.status, 'pending');
    if (status === 'blocked' || status === 'denied' || status === 'removed' || status === 'expired') {
      push(device, status, device);
    }
  }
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
      raw.traffic_source === 'capture' || raw.traffic_source === 'routeur' ? raw.traffic_source : 'indisponible',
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

/* ------------------------------------------------------------------ réglages locaux (appareil) */

const LOCAL_SETTINGS_KEY = 'mg-newui-settings-v1';
const DEVICE_META_KEY = 'mg-newui-device-meta-v1';
const DISMISSED_KEY = 'mg-newui-dismissed-hotspots-v1';
const RULES_KEY = 'mg-newui-schedule-rules-v1';
const HISTORY_CLEARED_KEY = 'mg-newui-history-cleared-before-v1';
const LEGACY_THEME_KEY = 'macguard-theme-v1';

type LocalSettings = Partial<AppSettings> & {
  tetheringEnabled?: boolean;
  sensitivity?: 'low' | 'normal' | 'strict';
  ttlThreshold?: number;
  connectionSpikeThreshold?: number;
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // stockage indisponible : les réglages resteront en mémoire pour la session
  }
}

function loadLocalSettings(): LocalSettings {
  return readJson<LocalSettings>(LOCAL_SETTINGS_KEY, {});
}

function saveLocalSettings(patch: LocalSettings): LocalSettings {
  const next = { ...loadLocalSettings(), ...patch };
  writeJson(LOCAL_SETTINGS_KEY, next);
  return next;
}

interface DeviceMeta {
  name?: string;
  owner?: string;
  category?: DeviceCategory;
  notes?: string;
}

function loadDeviceMeta(): Record<string, DeviceMeta> {
  return readJson<Record<string, DeviceMeta>>(DEVICE_META_KEY, {});
}

function saveDeviceMeta(mac: string, patch: DeviceMeta): void {
  const all = loadDeviceMeta();
  const key = mac.toUpperCase();
  all[key] = { ...all[key], ...patch };
  writeJson(DEVICE_META_KEY, all);
}

function loadDismissed(): Set<string> {
  return new Set(readJson<string[]>(DISMISSED_KEY, []).map((m) => String(m).toUpperCase()));
}

function loadRules(): ScheduleRule[] {
  const rules = readJson<ScheduleRule[]>(RULES_KEY, []);
  return Array.isArray(rules) ? rules : [];
}

function saveRules(rules: ScheduleRule[]): void {
  writeJson(RULES_KEY, rules);
}

export function storedTheme(): AppSettings['theme'] {
  const local = loadLocalSettings().theme;
  if (local === 'light' || local === 'dark' || local === 'system') return local;
  try {
    const legacy = localStorage.getItem(LEGACY_THEME_KEY);
    if (legacy === 'dark') return 'dark';
    if (legacy === 'auto') return 'system';
    if (legacy === 'light') return 'light';
  } catch {
    // ignore
  }
  return 'light';
}

export interface SavedLogin {
  url: string;
  username: string;
  password: string;
  rememberPassword: boolean;
}

export function getSavedLogin(): SavedLogin {
  if (!IS_NATIVE) return { url: '', username: '', password: '', rememberPassword: false };
  const creds = standalone.getSavedCredentials();
  return {
    url: creds.url || DEFAULT_BOX_URL,
    username: creds.username || '',
    password: creds.rememberPassword ? creds.password || '' : '',
    rememberPassword: creds.rememberPassword === true,
  };
}

function normalizeBoxUrl(raw: string): string {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  return value.replace(/\/+$/, '');
}

function hostnameOf(url: string): string {
  try {
    return new URL(normalizeBoxUrl(url) || DEFAULT_BOX_URL).hostname;
  } catch {
    return '';
  }
}

/* ------------------------------------------------------------------ conversion ancien -> nouvelle UI */

function mapBand(ssid: { internal?: string; name?: string; band?: string }): SsidBand {
  const text = `${ssid.band || ''} ${ssid.internal || ''} ${ssid.name || ''}`.toLowerCase();
  return /5\s*ghz|5g\b|wlan.?5|-5g/.test(text) ? '5G' : '2.4G';
}

function inferCategory(name: string, vendor: string): DeviceCategory {
  const text = `${name} ${vendor}`.toLowerCase();
  if (/tv|television|téléviseur|oled|bravia|smart tv/.test(text)) return 'tv';
  if (/playstation|xbox|console|nintendo|switch/.test(text)) return 'console';
  if (/ipad|tablette|tablet|galaxy tab/.test(text)) return 'tablet';
  if (/caméra|camera|enceinte|homepod|google home|echo|ampoule|prise connect/.test(text)) return 'iot';
  if (/macbook|thinkpad|ideapad|laptop|notebook|portable hp|pc portable|delle|dell|surface/.test(text)) return 'laptop';
  if (/iphone|samsung|galaxy|pixel|redmi|infinix|tecno|smartphone|téléphone/.test(text)) return 'phone';
  return 'unknown';
}

const HISTORY_TITLES: Record<EventAction, string> = {
  detected: 'Appareil détecté',
  allowed: 'Appareil autorisé',
  denied: 'Appareil refusé',
  removed: 'Appareil retiré',
  blocked: 'Appareil bloqué',
  expired: 'Fin d’accès',
  limit_reached: 'Limite atteinte',
  error: 'Erreur',
  info: 'Information',
  tethering: 'Partage de connexion',
};

function historyCategory(action: EventAction): HistoryCategory {
  switch (action) {
    case 'detected':
      return 'connection';
    case 'allowed':
    case 'removed':
      return 'authorization';
    case 'expired':
      return 'expiration';
    case 'denied':
    case 'blocked':
      return 'block';
    case 'tethering':
      return 'tethering';
    default:
      return 'router';
  }
}

function historyActor(action: EventAction): HistoryEvent['actor'] {
  if (action === 'detected' || action === 'tethering') return 'Détection';
  if (action === 'expired') return 'Auto-expiration';
  if (action === 'error' || action === 'limit_reached' || action === 'info') return 'Box Celtis';
  return 'Manuel';
}

function adjustedTetheringSettings(sensitivity: string | undefined): TetheringSettings {
  const base = resolveTetheringSettings(DEFAULT_TETHERING_SETTINGS);
  if (sensitivity === 'low') return { ...base, mediumThreshold: 60, highThreshold: 85 };
  if (sensitivity === 'strict') return { ...base, mediumThreshold: 32, highThreshold: 55 };
  return base;
}

function storageSizeLabel(): string {
  try {
    let total = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key) total += (localStorage.getItem(key) || '').length + key.length;
    }
    return `Sain (${Math.max(1, Math.round(total / 1024))} Ko)`;
  } catch {
    return 'Sain';
  }
}

let lastOldState: OldMacGuardState | null = null;
let lastLatencyMs = 0;
let lastNewState: NewMacGuardState | null = null;

function toNewState(old: OldMacGuardState, latencyMs: number): NewMacGuardState {
  const local = loadLocalSettings();
  const meta = loadDeviceMeta();
  const dismissed = loadDismissed();
  const clearedBefore = (() => {
    try {
      return localStorage.getItem(HISTORY_CLEARED_KEY) || '';
    } catch {
      return '';
    }
  })();

  const routerUrl = local.routerUrl || getSavedLogin().url || DEFAULT_BOX_URL;
  const ssidByInternal = new Map(old.router.ssids.map((s) => [s.internal, s]));
  const ssidByName = new Map(old.router.ssids.map((s) => [s.name, s]));
  const ssidFor = (value: string) => ssidByInternal.get(value) || ssidByName.get(value);

  const usedFor = (ssid: SsidInfo) => {
    const entries = old.limit.entries_by_ssid || {};
    if (entries[ssid.internal] !== undefined) return entries[ssid.internal];
    if (entries[ssid.name] !== undefined) return entries[ssid.name];
    return old.devices.filter((d) => d.status === 'allowed' && (d.ssid === ssid.internal || d.ssid === ssid.name)).length;
  };
  const perSsidMax = old.limit.router_max_per_ssid || 8;

  const ssids = old.router.ssids.map((s) => {
    const band = mapBand(s);
    return {
      band,
      ssidName: s.name,
      used: usedFor(s),
      max: perSsidMax,
      channel: 0,
      enabled: s.enabled,
      password: '',
      security: '',
      connectedCount: old.devices.filter(
        (d) => d.connected && (d.ssid === s.internal || d.ssid === s.name),
      ).length,
    };
  });

  // Suspicions comportementales (analyse locale existante, comme avant la refonte).
  const tetheringEnabled = local.tetheringEnabled !== false;
  let suspicionByMac = new Map<string, TetheringSuspicion>();
  if (tetheringEnabled) {
    try {
      const settings = adjustedTetheringSettings(local.sensitivity);
      const suspicions = analyzeTethering({ ...old, tethering_settings: settings }, settings);
      const active = getActiveSuspicions(suspicions).filter((s) => s.level === 'medium' || s.level === 'high');
      suspicionByMac = new Map(active.map((s) => [s.mac.toUpperCase(), s]));
    } catch {
      suspicionByMac = new Map();
    }
  }

  const trafficByMac = new Map<string, TrafficEntry>();
  for (const entry of Object.values(old.traffic)) {
    trafficByMac.set(entry.mac.toUpperCase(), entry);
  }
  const expirationByMac = new Map<string, ExpirationInfo>();
  for (const exp of old.expirations) {
    const key = exp.mac.toUpperCase();
    if (!expirationByMac.has(key)) expirationByMac.set(key, exp);
  }

  const byMac = new Map<string, DeviceRecord[]>();
  for (const record of old.devices) {
    const key = record.mac.toUpperCase();
    const list = byMac.get(key) || [];
    list.push(record);
    byMac.set(key, list);
  }

  const statusRank: Record<OldDeviceStatus, number> = {
    allowed: 0,
    pending: 1,
    expired: 2,
    removed: 3,
    denied: 4,
    blocked: 5,
  };

  const devices: MacDevice[] = [];
  for (const [macKey, records] of byMac) {
    const sorted = [...records].sort((a, b) => {
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      return statusRank[a.status] - statusRank[b.status];
    });
    const primary = sorted.find((r) => r.connected) || sorted[0];
    const statuses = new Set(records.map((r) => r.status));
    const whitelisted = statuses.has('allowed');
    const expiration =
      old.expirations.find((e) => e.mac.toUpperCase() === macKey && e.ssid === primary.ssid) ||
      expirationByMac.get(macKey);
    const expiredFlag =
      statuses.has('expired') || Boolean(expiration && (expiration.expired || expiration.consumed));

    let status: MacDevice['status'];
    if (statuses.has('blocked') && !whitelisted) status = 'blocked';
    else if (expiredFlag && !whitelisted) status = 'expired';
    else if (whitelisted) status = primary.connected || records.some((r) => r.connected) ? 'connected' : 'authorized';
    else if (statuses.has('pending')) status = 'pending';
    else if (statuses.has('removed') || statuses.has('denied')) status = 'removed';
    else if (expiredFlag) status = 'expired';
    else status = 'removed';

    const primarySsid = ssidFor(primary.ssid);
    const band: SsidBand = primarySsid ? mapBand(primarySsid) : mapBand({ internal: primary.ssid, name: primary.ssid });
    const ssidName = primarySsid?.name || primary.ssid || '';
    const recordMeta = meta[macKey] || {};
    const name = recordMeta.name || primary.name || records.find((r) => r.name)?.name || macKey;
    const vendor = primary.vendor || records.find((r) => r.vendor)?.vendor || '';
    const ipValue = primary.ip_address || records.find((r) => r.ip_address)?.ip_address || '';
    const connected = records.some((r) => r.connected);

    let plan: AccessPlan = 'permanent';
    if (expiration) {
      if (expiration.forfait) plan = (expiration.budget_seconds || 0) >= 172800 ? '48h' : '24h';
      else if (expiration.expires_at) plan = 'custom';
    }

    const suspicion = suspicionByMac.get(macKey);
    let hotspotSuspect = Boolean(suspicion) && !dismissed.has(macKey);
    let hotspotReason: string | null = null;
    let hotspotScore = 0;
    if (suspicion && !dismissed.has(macKey)) {
      const details = suspicion.signals
        .map((signal) => signal.detail || signal.label)
        .filter(Boolean)
        .join(' · ');
      hotspotReason = details || 'Score de partage suspect élevé (analyse comportementale locale des compteurs).';
      hotspotScore = suspicion.score;
    } else if (
      old.tethering.active &&
      old.tethering.mac.toUpperCase() === macKey &&
      !dismissed.has(macKey)
    ) {
      hotspotSuspect = true;
      hotspotReason = old.tethering.detail || 'Consommation suspecte signalée par la surveillance.';
      hotspotScore = 0;
    }

    const traffic = trafficByMac.get(macKey);

    devices.push({
      mac: macKey,
      name,
      owner: recordMeta.owner || 'Non renseigné',
      vendor,
      ip: ipValue || null,
      category: recordMeta.category || inferCategory(name, vendor),
      ssid: band,
      ssidName,
      connected,
      whitelisted,
      status,
      plan,
      authorizedAt: expiration?.authorized_at || null,
      expiresAt: expiration?.expires_at || null,
      lastSeen: primary.last_seen || primary.first_seen || old.server_time || new Date().toISOString(),
      signalDbm: null,
      rxBytes: traffic?.rx_bytes || 0,
      txBytes: traffic?.tx_bytes || 0,
      rateMbps: null,
      hotspotSuspect,
      hotspotReason,
      hotspotScore,
      ttlObserved: null,
      activeConnections: 0,
      removedAt: null,
      blockedReason: null,
      notes: recordMeta.notes || '',
    });
  }

  const discoveryActive = old.discovery.active;
  const entriesBySsid: NewMacGuardState['limit']['entries_by_ssid'] = {};
  for (const s of ssids) {
    entriesBySsid[s.ssidName] = { used: s.used, max: s.max, band: s.band };
  }

  const history: NewMacGuardState['history'] = old.events
    .filter((evt) => !clearedBefore || !evt.ts || evt.ts > clearedBefore)
    .map((evt, idx) => ({
      id: evt.id || `${evt.ts}-${idx}`,
      timestamp: evt.ts || old.server_time,
      category: historyCategory(evt.action),
      title: HISTORY_TITLES[evt.action] || 'Information',
      detail: evt.detail || [evt.name, evt.mac].filter(Boolean).join(' · '),
      mac: evt.mac || undefined,
      deviceName: evt.name || undefined,
      actor: historyActor(evt.action),
      severity:
        evt.action === 'blocked' || evt.action === 'denied' || evt.action === 'expired' || evt.action === 'error'
          ? 'danger'
          : evt.action === 'detected' || evt.action === 'tethering' || evt.action === 'limit_reached'
            ? 'warn'
            : evt.action === 'allowed'
              ? 'ok'
              : 'info',
    }));

  const used24 = ssids.filter((s) => s.band === '2.4G').reduce((sum, s) => sum + s.used, 0);
  const used5 = ssids.filter((s) => s.band === '5G').reduce((sum, s) => sum + s.used, 0);
  const max24 = ssids.filter((s) => s.band === '2.4G').reduce((sum, s) => sum + s.max, 0);
  const max5 = ssids.filter((s) => s.band === '5G').reduce((sum, s) => sum + s.max, 0);
  const trafficAvailable = old.traffic_source !== 'indisponible';

  const diagnostics: DiagnosticCheck[] = [
    {
      id: 'diag-router',
      label: 'Session administration routeur',
      status: old.router.connected ? 'ok' : 'error',
      value: old.router.connected ? 'Disponible (1/1)' : 'Indisponible',
      detail: old.router.error
        ? old.router.error
        : old.router.connected
          ? 'Session unique ouverte sur la box ; aucune autre session concurrente requise.'
          : 'Aucune session routeur ouverte lors du dernier chargement.',
    },
    {
      id: 'diag-latency',
      label: 'Réponse du dernier chargement d’état',
      status: old.router.connected ? 'ok' : 'warn',
      value: `${latencyMs} ms`,
      detail: 'Durée mesurée du dernier chargement /api/state (box ou serveur PC).',
    },
    {
      id: 'diag-traffic',
      label: 'Source de trafic & partage',
      status: trafficAvailable ? 'ok' : 'warn',
      value: trafficAvailable ? 'Active' : 'Indisponible',
      detail:
        old.traffic_source === 'routeur'
          ? 'Compteurs RX/TX lus sur la box lors des cycles de surveillance.'
          : old.traffic_source === 'capture'
            ? 'Compteurs issus de la capture du serveur PC.'
            : 'Aucun compteur de trafic disponible lors du dernier chargement.',
    },
    {
      id: 'diag-storage',
      label: 'Stockage local (localStorage)',
      status: 'ok',
      value: storageSizeLabel(),
      detail: old.monitor.last_error
        ? `Dernier cycle : erreur signalée (${old.monitor.last_error}).`
        : 'Décisions locales, historique et forfaits persistés sur l’appareil.',
    },
    {
      id: 'diag-ssid',
      label: 'Capacité liste blanche par SSID',
      status: ssids.some((s) => s.used >= s.max - 1) ? 'warn' : 'ok',
      value: `${used24}/${max24 || perSsidMax} (2,4G) · ${used5}/${max5 || perSsidMax} (5G)`,
      detail: ssids.some((s) => s.used >= s.max - 1)
        ? 'Un réseau approche du plafond matériel de la box.'
        : 'Marge disponible sur les bandes avant le plafond matériel.',
    },
  ];

  const trafficSourceName =
    old.traffic_source === 'routeur'
      ? 'Compteurs de la box'
      : old.traffic_source === 'capture'
        ? 'Capture locale (PC)'
        : 'Indisponible';

  const next: NewMacGuardState = {
    router: {
      model: 'Huawei HG8145V6',
      provider: 'Celtis',
      gateway: hostnameOf(routerUrl),
      firmware: '',
      serial: '',
      uptimeSeconds: 0,
      sessionActive: old.router.connected,
      sessionMode: IS_NATIVE ? 'standalone' : 'python-proxy',
      singleSessionLock: true,
      lastSync: old.monitor.last_run || old.server_time || new Date().toISOString(),
      latencyMs,
      connectedTotal: devices.filter((d) => d.connected).length,
      wanStatus: old.router.connected ? 'online' : 'offline',
      wanIp: '',
    },
    macFilter: {
      enabled: old.router.filter.enabled || discoveryActive,
      mode: old.router.filter.policy,
      temporaryOpenUntil: discoveryActive && old.discovery.endsAt ? new Date(old.discovery.endsAt).toISOString() : null,
      temporaryOpenDurationMin: discoveryActive ? Math.max(1, Math.round(old.discovery.duration / 60)) : 10,
      lastApplied: old.monitor.last_run || old.server_time || new Date().toISOString(),
    },
    ssids,
    limit: {
      globalMax: old.limit.value,
      authorizedCount: old.limit.used ?? devices.filter((d) => d.whitelisted).length,
      perSsidMax,
      entries_by_ssid: entriesBySsid,
    },
    devices,
    scheduleRules: loadRules(),
    history,
    tethering: {
      enabled: tetheringEnabled,
      sensitivity: (local.sensitivity as NewMacGuardState['tethering']['sensitivity']) || 'normal',
      ttlThreshold: local.ttlThreshold ?? 63,
      connectionSpikeThreshold: local.connectionSpikeThreshold ?? 60,
      trafficSourceAvailable: trafficAvailable,
      trafficSourceName,
    },
    settings: {
      routerUrl,
      routerUsername: local.routerUsername || getSavedLogin().username || '',
      routerLockTimeoutSec: local.routerLockTimeoutSec ?? 25,
      globalDeviceLimit: old.limit.value,
      expiryWarningHours: local.expiryWarningHours ?? 6,
      localNotifications: local.localNotifications ?? true,
      theme: local.theme || storedTheme(),
      pinEnabled: local.pinEnabled ?? false,
      pinCode: local.pinCode || '',
      managers: local.managers || [],
    },
    diagnostics,
    lastUpdated: old.server_time || new Date().toISOString(),
  };
  lastNewState = next;
  return next;
}

/* ------------------------------------------------------------------ chargement d'état */

async function loadOld(): Promise<{ old: OldMacGuardState; latencyMs: number }> {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const raw = await api<RawState>('/api/state');
  const latencyMs = Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started));
  const old = adaptRawState(raw);
  lastOldState = old;
  lastLatencyMs = latencyMs;
  return { old, latencyMs };
}

async function fetchNewState(): Promise<NewMacGuardState> {
  const { old, latencyMs } = await loadOld();
  return toNewState(old, latencyMs);
}

function currentNewState(): NewMacGuardState {
  if (lastOldState) return toNewState(lastOldState, lastLatencyMs);
  if (lastNewState) return lastNewState;
  throw new ApiError('Session fermée. Reconnectez-vous.', 401, true);
}

function errorMessage(err: unknown, fallback = 'Action impossible.'): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function internalForBand(old: OldMacGuardState, band: SsidBand): string | null {
  const candidates = old.router.ssids.filter((s) => mapBand(s) === band);
  const enabled = candidates.find((s) => s.enabled) || candidates[0];
  return enabled ? enabled.internal || enabled.name : null;
}

function recordsForMac(old: OldMacGuardState, mac: string): DeviceRecord[] {
  const key = mac.toUpperCase();
  return old.devices.filter((d) => d.mac.toUpperCase() === key);
}

function authorizedSsidsForMac(old: OldMacGuardState, mac: string): string[] {
  const records = recordsForMac(old, mac).filter((r) => r.status === 'allowed');
  const source = records.length > 0 ? records : recordsForMac(old, mac);
  return Array.from(new Set(source.map((r) => r.ssid).filter(Boolean)));
}

async function applyPlan(mac: string, ssidInternal: string, plan: AccessPlan, customExpiresAt?: string | null): Promise<void> {
  if (plan === 'permanent') {
    await api('/api/expiration/delete', { mac, ssid: ssidInternal }).catch(() => undefined);
    return;
  }
  if (plan === '24h') {
    await api('/api/forfait', { mac, ssid: ssidInternal, budget_seconds: 86400, valid_seconds: 172800 });
    return;
  }
  if (plan === '48h') {
    // Même règle que le forfait historique (conso réelle / fenêtre), doublée.
    await api('/api/forfait', { mac, ssid: ssidInternal, budget_seconds: 172800, valid_seconds: 345600 });
    return;
  }
  // custom : coupure à date/heure précise
  const when = customExpiresAt ? new Date(customExpiresAt) : null;
  if (!when || Number.isNaN(when.getTime())) {
    throw new Error('Choisissez une date et une heure de fin valides.');
  }
  await api('/api/expiration', { mac, ssid: ssidInternal, expires_at: when.toISOString() });
}

async function authorizeInternal(
  mac: string,
  targetInternal: string,
  name: string,
  plan: AccessPlan,
  customExpiresAt?: string | null,
): Promise<void> {
  await api('/api/authorize', { mac, ssid: targetInternal, name: (name || '').slice(0, 32) });
  await applyPlan(mac, targetInternal, plan, customExpiresAt);
}

/* ------------------------------------------------------------------ surface attendue par la nouvelle UI */

export const macguardApi = {
  async login(
    password: string,
    serverUrl: string,
    username?: string,
    rememberPassword?: boolean,
  ): Promise<NewMacGuardState> {
    if (IS_NATIVE) {
      const boxUrl = normalizeBoxUrl(serverUrl);
      if (!boxUrl) throw new Error("Indiquez l'adresse de la box (le routeur) sur votre réseau Wi-Fi.");
      const loginName = String(username || '').trim();
      if (!loginName) throw new Error("Indiquez l'identifiant administrateur de la box.");
      try {
        await api('/api/login', {
          url: boxUrl,
          username: loginName,
          password,
          rememberPassword: rememberPassword === true,
        });
        return await fetchNewState();
      } catch (err) {
        if (standalone.isLoggedIn) {
          await api('/api/logout', {}).catch(() => undefined);
        }
        throw err;
      }
    }
    setApiBaseUrl('');
    setAuthToken('');
    const result = await api<{ ok?: boolean; token?: string }>('/api/login', { password }, { authRedirect: false });
    if (result.token) setAuthToken(String(result.token));
    return fetchNewState();
  },

  async logout(): Promise<void> {
    try {
      await api('/api/logout', {});
    } catch {
      // nettoyage best-effort
    }
    setAuthToken('');
    lastOldState = null;
    lastNewState = null;
    lastLatencyMs = 0;
  },

  async fetchState(): Promise<NewMacGuardState> {
    return fetchNewState();
  },

  async refresh(): Promise<NewMacGuardState> {
    return fetchNewState();
  },

  async authorizeDevice(
    mac: string,
    plan: AccessPlan,
    ssid?: SsidBand,
    customExpiresAt?: string | null,
  ): Promise<{ state: NewMacGuardState; error?: string }> {
    try {
      const { old } = await loadOld();
      const records = recordsForMac(old, mac);
      const record = records[0];
      if (!record && !ssid) return { state: currentNewState(), error: 'Appareil introuvable.' };
      if (plan === 'custom') {
        const when = customExpiresAt ? new Date(customExpiresAt) : null;
        if (!when || Number.isNaN(when.getTime())) {
          return { state: currentNewState(), error: 'Choisissez une date et une heure de fin valides.' };
        }
      }
      const targetInternal = ssid ? internalForBand(old, ssid) : record?.ssid || null;
      if (!targetInternal) {
        return { state: currentNewState(), error: 'Réseau Wi-Fi introuvable pour cette bande.' };
      }
      await authorizeInternal(mac, targetInternal, record?.name || '', plan, customExpiresAt);
      return { state: await fetchNewState() };
    } catch (err) {
      const message = errorMessage(err);
      try {
        return { state: await fetchNewState(), error: message };
      } catch {
        return { state: currentNewState(), error: message };
      }
    }
  },

  async removeDeviceFromWhitelist(mac: string): Promise<NewMacGuardState> {
    const { old } = await loadOld();
    const ssids = authorizedSsidsForMac(old, mac);
    if (ssids.length === 0) throw new Error('Appareil introuvable.');
    for (const ssid of ssids) {
      await api('/api/remove', { mac, ssid });
    }
    return fetchNewState();
  },

  async blockDevice(mac: string): Promise<NewMacGuardState> {
    const { old } = await loadOld();
    const records = recordsForMac(old, mac);
    if (records.length === 0) throw new Error('Appareil introuvable.');
    const isPendingOnly = records.every((r) => r.status === 'pending');
    const ssids = authorizedSsidsForMac(old, mac);
    for (const ssid of ssids) {
      if (isPendingOnly) {
        await api('/api/deny', { mac, ssid });
      } else {
        await api('/api/block', { mac, ssid });
      }
    }
    return fetchNewState();
  },

  /** Le moteur réel n'a pas de suppression définitive : équivalent « retirer » (visible dans Retirés). */
  async deleteDevice(mac: string): Promise<NewMacGuardState> {
    return macguardApi.removeDeviceFromWhitelist(mac);
  },

  async updateDevice(
    mac: string,
    patch: Partial<Pick<MacDevice, 'name' | 'owner' | 'category' | 'notes' | 'ssid'>>,
  ): Promise<NewMacGuardState> {
    const { old } = await loadOld().catch(async (err) => {
      throw err;
    });
    const records = recordsForMac(old, mac);
    const record = records[0];

    if (patch.name && record && patch.name.trim() && patch.name.trim() !== record.name) {
      for (const ssid of authorizedSsidsForMac(old, mac)) {
        await api('/api/rename', { mac, ssid, name: patch.name.trim().slice(0, 32) }).catch(() => undefined);
      }
    }

    if (patch.ssid && record) {
      const currentBand = mapBand(ssidForBand(old, record.ssid));
      if (patch.ssid !== currentBand) {
        const targetInternal = internalForBand(old, patch.ssid);
        if (targetInternal) {
          await api('/api/authorize', {
            mac,
            ssid: targetInternal,
            name: (patch.name || record.name || '').slice(0, 32),
          });
        }
      }
    }

    saveDeviceMeta(mac, {
      name: patch.name?.trim() || undefined,
      owner: patch.owner?.trim() || undefined,
      category: patch.category,
      notes: patch.notes ?? undefined,
    });
    return fetchNewState();
  },

  async dismissHotspotAlert(mac: string): Promise<NewMacGuardState> {
    const dismissed = loadDismissed();
    dismissed.add(mac.toUpperCase());
    writeJson(DISMISSED_KEY, Array.from(dismissed));
    if (!lastOldState) return fetchNewState();
    return toNewState(lastOldState, lastLatencyMs);
  },

  async addDeviceByMac(input: {
    mac: string;
    name: string;
    owner: string;
    category: DeviceCategory;
    ssid: SsidBand;
    plan: AccessPlan;
    customExpiresAt?: string | null;
    notes?: string;
  }): Promise<{ state: NewMacGuardState; error?: string }> {
    try {
      const { old } = await loadOld();
      const normalized = input.mac.toUpperCase().trim();
      if (recordsForMac(old, normalized).length > 0) {
        return { state: currentNewState(), error: 'Cette adresse MAC est déjà présente dans MacGuard.' };
      }
      if (input.plan === 'custom') {
        const when = input.customExpiresAt ? new Date(input.customExpiresAt) : null;
        if (!when || Number.isNaN(when.getTime())) {
          return { state: currentNewState(), error: 'Choisissez une date et une heure de fin valides.' };
        }
      }
      const targetInternal = internalForBand(old, input.ssid);
      if (!targetInternal) {
        return { state: currentNewState(), error: 'Réseau Wi-Fi introuvable pour cette bande.' };
      }
      await authorizeInternal(normalized, targetInternal, input.name.trim(), input.plan, input.customExpiresAt);
      saveDeviceMeta(normalized, {
        owner: input.owner.trim() || undefined,
        category: input.category,
        notes: input.notes?.trim() || undefined,
      });
      return { state: await fetchNewState() };
    } catch (err) {
      const message = errorMessage(err);
      try {
        return { state: await fetchNewState(), error: message };
      } catch {
        return { state: currentNewState(), error: message };
      }
    }
  },

  async openTemporaryWifi(minutes: number): Promise<NewMacGuardState> {
    const duration = Math.max(10, Math.round(Number(minutes) * 60));
    await api('/api/discovery', { action: 'start', duration });
    return fetchNewState();
  },

  async closeTemporaryWifi(): Promise<NewMacGuardState> {
    await api('/api/discovery', { action: 'stop' });
    return fetchNewState();
  },

  /** Relecture réelle de la box : aucun appareil inventé. */
  async simulateDetectedDevice(): Promise<NewMacGuardState> {
    return fetchNewState();
  },

  async updateMacFilter(patch: Partial<NewMacGuardState['macFilter']>): Promise<NewMacGuardState> {
    if (patch.enabled !== undefined) {
      await api('/api/filter', { action: patch.enabled ? 'enable' : 'disable' });
    }
    if (patch.mode !== undefined) {
      await api('/api/filter', { action: patch.mode === 'whitelist' ? 'whitelist' : 'blacklist' });
    }
    return fetchNewState();
  },

  /** Règles récurrentes : persistées localement (le moteur n'a pas d'ordonnanceur de ce type). */
  async addScheduleRule(rule: Omit<ScheduleRule, 'id'>): Promise<NewMacGuardState> {
    const created: ScheduleRule = { ...rule, id: `sch-${Date.now()}` };
    saveRules([created, ...loadRules()]);
    if (!lastOldState) return fetchNewState();
    return toNewState(lastOldState, lastLatencyMs);
  },

  async toggleScheduleRule(id: string): Promise<NewMacGuardState> {
    saveRules(loadRules().map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
    if (!lastOldState) return fetchNewState();
    return toNewState(lastOldState, lastLatencyMs);
  },

  async deleteScheduleRule(id: string): Promise<NewMacGuardState> {
    saveRules(loadRules().filter((r) => r.id !== id));
    if (!lastOldState) return fetchNewState();
    return toNewState(lastOldState, lastLatencyMs);
  },

  async updateTethering(patch: Partial<NewMacGuardState['tethering']>): Promise<NewMacGuardState> {
    const localPatch: LocalSettings = {};
    if (patch.enabled !== undefined) localPatch.tetheringEnabled = patch.enabled;
    if (patch.sensitivity !== undefined) localPatch.sensitivity = patch.sensitivity;
    if (patch.ttlThreshold !== undefined) localPatch.ttlThreshold = patch.ttlThreshold;
    if (patch.connectionSpikeThreshold !== undefined) {
      localPatch.connectionSpikeThreshold = patch.connectionSpikeThreshold;
    }
    // trafficSourceAvailable est dérivé de l'état réel : jamais forcé par l'UI.
    saveLocalSettings(localPatch);
    if (!lastOldState) return fetchNewState();
    return toNewState(lastOldState, lastLatencyMs);
  },

  async updateWifiPassword(band: SsidBand, newPassword: string): Promise<NewMacGuardState> {
    if (newPassword.length < 8 || newPassword.length > 63) {
      throw new Error('Le mot de passe Wi-Fi doit contenir entre 8 et 63 caractères.');
    }
    const { old } = await loadOld();
    const targetInternal = internalForBand(old, band);
    if (!targetInternal) throw new Error('Réseau Wi-Fi introuvable pour cette bande.');
    await api('/api/wifi/password', { ssid: targetInternal, password: newPassword });
    return fetchNewState();
  },

  async updateSettings(patch: Partial<AppSettings>): Promise<NewMacGuardState> {
    if (patch.globalDeviceLimit !== undefined) {
      const limit = Math.max(1, Math.trunc(Number(patch.globalDeviceLimit) || 1));
      await api('/api/limit', { limit });
    }
    const localPatch: LocalSettings = {};
    if (patch.theme !== undefined) {
      localPatch.theme = patch.theme;
      try {
        localStorage.setItem(
          LEGACY_THEME_KEY,
          patch.theme === 'system' ? 'auto' : patch.theme,
        );
      } catch {
        // ignore
      }
    }
    if (patch.expiryWarningHours !== undefined) localPatch.expiryWarningHours = patch.expiryWarningHours;
    if (patch.localNotifications !== undefined) localPatch.localNotifications = patch.localNotifications;
    if (patch.pinEnabled !== undefined) localPatch.pinEnabled = patch.pinEnabled;
    if (patch.pinCode !== undefined) localPatch.pinCode = patch.pinCode;
    if (patch.managers !== undefined) localPatch.managers = patch.managers;
    if (patch.routerUrl !== undefined) localPatch.routerUrl = patch.routerUrl;
    if (patch.routerUsername !== undefined) localPatch.routerUsername = patch.routerUsername;
    if (patch.routerLockTimeoutSec !== undefined) localPatch.routerLockTimeoutSec = patch.routerLockTimeoutSec;
    saveLocalSettings(localPatch);
    return fetchNewState();
  },

  /** Effacement local de l'affichage du journal (aucune route moteur ne purge la base). */
  async clearHistory(): Promise<NewMacGuardState> {
    try {
      localStorage.setItem(HISTORY_CLEARED_KEY, new Date().toISOString());
    } catch {
      // ignore
    }
    if (!lastOldState) return fetchNewState();
    return toNewState(lastOldState, lastLatencyMs);
  },

  async runDiagnostics(): Promise<NewMacGuardState> {
    return fetchNewState();
  },
};

function ssidForBand(old: OldMacGuardState, ssidValue: string): SsidInfo {
  return (
    old.router.ssids.find((s) => s.internal === ssidValue || s.name === ssidValue) || {
      internal: ssidValue,
      name: ssidValue,
      band: ssidValue,
      enabled: true,
    }
  );
}
