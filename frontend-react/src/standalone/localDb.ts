/**
 * Base locale de l'application autonome (portage de macguard/db.py).
 *
 * Stockee dans le stockage local de l'application (localStorage sur Android,
 * isole dans le bac a sable de l'app). Contient :
 *   - devices           : appareils connus (autorises, en attente, refuses...) ;
 *   - events            : journal des actions ;
 *   - settings          : reglages persistants (limite, seuil, decouverte...) ;
 *   - expirations       : fins d'acces programmees / forfaits ;
 *   - traffic_history   : historique de consommation.
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

export type DeviceStatus =
  | 'pending'
  | 'allowed'
  | 'denied'
  | 'blocked'
  | 'removed'
  | 'expired';

export const STATUS_PENDING: DeviceStatus = 'pending';
export const STATUS_ALLOWED: DeviceStatus = 'allowed';
export const STATUS_DENIED: DeviceStatus = 'denied';
export const STATUS_BLOCKED: DeviceStatus = 'blocked';
export const STATUS_REMOVED: DeviceStatus = 'removed';
export const STATUS_EXPIRED: DeviceStatus = 'expired';

/** Statuts qui ne sont plus proposes a l'utilisateur. */
export const CLOSED_STATUSES: DeviceStatus[] = [STATUS_DENIED, STATUS_BLOCKED, STATUS_REMOVED];
/** Statuts qu'il ne faut pas remonter comme nouveaux appareils a valider. */
export const NON_PENDING_STATUSES: DeviceStatus[] = [...CLOSED_STATUSES, STATUS_EXPIRED];

export const ACTION_DETECTED = 'detected';
export const ACTION_ALLOWED = 'allowed';
export const ACTION_DENIED = 'denied';
export const ACTION_REMOVED = 'removed';
export const ACTION_BLOCKED = 'blocked';
export const ACTION_LIMIT = 'limit_reached';
export const ACTION_ERROR = 'error';
export const ACTION_INFO = 'info';
export const ACTION_TETHERING = 'tethering';

/** Horodatage ISO 8601 en UTC, a la seconde (meme format que Python). */
export function utcNow(date: Date = new Date()): string {
  return isoUtcSeconds(date);
}

export function isoUtcSeconds(date: Date): string {
  const base = date.toISOString().replace(/\.\d{3}Z$/, '');
  return `${base}+00:00`;
}

export function isoUtcMs(date: Date): string {
  const base = date.toISOString().replace(/\.\d{3}Z$/, '');
  return `${base}+00:00`;
}

export interface DeviceRow {
  id: number;
  mac: string;
  ssid: string;
  name: string;
  vendor: string;
  status: DeviceStatus;
  first_seen: string;
  last_seen: string | null;
  last_connected: string | null;
  authorized_at: string;
  source: string;
  router_domain: string;
  notes: string;
}

export interface EventRow {
  id: number;
  ts: string;
  action: string;
  mac: string;
  ssid: string;
  name: string;
  detail: string;
}

export interface ExpirationRow {
  mac: string;
  ssid: string;
  authorized_at: string;
  expires_at: string;
  budget_seconds: number;
  used_seconds: number;
}

export interface TrafficHistoryRow {
  id: number;
  mac: string;
  ssid: string;
  timestamp_iso: string;
  rx_bytes: number;
  tx_bytes: number;
  total_bytes: number;
}

interface Snapshot {
  devices: DeviceRow[];
  events: EventRow[];
  settings: Record<string, unknown>;
  expirations: ExpirationRow[];
  traffic_history: TrafficHistoryRow[];
  seq: { device: number; event: number; traffic: number };
}

const MAX_EVENTS = 500;
const MAX_TRAFFIC_HISTORY = 1500;

function emptySnapshot(): Snapshot {
  return {
    devices: [],
    events: [],
    settings: {},
    expirations: [],
    traffic_history: [],
    seq: { device: 0, event: 0, traffic: 0 },
  };
}

function rowKey(mac: string, ssid: string): string {
  return `${mac}|${ssid}`;
}

export interface UpsertDeviceOptions {
  name?: string | null;
  vendor?: string | null;
  status?: DeviceStatus | null;
  source?: string | null;
  router_domain?: string | null;
  connected?: boolean | null;
  authorized_at?: string | null;
}

export interface TrafficHistoryFilter {
  mac?: string;
  ssid?: string;
  hours?: number | null;
}

export class LocalDatabase {
  private readonly storage: StorageLike;
  private readonly storageKey: string;
  private data: Snapshot;

  constructor(storage: StorageLike, storageKey = 'mgk.localdb.v1') {
    this.storage = storage;
    this.storageKey = storageKey;
    this.data = this.load();
  }

  private load(): Snapshot {
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return emptySnapshot();
      const parsed = JSON.parse(raw) as Partial<Snapshot>;
      const base = emptySnapshot();
      return {
        devices: Array.isArray(parsed.devices) ? parsed.devices : base.devices,
        events: Array.isArray(parsed.events) ? parsed.events : base.events,
        settings:
          parsed.settings && typeof parsed.settings === 'object'
            ? parsed.settings
            : base.settings,
        expirations: Array.isArray(parsed.expirations)
          ? parsed.expirations
          : base.expirations,
        traffic_history: Array.isArray(parsed.traffic_history)
          ? parsed.traffic_history
          : base.traffic_history,
        seq: {
          device: Number(parsed.seq?.device) || 0,
          event: Number(parsed.seq?.event) || 0,
          traffic: Number(parsed.seq?.traffic) || 0,
        },
      };
    } catch {
      return emptySnapshot();
    }
  }

  private save(): void {
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.data));
    } catch {
      // stockage plein ou indisponible : on continue en memoire
    }
  }

  /* ------------------------------------------------------------ devices */

  upsertDevice(
    mac: string,
    ssid: string,
    options: UpsertDeviceOptions = {},
  ): number {
    const now = utcNow();
    const existing = this.data.devices.find(
      (d) => d.mac === mac && d.ssid === ssid,
    );
    const {
      name = null,
      vendor = null,
      status = null,
      source = null,
      router_domain = null,
      connected = null,
      authorized_at = null,
    } = options;

    if (!existing) {
      const finalStatus: DeviceStatus = status || STATUS_PENDING;
      let authorized = authorized_at;
      if (authorized === null) {
        authorized = finalStatus === STATUS_ALLOWED ? now : '';
      }
      this.data.seq.device += 1;
      const row: DeviceRow = {
        id: this.data.seq.device,
        mac,
        ssid,
        name: name || '',
        vendor: vendor || '',
        status: finalStatus,
        first_seen: now,
        last_seen: now,
        last_connected: connected ? now : null,
        authorized_at: authorized,
        source: source || 'routeur',
        router_domain: router_domain || '',
        notes: '',
      };
      this.data.devices.push(row);
      this.save();
      return row.id;
    }

    existing.last_seen = now;
    if (name !== null) existing.name = name;
    if (vendor !== null) existing.vendor = vendor;
    if (status !== null) existing.status = status;
    if (source !== null) existing.source = source;
    if (router_domain !== null) existing.router_domain = router_domain;
    if (connected) existing.last_connected = now;
    if (authorized_at !== null) existing.authorized_at = authorized_at;
    this.save();
    return existing.id;
  }

  setDeviceStatus(mac: string, ssid: string, status: DeviceStatus): void {
    const row = this.data.devices.find((d) => d.mac === mac && d.ssid === ssid);
    if (!row) return;
    row.status = status;
    this.save();
  }

  setDeviceName(mac: string, ssid: string, name: string): void {
    const row = this.data.devices.find((d) => d.mac === mac && d.ssid === ssid);
    if (!row) return;
    row.name = name;
    this.save();
  }

  getDevice(mac: string, ssid: string): DeviceRow | null {
    const row = this.data.devices.find((d) => d.mac === mac && d.ssid === ssid);
    return row ? { ...row } : null;
  }

  listDevices(status?: DeviceStatus | null): DeviceRow[] {
    const collator = (a: string, b: string) =>
      a.toLowerCase().localeCompare(b.toLowerCase());
    const rows = status
      ? this.data.devices.filter((d) => d.status === status)
      : this.data.devices.slice();
    rows.sort((a, b) => {
      if (!status && a.status !== b.status) return a.status.localeCompare(b.status);
      const byName = collator(a.name || '', b.name || '');
      return byName !== 0 ? byName : a.mac.localeCompare(b.mac);
    });
    return rows.map((row) => ({ ...row }));
  }

  deleteDevice(mac: string, ssid: string): void {
    this.data.devices = this.data.devices.filter(
      (d) => !(d.mac === mac && d.ssid === ssid),
    );
    this.save();
  }

  countByStatus(status: DeviceStatus): number {
    return this.data.devices.filter((d) => d.status === status).length;
  }

  /* ------------------------------------------------------------ events */

  logEvent(
    action: string,
    fields: { mac?: string; ssid?: string; name?: string; detail?: string } = {},
  ): void {
    this.data.seq.event += 1;
    this.data.events.push({
      id: this.data.seq.event,
      ts: utcNow(),
      action,
      mac: fields.mac || '',
      ssid: fields.ssid || '',
      name: fields.name || '',
      detail: fields.detail || '',
    });
    if (this.data.events.length > MAX_EVENTS) {
      this.data.events = this.data.events.slice(-MAX_EVENTS);
    }
    this.save();
  }

  /** Evenements les plus recents d'abord (comme ORDER BY id DESC LIMIT ?). */
  listEvents(limit = 100): EventRow[] {
    return this.data.events
      .slice(-Math.max(0, limit))
      .reverse()
      .map((row) => ({ ...row }));
  }

  /* ------------------------------------------------------------ settings */

  getSetting<T = unknown>(key: string, fallback: T | undefined = undefined): T | undefined {
    if (!Object.prototype.hasOwnProperty.call(this.data.settings, key)) {
      return fallback;
    }
    return this.data.settings[key] as T;
  }

  setSetting(key: string, value: unknown): void {
    this.data.settings[key] = value;
    this.save();
  }

  /* ------------------------------------------------------------ expirations */

  upsertExpiration(
    mac: string,
    ssid: string,
    authorizedAt: string,
    expiresAt: string,
    options: { budget_seconds?: number; used_seconds?: number } = {},
  ): void {
    const budget = Math.max(0, Math.trunc(Number(options.budget_seconds) || 0));
    const used = Math.max(0, Math.trunc(Number(options.used_seconds) || 0));
    const row = this.data.expirations.find(
      (e) => e.mac === mac && e.ssid === ssid,
    );
    if (row) {
      row.authorized_at = authorizedAt;
      row.expires_at = expiresAt;
      row.budget_seconds = budget;
      row.used_seconds = used;
    } else {
      this.data.expirations.push({
        mac,
        ssid,
        authorized_at: authorizedAt,
        expires_at: expiresAt,
        budget_seconds: budget,
        used_seconds: used,
      });
    }
    this.save();
  }

  updateExpirationUsed(mac: string, ssid: string, usedSeconds: number): void {
    const row = this.data.expirations.find(
      (e) => e.mac === mac && e.ssid === ssid,
    );
    if (!row) return;
    row.used_seconds = Math.max(0, Math.trunc(usedSeconds));
    this.save();
  }

  getExpiration(mac: string, ssid: string): ExpirationRow | null {
    const row = this.data.expirations.find(
      (e) => e.mac === mac && e.ssid === ssid,
    );
    return row ? { ...row } : null;
  }

  listExpirations(): ExpirationRow[] {
    return this.data.expirations
      .slice()
      .sort((a, b) =>
        a.expires_at !== b.expires_at
          ? a.expires_at.localeCompare(b.expires_at)
          : rowKey(a.mac, a.ssid).localeCompare(rowKey(b.mac, b.ssid)),
      )
      .map((row) => ({ ...row }));
  }

  deleteExpiration(mac: string, ssid: string): void {
    const before = this.data.expirations.length;
    this.data.expirations = this.data.expirations.filter(
      (e) => !(e.mac === mac && e.ssid === ssid),
    );
    if (this.data.expirations.length !== before) this.save();
  }

  /* ------------------------------------------------------------ trafic */

  upsertTrafficHistory(
    mac: string,
    ssid: string,
    timestampIso: string,
    rxBytes: number,
    txBytes: number,
    totalBytes: number,
  ): void {
    this.data.seq.traffic += 1;
    this.data.traffic_history.push({
      id: this.data.seq.traffic,
      mac,
      ssid,
      timestamp_iso: timestampIso,
      rx_bytes: Math.trunc(rxBytes) || 0,
      tx_bytes: Math.trunc(txBytes) || 0,
      total_bytes: Math.trunc(totalBytes) || 0,
    });
    if (this.data.traffic_history.length > MAX_TRAFFIC_HISTORY) {
      this.data.traffic_history = this.data.traffic_history.slice(-MAX_TRAFFIC_HISTORY);
    }
    this.save();
  }

  getTrafficHistory(filter: TrafficHistoryFilter = {}): Array<Omit<TrafficHistoryRow, 'id'>> {
    const { mac, ssid, hours } = filter;
    let cutoff = '';
    if (hours !== undefined && hours !== null && Number.isFinite(Number(hours))) {
      cutoff = isoUtcSeconds(new Date(Date.now() - Number(hours) * 3600 * 1000));
    }
    return this.data.traffic_history
      .filter((row) => {
        if (mac && row.mac !== mac) return false;
        if (ssid && row.ssid !== ssid) return false;
        if (cutoff && row.timestamp_iso < cutoff) return false;
        return true;
      })
      .slice()
      .sort((a, b) => b.timestamp_iso.localeCompare(a.timestamp_iso))
      .map(({ id: _id, ...rest }) => rest);
  }

  deleteTrafficHistory(mac: string, ssid?: string): void {
    this.data.traffic_history = this.data.traffic_history.filter(
      (row) => !(row.mac === mac && (!ssid || row.ssid === ssid)),
    );
    this.save();
  }

  /** Efface tout (utile pour les tests). */
  reset(): void {
    this.data = emptySnapshot();
    this.save();
  }
}
