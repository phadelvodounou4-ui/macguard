/**
 * Logique metier du mode autonome (portage de macguard/service.py).
 *
 * Fait le lien entre la box (source de verite pour la liste blanche) et la
 * base locale (historique, decisions, fins d'acces, forfaits).
 */

import {
  ACTION_ALLOWED,
  ACTION_BLOCKED,
  ACTION_DENIED,
  ACTION_ERROR,
  ACTION_INFO,
  ACTION_LIMIT,
  ACTION_REMOVED,
  ACTION_TETHERING,
  CLOSED_STATUSES,
  NON_PENDING_STATUSES,
  STATUS_ALLOWED,
  STATUS_BLOCKED,
  STATUS_DENIED,
  STATUS_EXPIRED,
  STATUS_PENDING,
  STATUS_REMOVED,
  utcNow,
} from './localDb.ts';
import type {
  DeviceRow,
  DeviceStatus,
  ExpirationRow,
  LocalDatabase,
} from './localDb.ts';
import { LimitReachedError, RouterError } from './errors.ts';
import {
  describeVendor,
  isLocallyAdministered,
  looksRandomized,
} from './oui.ts';
import { isValidMac, normalizeMac } from './parsing.ts';
import type {
  DeviceTraffic,
  FilterState,
  LanDevice,
  SsidInfo,
  WlanRadioConfig,
  WhitelistEntry,
} from './parsing.ts';
import type { RouterClient } from './routerClient.ts';

/** Limite technique du routeur : 8 entrees de liste blanche par SSID. */
export const ROUTER_MAX_ENTRIES_PER_SSID = 8;

/** Seuil par defaut de detection d'une consommation elevee (Mo / intervalle). */
export const DEFAULT_HEAVY_USAGE_THRESHOLD_MB = 10;

export interface ServiceConfig {
  maxDevices: number;
  pollInterval: number;
  discoveryWindow: number;
}

export interface Candidate {
  mac: string;
  ssid: string;
  name: string;
  vendor: string;
  ip_address: string;
  status: string;
  last_seen: string;
  hostname: string;
  source: string;
  is_private_mac: boolean;
  is_randomized: boolean;
  authorized_bands: string[];
  is_roaming: boolean;
}

export interface AuthorizedDevice {
  mac: string;
  ssid: string;
  name: string;
  vendor: string;
  ip_address: string;
  connected: boolean;
  last_seen: string;
  router_domain: string;
}

export interface ExpirationDict {
  mac: string;
  ssid: string;
  authorized_at: string;
  expires_at: string;
  budget_seconds: number;
  used_seconds: number;
  forfait: boolean;
  expired: boolean;
  consumed: boolean;
  valid: boolean;
  remaining_seconds: number;
  name?: string;
  vendor?: string;
}

export interface TetheringAlert {
  active: boolean;
  mac: string;
  name: string;
  ip_address: string;
  total_bytes: number;
  detail: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Analyse une date ISO stockee, en supposant UTC si aucun fuseau n'est indique. */
export function parseIsoUtc(value: string): Date {
  const text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(text)) {
    return new Date(`${text}Z`);
  }
  return new Date(text);
}

/** Analyse une date/heure locale (saisie datetime-local). */
export function parseMoment(value: string | null | undefined): Date {
  const raw = String(value ?? '').trim();
  if (!raw) throw new Error("Renseignez la date et l'heure de fin.");
  const text = raw.includes('T') ? raw : raw.replace(' ', 'T');

  const localMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (localMatch) {
    const [, ys, mos, ds, hs, mis, ss] = localMatch;
    const year = Number(ys);
    const month = Number(mos);
    const day = Number(ds);
    const hour = Number(hs);
    const minute = Number(mis);
    const second = ss ? Number(ss) : 0;
    const moment = new Date(year, month - 1, day, hour, minute, second, 0);
    const valid =
      moment.getFullYear() === year &&
      moment.getMonth() === month - 1 &&
      moment.getDate() === day &&
      hour >= 0 && hour <= 23 &&
      minute >= 0 && minute <= 59 &&
      second >= 0 && second <= 59;
    if (!valid) throw new Error('Date/heure invalide : utilisez le format date et heure.');
    return moment;
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Date/heure invalide : utilisez le format date et heure.');
  }
  parsed.setMilliseconds(0);
  return parsed;
}

/** Formate un horodatage stocke pour l'affichage (heure locale du telephone). */
export function formatMoment(value: string | null | undefined): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const moment = parseIsoUtc(text);
  if (Number.isNaN(moment.getTime())) return text;
  return `${pad2(moment.getDate())}/${pad2(moment.getMonth() + 1)}/${moment.getFullYear()} à ${pad2(moment.getHours())}:${pad2(moment.getMinutes())}`;
}

function formatHours(seconds: number): string {
  const hours = seconds / 3600;
  // comme Python :g : pas de zeros inutiles
  return String(Number(hours.toFixed(6)));
}

export class Expiration {
  mac: string;
  ssid: string;
  authorized_at: string;
  expires_at: string;
  budget_seconds: number;
  used_seconds: number;

  constructor(init: {
    mac: string;
    ssid: string;
    authorized_at: string;
    expires_at: string;
    budget_seconds?: number;
    used_seconds?: number;
  }) {
    this.mac = init.mac;
    this.ssid = init.ssid;
    this.authorized_at = init.authorized_at;
    this.expires_at = init.expires_at;
    this.budget_seconds = Number(init.budget_seconds) || 0;
    this.used_seconds = Number(init.used_seconds) || 0;
  }

  static fromRow(row: ExpirationRow): Expiration {
    return new Expiration({
      mac: row.mac,
      ssid: row.ssid,
      authorized_at: row.authorized_at,
      expires_at: row.expires_at,
      budget_seconds: row.budget_seconds,
      used_seconds: row.used_seconds,
    });
  }

  private expiresDate(): Date {
    const moment = parseIsoUtc(this.expires_at);
    return Number.isNaN(moment.getTime()) ? new Date(0) : moment;
  }

  isExpired(now: Date): boolean {
    return this.expiresDate().getTime() <= now.getTime();
  }

  isConsumed(_now: Date): boolean {
    if (this.budget_seconds <= 0) return false;
    return this.used_seconds >= this.budget_seconds;
  }

  isValid(now: Date): boolean {
    if (this.isExpired(now)) return false;
    if (this.isConsumed(now)) return false;
    return true;
  }

  remainingSeconds(now: Date): number {
    if (this.budget_seconds > 0) {
      return Math.max(0, Math.trunc(this.budget_seconds - this.used_seconds));
    }
    return Math.max(0, Math.floor((this.expiresDate().getTime() - now.getTime()) / 1000));
  }

  toDict(now: Date): ExpirationDict {
    return {
      mac: this.mac,
      ssid: this.ssid,
      authorized_at: this.authorized_at,
      expires_at: this.expires_at,
      budget_seconds: this.budget_seconds,
      used_seconds: this.used_seconds,
      forfait: this.budget_seconds > 0,
      expired: this.isExpired(now),
      consumed: this.isConsumed(now),
      valid: this.isValid(now),
      remaining_seconds: this.remainingSeconds(now),
    };
  }
}

export class MacGuardService {
  readonly client: RouterClient;
  readonly db: LocalDatabase;
  readonly config: ServiceConfig;

  private discoveryStartedAt: number | null = null;
  private discoveryDuration = 0;
  private usageSamples = new Map<string, Date>();
  private expirationErrors = new Map<string, string>();
  private trafficPrev: Record<string, DeviceTraffic> = {};
  private trafficInitialized = false;
  private lastTetheringMac: string | null = null;
  private tetheringAlert: TetheringAlert = {
    active: false,
    mac: '',
    name: '',
    ip_address: '',
    total_bytes: 0,
    detail: '',
  };

  constructor(client: RouterClient, db: LocalDatabase, config: ServiceConfig) {
    this.client = client;
    this.db = db;
    this.config = config;
    const storedMonitoring = db.getSetting<unknown>('monitoring_enabled');
    const shouldInit = typeof storedMonitoring === 'boolean' ? storedMonitoring : true;
    if (typeof storedMonitoring !== 'boolean') {
      db.setSetting('monitoring_enabled', shouldInit);
    }
    this.restoreDiscoveryState();
  }

  private key(mac: string, ssid: string): string {
    return `${mac}|${ssid}`;
  }

  /* ------------------------------------------------------------ reglages */

  getLimit(): number {
    const stored = this.db.getSetting<unknown>('max_devices');
    if (typeof stored === 'number' && Number.isFinite(stored)) return Math.trunc(stored);
    return this.config.maxDevices;
  }

  setLimit(limit: number): number {
    const value = Math.max(1, Math.trunc(Number(limit) || 1));
    this.db.setSetting('max_devices', value);
    this.db.logEvent(ACTION_INFO, {
      detail: `Limite d'appareils autorisés : ${value}`,
    });
    return value;
  }

  getHeavyUsageThresholdMb(): number {
    const stored = this.db.getSetting<unknown>('heavy_usage_threshold_mb');
    if (typeof stored === 'number' && Number.isFinite(stored) && stored > 0) {
      return Math.trunc(stored);
    }
    return DEFAULT_HEAVY_USAGE_THRESHOLD_MB;
  }

  setHeavyUsageThresholdMb(thresholdMb: number): number {
    const value = Math.max(1, Math.trunc(Number(thresholdMb) || 1));
    this.db.setSetting('heavy_usage_threshold_mb', value);
    this.db.logEvent(ACTION_INFO, {
      detail: `Seuil d'alerte consommation élevée : ${value} Mo / intervalle`,
    });
    return value;
  }

  /* ------------------------------------------------------------ lecture */

  getWhitelist(): Promise<WhitelistEntry[]> {
    return this.client.getWhitelist();
  }

  getFilterState(): Promise<FilterState> {
    return this.client.getFilterState();
  }

  getRouterDevices(): Promise<LanDevice[]> {
    return this.client.getLanDevices();
  }

  getSsids(): Promise<SsidInfo[]> {
    return this.client.getSsids();
  }

  async getWifiRadios(): Promise<Array<{ internal: string; name: string; band: string; enabled: boolean; password: string }>> {
    const radios = await this.client.getWifiRadios();
    return radios.map((r) => ({
      internal: `SSID-${r.instance}`,
      name: r.ssid,
      band: r.instance === 1 ? '2.4 GHz' : r.instance === 5 ? '5 GHz' : `SSID-${r.instance}`,
      enabled: r.enabled,
      password: r.password || '',
    }));
  }

  async setWifiPassword(ssidInternal: string, newPassword: string): Promise<void> {
    const wanted = String(ssidInternal || '').trim().toUpperCase();
    const radios = await this.client.getWifiRadios();
    const radio = radios.find((r) => `SSID-${r.instance}`.toUpperCase() === wanted || r.ssid.toUpperCase() === wanted);
    if (!radio) {
      throw new Error(`Réseau Wi-Fi introuvable: ${ssidInternal}`);
    }
    await this.client.setWifiPassword(radio, newPassword);
    this.db.logEvent(ACTION_INFO, {
      ssid: `SSID-${radio.instance}`,
      name: radio.ssid,
      detail: 'Mot de passe Wi-Fi modifié depuis MacGuard.',
    });
  }

  getTrafficStats(): Promise<Record<string, DeviceTraffic>> {
    return this.client.getTrafficStats();
  }

  /* ------------------------------------------------------------ partage de connexion */

  /**
   * Consigne un nouveau releve de trafic et recalcule l'alerte de
   * consommation elevee (partage de connexion suspecte).
   */
  updateTraffic(traffic: Record<string, DeviceTraffic>): void {
    const firstSample = !this.trafficInitialized;
    const previousTraffic = this.trafficPrev;
    this.trafficPrev = { ...traffic };
    this.trafficInitialized = true;
    if (firstSample) return;

    this.tetheringAlert = this.detectTethering(traffic, previousTraffic);
    const alert = this.tetheringAlert;
    if (alert.active && alert.mac !== this.lastTetheringMac) {
      this.lastTetheringMac = alert.mac;
      try {
        this.db.logEvent(ACTION_TETHERING, {
          mac: alert.mac,
          name: '',
          detail: alert.detail || 'Partage de connexion suspecté.',
        });
      } catch {
        // journal indisponible
      }
    }
    if (!alert.active) this.lastTetheringMac = null;
  }

  getTetheringAlert(): TetheringAlert {
    return { ...this.tetheringAlert };
  }

  private detectTethering(
    traffic: Record<string, DeviceTraffic>,
    previousTraffic: Record<string, DeviceTraffic>,
  ): TetheringAlert {
    const alert: TetheringAlert = {
      active: false,
      mac: '',
      name: '',
      ip_address: '',
      total_bytes: 0,
      detail: '',
    };
    const devices = Object.values(traffic);
    if (devices.length === 0) return alert;

    const thresholdMb = this.getHeavyUsageThresholdMb();
    const thresholdBytes = thresholdMb * 1024 * 1024;
    const suspects: Array<{ device: DeviceTraffic; delta: number }> = [];
    for (const device of devices) {
      const previous = previousTraffic[device.mac];
      const before = previous ? previous.total_bytes : 0;
      const delta = Math.max(0, (device.total_bytes || 0) - before);
      if (delta < thresholdBytes) continue;
      suspects.push({ device, delta });
    }
    if (suspects.length === 0) return alert;

    suspects.sort((a, b) => b.delta - a.delta);
    const { device, delta } = suspects[0];
    const deltaMb = delta / (1024 * 1024);
    return {
      active: true,
      mac: device.mac,
      name: '',
      ip_address: '',
      total_bytes: device.total_bytes || 0,
      detail: `${device.mac} : +${deltaMb.toFixed(1)} Mo en un intervalle (seuil ${thresholdMb} Mo).`,
    };
  }

  /* ------------------------------------------------------------ limites */

  effectiveLimit(): [number, number] {
    return [this.getLimit(), ROUTER_MAX_ENTRIES_PER_SSID];
  }

  /* ------------------------------------------------------------ listes */

  async authorizedDevices(cache?: {
    entries?: WhitelistEntry[];
    lanDevices?: LanDevice[];
  }): Promise<AuthorizedDevice[]> {
    const entries = cache?.entries ?? (await this.client.getWhitelist());
    const lanDevices = cache?.lanDevices ?? (await this.client.getLanDevices());
    const devices = new Map<string, LanDevice>();
    for (const device of lanDevices) {
      if (!devices.has(device.mac)) devices.set(device.mac, device);
    }

    const result: AuthorizedDevice[] = [];
    for (const entry of entries) {
      const device = devices.get(entry.mac);
      const name = entry.device_name || (device ? device.hostname : '') || entry.mac;
      result.push({
        mac: entry.mac,
        ssid: entry.ssid,
        name,
        vendor: describeVendor(entry.mac),
        ip_address: device ? device.ip_address : '',
        connected: Boolean(device && device.isOnline),
        last_seen: device ? device.last_seen : '',
        router_domain: entry.domain,
      });
    }
    return result;
  }

  async pendingDevices(cache?: {
    entries?: WhitelistEntry[];
    lanDevices?: LanDevice[];
  }): Promise<Candidate[]> {
    const entries = cache?.entries ?? (await this.client.getWhitelist());
    const lanDevices = cache?.lanDevices ?? (await this.client.getLanDevices());
    const whitelisted = new Set<string>();
    const authorizedBands = new Map<string, string[]>();
    for (const entry of entries) {
      whitelisted.add(this.key(entry.mac, entry.ssid));
      const bands = authorizedBands.get(entry.mac);
      if (bands) bands.push(entry.ssid);
      else authorizedBands.set(entry.mac, [entry.ssid]);
    }

    const candidates: Candidate[] = [];
    for (const device of lanDevices) {
      const ssid = device.ssid || 'SSID-1';
      if (whitelisted.has(this.key(device.mac, ssid))) continue;
      const known = this.db.getDevice(device.mac, ssid);
      if (known && NON_PENDING_STATUSES.includes(known.status)) continue;
      const otherSsids = authorizedBands.get(device.mac) || [];
      candidates.push({
        mac: device.mac,
        ssid,
        name: device.alias || device.hostname || '',
        vendor: describeVendor(device.mac),
        ip_address: device.ip_address,
        status: device.status,
        last_seen: device.last_seen,
        hostname: device.hostname,
        source: 'routeur',
        is_private_mac: isLocallyAdministered(device.mac),
        is_randomized: looksRandomized(device.mac),
        authorized_bands: otherSsids,
        is_roaming: otherSsids.length > 0,
      });
    }

    // Les appareils "en attente" deja connus (session precedente) remontent aussi.
    for (const row of this.db.listDevices(STATUS_PENDING)) {
      if (candidates.some((candidate) => candidate.mac === row.mac)) continue;
      candidates.push({
        mac: row.mac,
        ssid: row.ssid,
        name: row.name,
        vendor: row.vendor || describeVendor(row.mac),
        ip_address: '',
        status: '',
        last_seen: '',
        hostname: '',
        source: row.source,
        is_private_mac: isLocallyAdministered(row.mac),
        is_randomized: looksRandomized(row.mac),
        authorized_bands: authorizedBands.get(row.mac) || [],
        is_roaming: (authorizedBands.get(row.mac) || []).length > 0,
      });
    }
    return candidates;
  }

  /* ------------------------------------------------------------ ecriture */

  private async countAuthorizedDevices(): Promise<number> {
    return new Set((await this.client.getWhitelist()).map((entry) => entry.mac)).size;
  }

  private async countEntriesForSsid(ssid: string): Promise<number> {
    return (await this.client.getWhitelist()).filter((entry) => entry.ssid === ssid).length;
  }

  /** Autorise un appareil : l'ajoute a la liste blanche du routeur. */
  async authorize(mac: string, ssid: string, name = ''): Promise<Record<string, unknown>> {
    mac = normalizeMac(mac);
    const entries = await this.client.getWhitelist();

    const existing = entries.find((e) => e.mac === mac && e.ssid === ssid);
    if (existing) {
      // Une autorisation explicite rend l'acces permanent.
      this.db.deleteExpiration(mac, ssid);
      if (name && name !== existing.device_name) {
        await this.client.updateWhitelistEntry(existing.domain, mac, ssid, name);
        this.db.setDeviceName(mac, ssid, name);
        this.db.logEvent(ACTION_ALLOWED, {
          mac,
          ssid,
          name,
          detail: 'Renommage',
        });
      } else {
        this.db.setDeviceStatus(mac, ssid, STATUS_ALLOWED);
        this.db.logEvent(ACTION_ALLOWED, {
          mac,
          ssid,
          name,
          detail: 'Déjà autorisé (aucune modification)',
        });
      }
      return { status: 'already_allowed', mac, ssid };
    }

    const [limit, routerLimit] = this.effectiveLimit();
    const authorizedDevices = await this.countAuthorizedDevices();
    if (authorizedDevices >= limit) {
      const message =
        `Limite atteinte : ${authorizedDevices}/${limit} appareils autorisés. ` +
        'Augmentez la limite ou retirez un appareil.';
      this.db.logEvent(ACTION_LIMIT, { mac, ssid, name, detail: message });
      throw new LimitReachedError(message);
    }

    const entriesForSsid = await this.countEntriesForSsid(ssid);
    if (entriesForSsid >= routerLimit) {
      const message =
        `Le routeur accepte au maximum ${routerLimit} entrées par SSID ` +
        `(${ssid}). Supprimez une entrée ou utilisez un autre SSID.`;
      this.db.logEvent(ACTION_LIMIT, { mac, ssid, name, detail: message });
      throw new LimitReachedError(message);
    }

    await this.client.addWhitelistEntry(mac, ssid, name);
    this.db.deleteExpiration(mac, ssid);
    const domain = await this.domainFor(mac, ssid);
    this.db.upsertDevice(mac, ssid, {
      name,
      vendor: describeVendor(mac),
      status: STATUS_ALLOWED,
      source: 'manuel',
      router_domain: domain,
      connected: true,
      authorized_at: utcNow(),
    });
    this.db.logEvent(ACTION_ALLOWED, {
      mac,
      ssid,
      name,
      detail: 'Ajouté à la liste blanche du routeur',
    });
    return { status: 'allowed', mac, ssid };
  }

  /** Refuse un appareil : il n'est pas ajoute a la liste blanche. */
  deny(mac: string, ssid: string, reason = ''): void {
    mac = normalizeMac(mac);
    this.db.deleteExpiration(mac, ssid);
    this.db.upsertDevice(mac, ssid, {
      status: STATUS_DENIED,
      vendor: describeVendor(mac),
      source: 'manuel',
    });
    this.db.logEvent(ACTION_DENIED, {
      mac,
      ssid,
      detail: reason || "Refusé par l'utilisateur",
    });
  }

  async remove(mac: string, ssid: string): Promise<void> {
    mac = normalizeMac(mac);
    const entry = (await this.client.getWhitelist()).find(
      (e) => e.mac === mac && e.ssid === ssid,
    );
    if (entry) await this.client.deleteWhitelistEntry(entry.domain);
    const name = entry ? entry.device_name : '';
    this.db.deleteExpiration(mac, ssid);
    this.db.upsertDevice(mac, ssid, {
      name,
      vendor: describeVendor(mac),
      status: STATUS_REMOVED,
    });
    this.db.logEvent(ACTION_REMOVED, {
      mac,
      ssid,
      name,
      detail: 'Retiré de la liste blanche',
    });
  }

  async block(mac: string, ssid: string): Promise<void> {
    mac = normalizeMac(mac);
    const entry = (await this.client.getWhitelist()).find(
      (e) => e.mac === mac && e.ssid === ssid,
    );
    if (entry) await this.client.deleteWhitelistEntry(entry.domain);
    this.db.deleteExpiration(mac, ssid);
    this.db.upsertDevice(mac, ssid, {
      status: STATUS_BLOCKED,
      vendor: describeVendor(mac),
    });
    this.db.logEvent(ACTION_BLOCKED, {
      mac,
      ssid,
      detail: 'Autorisation retirée, appareil marqué comme bloqué',
    });
  }

  async rename(mac: string, ssid: string, name: string): Promise<void> {
    mac = normalizeMac(mac);
    const entry = (await this.client.getWhitelist()).find(
      (e) => e.mac === mac && e.ssid === ssid,
    );
    if (entry) await this.client.updateWhitelistEntry(entry.domain, mac, ssid, name);
    this.db.setDeviceName(mac, ssid, name);
    this.db.logEvent(ACTION_ALLOWED, { mac, ssid, name, detail: 'Renommé' });
  }

  async loginRouter(): Promise<void> {
    await this.client.login();
    this.db.logEvent(ACTION_INFO, { detail: 'Session routeur ouverte (connexion)' });
  }

  /** Ferme la session d'administration du routeur et suspend la surveillance. */
  async logoutRouter(): Promise<void> {
    if (this.discoveryActive) {
      try {
        await this.stopDiscovery();
      } catch {
        // on continue la deconnexion
      }
    }
    this.setMonitoring(false);
    await this.client.logout();
    this.db.logEvent(ACTION_INFO, { detail: 'Session routeur fermée (déconnexion)' });
  }

  setMonitoring(enabled: boolean): void {
    this.db.setSetting('monitoring_enabled', Boolean(enabled));
  }

  get monitoringEnabled(): boolean {
    const stored = this.db.getSetting<unknown>('monitoring_enabled');
    if (typeof stored === 'boolean') return stored;
    return true;
  }

  get routerConnected(): boolean {
    return this.client.isLoggedIn;
  }

  async setFilterEnabled(enabled: boolean): Promise<void> {
    await this.client.setFilterEnabled(enabled);
    this.db.logEvent(ACTION_INFO, {
      detail: `Filtrage MAC ${enabled ? 'activé' : 'désactivé'} sur le routeur`,
    });
  }

  async setPolicy(whitelist: boolean): Promise<void> {
    await this.client.setPolicy(whitelist);
    this.db.logEvent(ACTION_INFO, {
      detail: `Politique du routeur : ${whitelist ? 'liste blanche' : 'liste noire'}`,
    });
  }

  private async domainFor(mac: string, ssid: string): Promise<string> {
    const entry = (await this.client.getWhitelist()).find(
      (e) => e.mac === mac && e.ssid === ssid,
    );
    return entry ? entry.domain : '';
  }

  /* ------------------------------------------------------------ fins d'acces */

  getExpirations(): ExpirationDict[] {
    const result: ExpirationDict[] = [];
    const now = new Date();
    for (const row of this.db.listExpirations()) {
      const device = this.db.getDevice(row.mac, row.ssid);
      const expiration = Expiration.fromRow(row);
      const payload = expiration.toDict(now);
      payload.name = device ? device.name : '';
      payload.vendor = (device && device.vendor) || describeVendor(row.mac);
      result.push(payload);
    }
    return result;
  }

  getExpiration(mac: string, ssid: string): ExpirationRow | null {
    return this.db.getExpiration(normalizeMac(mac), ssid);
  }

  async setExpiration(mac: string, ssid: string, expiresAt: string): Promise<ExpirationDict> {
    mac = normalizeMac(mac);
    if (!isValidMac(mac)) throw new Error('Adresse MAC invalide.');
    ssid = String(ssid || '').trim();
    if (!ssid) throw new Error('Le réseau Wi-Fi (SSID) est obligatoire.');

    const device = this.db.getDevice(mac, ssid);
    if (!device || (device.status !== STATUS_ALLOWED && device.status !== STATUS_EXPIRED)) {
      throw new Error(
        "Seul un appareil autorisé (ou expiré) peut recevoir une fin d'accès.",
      );
    }

    const moment = parseMoment(expiresAt);
    if (moment.getTime() <= Date.now()) {
      throw new Error('La date de fin doit être dans le futur.');
    }

    const previous = this.db.getExpiration(mac, ssid);
    const authorizedAt =
      (previous && previous.authorized_at) || device.authorized_at || utcNow();
    const iso = moment.toISOString().replace(/\.\d{3}Z$/, '+00:00');
    this.db.upsertExpiration(mac, ssid, authorizedAt, iso, {
      budget_seconds: 0,
      used_seconds: 0,
    });
    this.db.logEvent(ACTION_INFO, {
      mac,
      ssid,
      name: device.name || '',
      detail: `Fin d'accès programmée le ${formatMoment(iso)}`,
    });
    await this.applyExpirations({ forceAllow: [[mac, ssid]] });
    return this.getExpirationDict(mac, ssid);
  }

  private getExpirationDict(mac: string, ssid: string): ExpirationDict {
    const row = this.getExpiration(mac, ssid);
    if (!row) return {} as ExpirationDict;
    const device = this.db.getDevice(row.mac, row.ssid);
    const payload = Expiration.fromRow(row).toDict(new Date());
    payload.name = device ? device.name : '';
    payload.vendor = (device && device.vendor) || describeVendor(row.mac);
    return payload;
  }

  async setForfait(
    mac: string,
    ssid: string,
    budgetSeconds: number,
    validSeconds: number,
  ): Promise<ExpirationDict> {
    mac = normalizeMac(mac);
    if (!isValidMac(mac)) throw new Error('Adresse MAC invalide.');
    ssid = String(ssid || '').trim();
    if (!ssid) throw new Error('Le réseau Wi-Fi (SSID) est obligatoire.');
    const budget = Math.max(60, Math.trunc(budgetSeconds));
    const valid = Math.max(budget, Math.trunc(validSeconds));

    const device = this.db.getDevice(mac, ssid);
    if (!device || (device.status !== STATUS_ALLOWED && device.status !== STATUS_EXPIRED)) {
      throw new Error("Seul un appareil autorisé (ou expiré) peut recevoir un forfait.");
    }

    const previous = this.db.getExpiration(mac, ssid);
    const authorizedAt =
      (previous && previous.authorized_at) || device.authorized_at || utcNow();
    const authorizedMoment = parseIsoUtc(authorizedAt);
    const expiresAt = new Date(authorizedMoment.getTime() + valid * 1000);
    expiresAt.setMilliseconds(0);
    const expiresIso = expiresAt.toISOString().replace(/\.\d{3}Z$/, '+00:00');

    this.db.upsertExpiration(mac, ssid, authorizedAt, expiresIso, {
      budget_seconds: budget,
      used_seconds: 0,
    });
    this.db.logEvent(ACTION_INFO, {
      mac,
      ssid,
      name: device.name || '',
      detail:
        `Forfait activé : ${budget} s (${formatHours(budget)} h) de connexion ` +
        `valables pendant ${valid} s (${formatHours(valid)} h)`,
    });
    await this.applyExpirations({ forceAllow: [[mac, ssid]] });
    return this.getExpirationDict(mac, ssid);
  }

  /**
   * Accumule le temps de connexion pour les forfaits en cours : le temps
   * n'est compte que pendant que l'appareil est connecte.
   */
  accumulateUsage(connectedKeys: Set<string>, now: Date = new Date()): void {
    if (!this.monitoringEnabled) return;
    const budgets = this.db
      .listExpirations()
      .filter((row) => Math.trunc(row.budget_seconds || 0) > 0);
    for (const row of budgets) {
      const key = this.key(row.mac, row.ssid);
      if (!connectedKeys.has(key)) {
        this.usageSamples.delete(key);
        continue;
      }
      const previous = this.usageSamples.get(key);
      if (previous !== undefined) {
        const elapsed = Math.max(0, (now.getTime() - previous.getTime()) / 1000);
        if (elapsed > 0) {
          const used = Math.trunc(row.used_seconds || 0) + elapsed;
          const budget = Math.trunc(row.budget_seconds || 0);
          this.db.updateExpirationUsed(
            row.mac,
            row.ssid,
            Math.min(budget, Math.round(used)),
          );
        }
      }
      this.usageSamples.set(key, now);
    }
  }

  async deleteExpiration(mac: string, ssid: string): Promise<void> {
    mac = normalizeMac(mac);
    this.db.deleteExpiration(mac, ssid);
    this.expirationErrors.delete(this.key(mac, ssid));
    this.db.logEvent(ACTION_INFO, { mac, ssid, detail: "Fin d'accès supprimée" });
    const device = this.db.getDevice(mac, ssid);
    if (device && device.status === STATUS_EXPIRED) {
      // L'appareil avait ete coupe : on le retablit immediatement.
      await this.applyExpirations({ forceAllow: [[mac, ssid]] });
    }
  }

  /** Coupe les acces arrives a leur date/heure de fin (best-effort). */
  async applyExpirations(options: {
    now?: Date;
    forceAllow?: Array<[string, string]>;
    entries?: WhitelistEntry[];
  } = {}): Promise<void> {
    const rows = this.db.listExpirations();
    const forced = options.forceAllow ? options.forceAllow.slice() : [];
    if (rows.length === 0 && forced.length === 0) return;
    if (!this.monitoringEnabled) return;

    let entries = options.entries;
    if (entries === undefined) {
      try {
        entries = await this.client.getWhitelist();
      } catch (err) {
        if (err instanceof RouterError) return;
        throw err;
      }
    }

    const byKey = new Map<string, WhitelistEntry>();
    for (const entry of entries) byKey.set(this.key(entry.mac, entry.ssid), entry);
    const present = new Set(byKey.keys());
    const macCounts = new Map<string, number>();
    const ssidCounts = new Map<string, number>();
    for (const entry of entries) {
      macCounts.set(entry.mac, (macCounts.get(entry.mac) || 0) + 1);
      ssidCounts.set(entry.ssid, (ssidCounts.get(entry.ssid) || 0) + 1);
    }

    const current = options.now || new Date();
    const toCut: Array<{ expiration: Expiration; entry: WhitelistEntry }> = [];
    const toMark: Expiration[] = [];
    const toRestore: Array<{ mac: string; ssid: string; name: string; detail: string }> = [];

    for (const row of rows) {
      const expiration = Expiration.fromRow(row);
      const key = this.key(expiration.mac, expiration.ssid);
      const device = this.db.getDevice(expiration.mac, expiration.ssid);
      if (device && CLOSED_STATUSES.includes(device.status)) {
        // Decision explicite de l'utilisateur : on ne la contredit pas.
        continue;
      }
      if (!expiration.isValid(current)) {
        if (!expiration.isExpired(current) && !expiration.isConsumed(current)) continue;
        if (present.has(key)) {
          toCut.push({ expiration, entry: byKey.get(key) as WhitelistEntry });
        } else if (device && device.status === STATUS_ALLOWED) {
          // Deja absent de la liste blanche : on reflete l'etat reel.
          toMark.push(expiration);
        }
      }
    }

    // Retablissements demandes (prolongation / fin d'acces supprimee).
    for (const [mac, ssid] of forced) {
      const key = this.key(mac, ssid);
      if (present.has(key)) continue;
      const device = this.db.getDevice(mac, ssid);
      if (device && CLOSED_STATUSES.includes(device.status)) continue;
      toRestore.push({
        mac,
        ssid,
        name: (device && device.name) || '',
        detail: "Fin d'accès modifiée : autorisation rétablie",
      });
      present.add(key);
    }

    if (toCut.length === 0 && toMark.length === 0 && toRestore.length === 0) return;

    // Le filtrage doit etre en liste blanche pour que le retrait coupe l'appareil.
    let filterState: FilterState;
    try {
      filterState = await this.client.getFilterState();
    } catch (err) {
      if (err instanceof RouterError) return;
      throw err;
    }
    if (filterState.policy !== 'whitelist') {
      this.expirationLogError('', '', "ignoré : la box n'est pas en liste blanche.");
      return;
    }

    // Retraits d'abord : cela libere d'eventuelles places par SSID.
    for (const { expiration, entry } of toCut) {
      if (await this.cutAccess(expiration, entry, macCounts, ssidCounts)) {
        present.delete(this.key(expiration.mac, expiration.ssid));
      }
    }
    for (const restore of toRestore) {
      if (await this.restoreAccess(restore.mac, restore.ssid, restore.name, restore.detail, macCounts, ssidCounts)) {
        present.add(this.key(restore.mac, restore.ssid));
      }
    }
    for (const expiration of toMark) {
      this.db.setDeviceStatus(expiration.mac, expiration.ssid, STATUS_EXPIRED);
    }
  }

  private async cutAccess(
    expiration: Expiration,
    entry: WhitelistEntry,
    macCounts: Map<string, number>,
    ssidCounts: Map<string, number>,
  ): Promise<boolean> {
    const key = this.key(expiration.mac, expiration.ssid);
    try {
      await this.client.deleteWhitelistEntry(entry.domain);
    } catch (err) {
      if (err instanceof RouterError) {
        this.expirationLogError(expiration.mac, expiration.ssid, `retrait impossible (${err.message}).`);
        return false;
      }
      throw err;
    }

    this.expirationErrors.delete(key);
    this.db.upsertDevice(expiration.mac, expiration.ssid, {
      name: entry.device_name,
      vendor: describeVendor(expiration.mac),
      status: STATUS_EXPIRED,
      source: 'expiration',
    });
    this.db.logEvent(ACTION_INFO, {
      mac: expiration.mac,
      ssid: expiration.ssid,
      name: entry.device_name,
      detail:
        'Accès expiré : autorisation retirée ' +
        `(fin le ${formatMoment(expiration.expires_at)})`,
    });
    macCounts.set(expiration.mac, Math.max(0, (macCounts.get(expiration.mac) || 1) - 1));
    ssidCounts.set(expiration.ssid, Math.max(0, (ssidCounts.get(expiration.ssid) || 1) - 1));
    return true;
  }

  private async restoreAccess(
    mac: string,
    ssid: string,
    name: string,
    detail: string,
    macCounts: Map<string, number>,
    ssidCounts: Map<string, number>,
  ): Promise<boolean> {
    const limit = this.getLimit();
    if ((macCounts.get(mac) || 0) === 0) {
      let distinct = 0;
      for (const count of macCounts.values()) if (count > 0) distinct += 1;
      if (distinct >= limit) {
        this.expirationLogError(
          mac,
          ssid,
          `limite de ${limit} appareils atteinte, autorisation impossible.`,
        );
        return false;
      }
    }
    if ((ssidCounts.get(ssid) || 0) >= ROUTER_MAX_ENTRIES_PER_SSID) {
      this.expirationLogError(
        mac,
        ssid,
        `la box n'a plus de place sur ${ssid} (${ROUTER_MAX_ENTRIES_PER_SSID} entrées maximum).`,
      );
      return false;
    }

    try {
      await this.client.addWhitelistEntry(mac, ssid, name);
    } catch (err) {
      if (err instanceof RouterError) {
        this.expirationLogError(mac, ssid, `ajout impossible (${err.message}).`);
        return false;
      }
      throw err;
    }

    this.expirationErrors.delete(this.key(mac, ssid));
    this.db.upsertDevice(mac, ssid, {
      name,
      vendor: describeVendor(mac),
      status: STATUS_ALLOWED,
      source: 'expiration',
      connected: false,
      authorized_at: utcNow(),
    });
    const expiration = this.db.getExpiration(mac, ssid);
    if (expiration && expiration.budget_seconds) {
      // Forfait : le temps de connexion repart de zero a la reactivation.
      this.db.updateExpirationUsed(mac, ssid, 0);
      this.usageSamples.delete(this.key(mac, ssid));
    }
    this.db.logEvent(ACTION_ALLOWED, {
      mac,
      ssid,
      name,
      detail: detail || 'Autorisation rétablie',
    });
    macCounts.set(mac, (macCounts.get(mac) || 0) + 1);
    ssidCounts.set(ssid, (ssidCounts.get(ssid) || 0) + 1);
    return true;
  }

  private expirationLogError(mac: string, ssid: string, message: string): void {
    const key = this.key(mac, ssid);
    if (this.expirationErrors.get(key) === message) return;
    this.expirationErrors.set(key, message);
    this.db.logEvent(ACTION_ERROR, { mac, ssid, detail: `Fin d'accès : ${message}` });
  }

  /* ------------------------------------------------------------ decouverte */

  async startDiscovery(duration?: number): Promise<{ active: boolean; until: number; duration: number }> {
    const seconds = duration || this.config.discoveryWindow;
    await this.client.setFilterEnabled(false);
    this.discoveryStartedAt = Date.now() / 1000;
    this.discoveryDuration = seconds;
    this.db.setSetting('discovery_started_at', this.discoveryStartedAt);
    this.db.setSetting('discovery_duration', seconds);
    this.db.logEvent(ACTION_INFO, {
      detail:
        `Mode découverte activé pendant ${seconds}s ` +
        '(filtrage MAC temporairement désactivé)',
    });
    return {
      active: true,
      until: this.discoveryStartedAt + seconds,
      duration: seconds,
    };
  }

  async stopDiscovery(): Promise<void> {
    await this.client.setFilterEnabled(true);
    this.discoveryStartedAt = null;
    this.discoveryDuration = 0;
    this.db.setSetting('discovery_started_at', null);
    this.db.setSetting('discovery_duration', 0);
    this.db.logEvent(ACTION_INFO, { detail: 'Mode découverte terminé, filtrage MAC réactivé' });
  }

  get discoveryActive(): boolean {
    return this.discoveryStartedAt !== null;
  }

  discoveryRemaining(): number {
    if (this.discoveryStartedAt === null) return 0;
    const duration = this.discoveryDuration || this.config.discoveryWindow;
    return Math.max(0, Math.trunc(duration - (Date.now() / 1000 - this.discoveryStartedAt)));
  }

  private restoreDiscoveryState(): void {
    const started = this.db.getSetting<unknown>('discovery_started_at');
    if (typeof started !== 'number' || !Number.isFinite(started)) {
      this.discoveryStartedAt = null;
      this.discoveryDuration = 0;
      return;
    }
    const rawDuration = this.db.getSetting<unknown>('discovery_duration');
    const duration: number =
      typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
        ? rawDuration
        : this.config.discoveryWindow;
    this.discoveryStartedAt = started;
    this.discoveryDuration = Math.trunc(duration);
  }

  /**
   * Au demarrage / a la connexion : reprend ou referme une fenetre de
   * decouverte restee ouverte, pour ne jamais laisser le filtrage desactive.
   */
  async restoreDiscoveryIfNeeded(): Promise<void> {
    const started = this.db.getSetting<unknown>('discovery_started_at');
    if (typeof started !== 'number' || !Number.isFinite(started)) {
      this.discoveryStartedAt = null;
      this.discoveryDuration = 0;
      return;
    }
    const rawDuration = this.db.getSetting<unknown>('discovery_duration');
    const duration: number =
      typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
        ? rawDuration
        : this.config.discoveryWindow;
    const remaining = Math.trunc(duration - (Date.now() / 1000 - started));
    if (remaining <= 0) {
      // Fenetre interrompue (app fermee) et terminee : on reactive le filtrage.
      try {
        await this.client.setFilterEnabled(true);
      } catch {
        // reessaiera au prochain passage
      }
      this.discoveryStartedAt = null;
      this.discoveryDuration = 0;
      this.db.setSetting('discovery_started_at', null);
      this.db.setSetting('discovery_duration', 0);
      return;
    }
    this.discoveryStartedAt = started;
    this.discoveryDuration = Math.trunc(duration);
  }

  /** Etat "en attente / autorise" tel que stocke en base (debug / tests). */
  dbDevice(mac: string, ssid: string): DeviceRow | null {
    return this.db.getDevice(mac, ssid);
  }
}

export type { DeviceStatus };
