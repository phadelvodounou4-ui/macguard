/**
 * Moteur autonome de MacGuard (tourne entierement dans l'application).
 *
 * Reproduit la surface /api/... du serveur MacGuard, mais en parlant
 * directement au routeur depuis le telephone :
 *   - liste blanche / appareils / trafic / SSID : lus sur la box ;
 *   - decisions, fins d'acces, forfaits, historique : stockes sur le telephone ;
 *   - surveillance et mode decouverte : executes par un minuteur interne tant
 *     que l'application est ouverte.
 *
 * Aucune donnee de demonstration : tout vient du routeur ou de la base locale.
 */

import {
  LimitReachedError,
  RouterAuthError,
  RouterError,
  StandaloneError,
} from './errors.ts';
import {
  LocalDatabase,
  MemoryStorage,
  STATUS_ALLOWED,
  STATUS_EXPIRED,
  type StorageLike,
} from './localDb.ts';
import { Monitor } from './monitor.ts';
import { describeVendor } from './oui.ts';
import {
  parseFilterState,
  parseWhitelist,
} from './parsing.ts';
import type {
  DeviceTraffic,
  WhitelistEntry,
} from './parsing.ts';
import { RouterClient } from './routerClient.ts';
import {
  MacGuardService,
  ROUTER_MAX_ENTRIES_PER_SSID,
  type ServiceConfig,
} from './service.ts';
import type { HttpTransport } from './transport.ts';

export const DEFAULT_BOX_URL = 'http://192.168.100.1';
const AUTH_STORAGE_KEY = 'mgk.standalone.auth.v1';
const DB_STORAGE_KEY = 'mgk.localdb.v1';
const STATE_CACHE_MS = 2500;
const TRAFFIC_STATS_PATH = '/html/bbsp/statistics/statistics.asp';

export interface StandaloneEngineOptions {
  transport: HttpTransport;
  storage?: StorageLike;
  config?: Partial<ServiceConfig>;
}

export interface SavedRouterCredentials {
  /** Adresse de la box enregistrée. */
  url: string;
  /** Dernier identifiant administrateur saisi (pour faciliter la reconnexion). */
  username: string;
  /** Mot de passe enregistré uniquement si l'utilisateur a coché "Se souvenir". */
  password: string;
  /** Indique si le mot de passe doit être pré-rempli. */
  rememberPassword: boolean;
}

interface AuthRecord {
  url: string;
  username: string;
  password: string;
  active: boolean;
  rememberPassword: boolean;
}

interface Session {
  client: RouterClient;
  service: MacGuardService;
  monitor: Monitor;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function localServerTime(date = new Date()): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
  );
}

function normalizeBoxUrl(raw: string): string {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  value = value.replace(/\/+$/, '');
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
    return value;
  } catch {
    return '';
  }
}

function safeError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(typeof err === 'string' ? err : 'Erreur inconnue.');
}

/** Stockage local du telephone (repli memoire si localStorage indisponible). */
function detectStorage(): StorageLike {
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = 'mgk.__probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return localStorage;
    }
  } catch {
    // stockage desactive : on reste en memoire
  }
  return new MemoryStorage();
}

export class StandaloneEngine {
  private readonly transport: HttpTransport;
  private readonly storage: StorageLike;
  private readonly db: LocalDatabase;
  private readonly config: ServiceConfig;

  private session: Session | null = null;
  private timerId: ReturnType<typeof setInterval> | null = null;
  private stateCache: Record<string, unknown> | null = null;
  private stateCachedAt = 0;
  private statePromise: Promise<Record<string, unknown>> | null = null;
  private tickPromise: Promise<void> | null = null;
  private nextTickAt = 0;
  private failures = 0;

  constructor(options: StandaloneEngineOptions) {
    this.transport = options.transport;
    this.storage = options.storage || new MemoryStorage();
    this.db = new LocalDatabase(this.storage, DB_STORAGE_KEY);
    this.config = {
      maxDevices: options.config?.maxDevices ?? 10,
      pollInterval: options.config?.pollInterval ?? 15,
      discoveryWindow: options.config?.discoveryWindow ?? 90,
    };
  }

  /* ------------------------------------------------------------ stockage auth */

  private readAuth(): AuthRecord {
    try {
      const raw = this.storage.getItem(AUTH_STORAGE_KEY);
      if (!raw) {
        return { url: '', username: '', password: '', active: false, rememberPassword: false };
      }
      const parsed = JSON.parse(raw) as Partial<AuthRecord>;
      const rememberPassword = parsed.rememberPassword === true;
      return {
        url: typeof parsed.url === 'string' ? parsed.url : '',
        username: typeof parsed.username === 'string' ? parsed.username : '',
        password:
          rememberPassword && typeof parsed.password === 'string' ? parsed.password : '',
        active: false, // jamais de reconnexion automatique au lancement
        rememberPassword,
      };
    } catch {
      return { url: '', username: '', password: '', active: false, rememberPassword: false };
    }
  }

  private writeAuth(record: AuthRecord): void {
    try {
      this.storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // stockage indisponible : la session reste valable jusqu'a la fermeture
    }
  }

  /**
   * Identifiants enregistres pour faciliter la reconnexion.
   * L'écran de connexion reste affiché à l'ouverture ; le mot de passe n'est
   * pré-rempli que si l'utilisateur a choisi "Se souvenir du mot de passe".
   */
  getSavedCredentials(): SavedRouterCredentials {
    const record = this.readAuth();
    return {
      url: record.url || DEFAULT_BOX_URL,
      username: record.username || '',
      password: record.rememberPassword ? record.password || '' : '',
      rememberPassword: record.rememberPassword === true,
    };
  }

  /**
   * Au lancement : on garde l'adresse / identifiant / mot de passe mémorisé
   * (si demandé) pour faciliter la reconnexion, mais on ne reconnecte jamais
   * automatiquement. L'utilisateur doit valider la connexion.
   */
  clearSavedLogin(): void {
    const record = this.readAuth();
    this.writeAuth({ ...record, active: false });
  }

  /** Marque la session comme inactive sans effacer les identifiants mémorisés. */
  private clearSavedSecret(): void {
    const record = this.readAuth();
    this.writeAuth({ ...record, active: false });
  }

  get isLoggedIn(): boolean {
    return this.session !== null;
  }

  get pollIntervalSeconds(): number {
    return this.config.pollInterval;
  }

  /* ------------------------------------------------------------ session */

  private stopTimer(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private async closeSession(routerLogout: boolean): Promise<void> {
    this.stopTimer();
    this.tickPromise = null;
    const session = this.session;
    this.session = null;
    this.invalidate();
    if (session && routerLogout) {
      try {
        await session.service.logoutRouter();
      } catch {
        // On ferme quand meme la session locale.
      }
      try {
        await session.client.logout();
      } catch {
        // deja fermee
      }
    }
  }

  /**
   * Ouvre une session : verifie les identifiants aupres de la box, demarre la
   * surveillance interne et memorise les identifiants sur le telephone.
   */
  async login(options: {
    url: string;
    username: string;
    password: string;
    rememberPassword?: boolean;
  }): Promise<void> {
    const url = normalizeBoxUrl(options.url);
    if (!url) {
      throw new StandaloneError(
        "Adresse de la box invalide. Exemple : http://192.168.100.1",
        400,
      );
    }
    const username = String(options.username || '').trim();
    if (!username) {
      throw new StandaloneError("Identifiant administrateur de la box obligatoire.", 400);
    }
    const password = String(options.password || '');
    if (!password) {
      throw new StandaloneError("Mot de passe administrateur de la box obligatoire.", 400);
    }

    if (this.session) await this.closeSession(false);

    const client = new RouterClient({
      url,
      username,
      password,
      timeoutSeconds: 15,
      trafficStatsUrl: TRAFFIC_STATS_PATH,
      transport: this.transport,
    });
    const service = new MacGuardService(client, this.db, this.config);
    service.setMonitoring(true);
    await service.loginRouter();

    try {
      await service.restoreDiscoveryIfNeeded();
    } catch (err) {
      console.warn('Restauration du mode découverte impossible :', err);
    }

    const monitor = new Monitor(service, this.config.pollInterval);
    monitor.lastRun = Date.now() / 1000;
    const session: Session = { client, service, monitor };
    this.session = session;
    this.failures = 0;
    this.nextTickAt = Date.now() + 2000;
    this.invalidate();

    // On mémorise l'adresse et l'identifiant pour la prochaine reconnexion.
    // Le mot de passe n'est enregistré que si l'utilisateur l'a demandé.
    const rememberPassword = options.rememberPassword === true;
    this.writeAuth({
      url,
      username,
      password: rememberPassword ? password : '',
      active: false,
      rememberPassword,
    });

    this.stopTimer();
    this.timerId = setInterval(() => {
      void this.runTick();
    }, this.config.pollInterval * 1000);
  }

  /** Ferme la session routeur. Les identifiants mémorisés sont conservés pour faciliter la reconnexion. */
  async logout(): Promise<void> {
    await this.closeSession(true);
    const record = this.readAuth();
    this.writeAuth({ ...record, active: false });
  }

  /** Arrete le minuteur interne (tests). */
  dispose(): void {
    this.stopTimer();
  }

  /* ------------------------------------------------------------ surveillance */

  private invalidate(): void {
    this.stateCache = null;
    this.stateCachedAt = 0;
  }

  /**
   * Cycle de surveillance (toutes les 15 s environ). En cas d'echec, les
   * tentatives sont espacees (1, 2, 4... fois l'intervalle, 5 min maximum)
   * pour ne pas verrouiller le compte administrateur de la box.
   */
  private runTick(): Promise<void> {
    const session = this.session;
    if (!session) return Promise.resolve();
    const now = Date.now();
    if (this.tickPromise) return this.tickPromise;
    if (now < this.nextTickAt) return Promise.resolve();

    const intervalMs = this.config.pollInterval * 1000;
    this.tickPromise = (async () => {
      try {
        await session.monitor.tick();
        session.monitor.lastError = '';
        this.failures = 0;
        this.nextTickAt = Date.now() + intervalMs;
      } catch (err) {
        this.failures += 1;
        session.monitor.lastError = safeError(err).message;
        const delay = Math.min(
          intervalMs * 2 ** Math.min(this.failures, 5),
          300000,
        );
        this.nextTickAt = Date.now() + delay;
      } finally {
        this.tickPromise = null;
        this.invalidate();
      }
    })();
    return this.tickPromise;
  }

  /* ------------------------------------------------------------ erreurs */

  private toStandaloneError(err: unknown): StandaloneError {
    if (err instanceof StandaloneError) return err;
    if (err instanceof LimitReachedError) {
      return new StandaloneError(err.message, 409);
    }
    if (err instanceof RouterAuthError) {
      this.clearSavedSecret();
      return new StandaloneError(err.message, 401, true);
    }
    if (err instanceof RouterError) {
      return new StandaloneError(err.message, 502);
    }
    if (err instanceof Error) {
      return new StandaloneError(err.message || 'Action impossible.', 400);
    }
    return new StandaloneError('Action impossible.', 400);
  }

  private async withSession<T>(fn: (session: Session) => Promise<T>): Promise<T> {
    const session = this.session;
    if (!session) {
      throw new StandaloneError('Session fermée. Reconnectez-vous.', 401, true);
    }
    try {
      return await fn(session);
    } catch (err) {
      throw this.toStandaloneError(err);
    } finally {
      this.invalidate();
    }
  }

  /* ------------------------------------------------------------ etat */

  private trafficSnapshot(session: Session): [Record<string, DeviceTraffic>, string] {
    // Les compteurs proviennent du dernier cycle de surveillance (pas de
    // sondage synchrone ici : une page de statistiques absente ne doit pas
    // bloquer l'affichage de l'etat).
    const snapshot = session.monitor.traffic;
    if (snapshot && Object.keys(snapshot).length > 0) {
      return [snapshot, 'routeur'];
    }
    return [{}, 'indisponible'];
  }

  /** Construit l'etat complet (meme forme que /api/state du serveur PC). */
  private async buildStateNow(session: Session): Promise<Record<string, unknown>> {
    const service = session.service;
    const db = this.db;
    const state: Record<string, any> = {
      router: {
        connected: false,
        error: null,
        filter: {},
        ssids: [],
        session: 'fermée',
      },
      limit: { value: service.getLimit() },
      authorized: [],
      pending: [],
      devices: db.listDevices(),
      events: db.listEvents(50),
      traffic: {},
      traffic_source: 'indisponible',
      capture: {
        running: false,
        packets: 0,
        resolved: 0,
        interface: '—',
        mode: 'Application Android (sans capture de paquets)',
        note:
          "La capture de paquets n'est pas disponible sur téléphone : " +
          'les compteurs de trafic sont lus directement sur la box.',
      },
      tethering: {
        active: false,
        mac: '',
        name: '',
        ip_address: '',
        total_bytes: 0,
        detail: '',
      },
      discovery: {
        active: service.discoveryActive,
        remaining: service.discoveryRemaining(),
        duration: service.discoveryActive ? service.discoveryRemaining() : 0,
      },
      loopback_only: false,
      monitor: {
        last_error: session.monitor.lastError || null,
        last_run: session.monitor.lastRun,
        interval: session.monitor.interval,
        enabled: service.monitoringEnabled,
      },
    };

    const monitoring = service.monitoringEnabled;
    try {
      if (!monitoring) {
        throw new RouterError('Surveillance suspendue : session routeur fermée.');
      }
      // Une seule lecture de la page de filtrage, des SSID et des appareils
      // LAN par affichage d'etat (chaque aller-retour vers la box coute cher).
      const page = await session.client.getWlanMacFilterPage();
      const filterState = parseFilterState(page);
      const entries = parseWhitelist(page);
      const ssids = await service.getSsids();
      const lanDevices = await service.getRouterDevices();
      state.router = {
        connected: true,
        error: null,
        session: 'ouverte',
        filter: {
          enabled: filterState.enabled,
          policy: filterState.policy,
        },
        ssids: ssids.map((ssid) => ({
          internal: ssid.internal,
          name: ssid.visible_name,
          band: ssid.band,
          enabled: ssid.enabled,
        })),
      };
      state.authorized = (await service.authorizedDevices({ entries, lanDevices })).map((device) => ({
        mac: device.mac,
        ssid: device.ssid,
        name: device.name,
        vendor: device.vendor,
        ip_address: device.ip_address,
        connected: device.connected,
        last_seen: device.last_seen,
        router_domain: device.router_domain,
      }));
      state.pending = (await service.pendingDevices({ entries, lanDevices })).map((candidate) => ({
        mac: candidate.mac,
        ssid: candidate.ssid,
        name: candidate.name,
        vendor: candidate.vendor,
        ip_address: candidate.ip_address,
        status: candidate.status,
        source: candidate.source,
        is_private_mac: candidate.is_private_mac,
        is_randomized: candidate.is_randomized,
        authorized_bands: candidate.authorized_bands,
        is_roaming: candidate.is_roaming,
      }));
      const [traffic, source] = this.trafficSnapshot(session);
      state.traffic = traffic;
      state.traffic_source = source;
    } catch (err) {
      if (!(err instanceof RouterError)) throw err;
      state.router.error = err.message;
      state.router.session = monitoring ? 'erreur' : 'fermée';
      if (monitoring) state.monitor.last_error = err.message;
    }

    // Limite et compteurs par SSID (calcules sur les appareils autorises).
    let limit = service.getLimit();
    const routerMax = ROUTER_MAX_ENTRIES_PER_SSID;
    const entriesBySsid: Record<string, number> = {};
    for (const device of state.authorized as Array<{ mac: string; ssid: string }>) {
      entriesBySsid[device.ssid] = (entriesBySsid[device.ssid] || 0) + 1;
    }
    limit = Math.max(1, limit);
    state.limit = {
      value: limit,
      router_max_per_ssid: routerMax,
      used: new Set((state.authorized as Array<{ mac: string }>).map((d) => d.mac)).size,
      entries_by_ssid: entriesBySsid,
    };
    state.heavy_usage_threshold_mb = service.getHeavyUsageThresholdMb();
    state.tethering = service.getTetheringAlert();

    // Enrichit l'alerte avec le nom / l'adresse IP connus de l'appareil.
    if (state.tethering.active) {
      const mac = String(state.tethering.mac || '');
      let name = String(state.tethering.name || '');
      let ip = String(state.tethering.ip_address || '');
      const devices = (state.devices || []) as Array<Record<string, any>>;
      const authorized = state.authorized as Array<Record<string, any>>;
      if (!name && mac) {
        for (const device of devices) {
          if (String(device.mac || '').toUpperCase() === mac.toUpperCase()) {
            name = String(device.name || '');
            break;
          }
        }
        if (!name) {
          for (const device of authorized) {
            if (String(device.mac || '').toUpperCase() === mac.toUpperCase()) {
              name = String(device.name || '');
              ip = ip || String(device.ip_address || '');
              break;
            }
          }
        }
      }
      if (!ip && mac) {
        for (const device of authorized) {
          if (String(device.mac || '').toUpperCase() === mac.toUpperCase()) {
            ip = String(device.ip_address || '');
            break;
          }
        }
      }
      state.tethering.name = name || mac;
      state.tethering.ip_address = ip;
    }

    try {
      state.expirations = service.getExpirations();
    } catch {
      state.expirations = [];
    }
    state.server_time = localServerTime();
    return state;
  }

  private async getState(): Promise<Record<string, unknown>> {
    const session = this.session;
    if (!session) {
      throw new StandaloneError('Session fermée. Reconnectez-vous.', 401, true);
    }
    // Declenche le cycle de surveillance s'il est du (minuteur ou poll UI).
    void this.runTick();

    const now = Date.now();
    if (this.stateCache && now - this.stateCachedAt < STATE_CACHE_MS) {
      return this.stateCache;
    }
    if (this.statePromise) return this.statePromise;

    const pending = this.buildStateNow(session)
      .then((state) => {
        // Ignore le resultat si la session a change entre-temps.
        if (this.session === session) {
          this.stateCache = state;
          this.stateCachedAt = Date.now();
        }
        return state;
      })
      .finally(() => {
        if (this.statePromise === pending) this.statePromise = null;
      });
    this.statePromise = pending;
    return pending;
  }

  /* ------------------------------------------------------------ surface /api */

  /**
   * Point d'entree unique appele par `api()` de l'interface (mode Android).
   * Leve une StandaloneError (convertie en ApiError par l'appelant).
   */
  async handleApi(path: string, body?: unknown): Promise<Record<string, unknown>> {
    const payload =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, any>)
        : {};

    if (path === '/api/login') {
      try {
        await this.login({
          url: String(payload.url ?? payload.routerUrl ?? ''),
          username: String(payload.username ?? payload.routerUsername ?? ''),
          password: String(payload.password ?? ''),
          rememberPassword: payload.rememberPassword === true,
        });
        return { ok: true };
      } catch (err) {
        throw this.toStandaloneError(err);
      }
    }
    if (path === '/api/logout') {
      await this.logout();
      return { ok: true };
    }

    try {
      return await this.handle(path, payload);
    } catch (err) {
      throw this.toStandaloneError(err);
    }
  }

  private async handle(
    path: string,
    payload: Record<string, any>,
  ): Promise<Record<string, unknown>> {
    const requireMacSsid = (): [string, string] => {
      const mac = String(payload.mac ?? '').trim();
      const ssid = String(payload.ssid ?? '').trim();
      if (!mac || !ssid) throw new StandaloneError('MAC et SSID obligatoires.', 400);
      return [mac, ssid];
    };

    switch (path) {
      case '/api/state':
        return this.getState();

      case '/api/credentials': {
        const record = this.readAuth();
        return {
          web_password: '',
          web_password_hidden: true,
          router_username: record.username || '',
          router_password: '',
          router_password_hidden: true,
        };
      }

      case '/api/router/login':
        return this.withSession(async (session) => {
          session.service.setMonitoring(true);
          await session.service.loginRouter();
          this.failures = 0;
          this.nextTickAt = Date.now() + 2000;
          return { ok: true, connected: true };
        });

      case '/api/router/logout':
        return this.withSession(async (session) => {
          await session.service.logoutRouter();
          return { ok: true };
        });

      case '/api/authorize': {
        const [mac, ssid] = requireMacSsid();
        const name = String(payload.name ?? '').slice(0, 32);
        return this.withSession(async (session) => {
          const result = await session.service.authorize(mac, ssid, name);
          return { ok: true, ...result };
        });
      }

      case '/api/deny': {
        const [mac, ssid] = requireMacSsid();
        const reason = String(payload.reason ?? '');
        return this.withSession(async (session) => {
          session.service.deny(mac, ssid, reason);
          return { ok: true };
        });
      }

      case '/api/remove': {
        const [mac, ssid] = requireMacSsid();
        return this.withSession(async (session) => {
          await session.service.remove(mac, ssid);
          return { ok: true };
        });
      }

      case '/api/block': {
        const [mac, ssid] = requireMacSsid();
        return this.withSession(async (session) => {
          await session.service.block(mac, ssid);
          return { ok: true };
        });
      }

      case '/api/rename': {
        const [mac, ssid] = requireMacSsid();
        const name = String(payload.name ?? '').slice(0, 32);
        return this.withSession(async (session) => {
          await session.service.rename(mac, ssid, name);
          return { ok: true };
        });
      }

      case '/api/limit': {
        const limit = Math.trunc(Number(payload.limit));
        if (!Number.isFinite(limit)) throw new StandaloneError('Limite invalide.', 400);
        if (limit < 1) {
          throw new StandaloneError('La limite doit être supérieure ou égale à 1.', 400);
        }
        return this.withSession(async (session) => ({
          ok: true,
          limit: session.service.setLimit(limit),
        }));
      }

      case '/api/heavy-usage-threshold': {
        const threshold = Math.trunc(Number(payload.threshold_mb));
        if (!Number.isFinite(threshold)) throw new StandaloneError('Seuil invalide.', 400);
        if (threshold < 1) {
          throw new StandaloneError('Le seuil doit être supérieur ou égal à 1 Mo.', 400);
        }
        return this.withSession(async (session) => ({
          ok: true,
          heavy_usage_threshold_mb: session.service.setHeavyUsageThresholdMb(threshold),
        }));
      }

      case '/api/discovery': {
        const action = String(payload.action ?? '');
        if (action === 'start') {
          let duration = Math.trunc(Number(payload.duration ?? this.config.discoveryWindow));
          if (!Number.isFinite(duration)) duration = this.config.discoveryWindow;
          duration = Math.max(10, Math.min(duration, 600));
          return this.withSession(async (session) => ({
            ok: true,
            ...(await session.service.startDiscovery(duration)),
          }));
        }
        return this.withSession(async (session) => {
          await session.service.stopDiscovery();
          return { ok: true, active: false };
        });
      }

      case '/api/filter': {
        const action = String(payload.action ?? '');
        return this.withSession(async (session) => {
          if (action === 'enable') await session.service.setFilterEnabled(true);
          else if (action === 'disable') await session.service.setFilterEnabled(false);
          else if (action === 'whitelist') await session.service.setPolicy(true);
          else if (action === 'blacklist') await session.service.setPolicy(false);
          return { ok: true };
        });
      }

      case '/api/expiration': {
        const [mac, ssid] = requireMacSsid();
        const expiresAt = String(payload.expires_at ?? '');
        return this.withSession(async (session) => {
          const expiration = await session.service.setExpiration(mac, ssid, expiresAt);
          return { ok: true, expiration };
        });
      }

      case '/api/forfait': {
        const [mac, ssid] = requireMacSsid();
        const rawBudget = payload.budget_seconds ? Number(payload.budget_seconds) : 86400;
        const rawValid = payload.valid_seconds ? Number(payload.valid_seconds) : 172800;
        if (!Number.isFinite(rawBudget) || !Number.isFinite(rawValid)) {
          throw new StandaloneError('Valeurs du forfait invalides.', 400);
        }
        const budget = Math.max(60, Math.trunc(rawBudget));
        const valid = Math.max(budget, Math.trunc(rawValid));
        return this.withSession(async (session) => {
          const forfait = await session.service.setForfait(mac, ssid, budget, valid);
          return { ok: true, forfait };
        });
      }

      case '/api/expiration/delete': {
        const [mac, ssid] = requireMacSsid();
        return this.withSession(async (session) => {
          await session.service.deleteExpiration(mac, ssid);
          return { ok: true };
        });
      }

      case '/api/traffic/history': {
        const mac = String(payload.mac ?? '').trim();
        if (!mac) throw new StandaloneError('MAC obligatoire.', 400);
        const ssid = payload.ssid ? String(payload.ssid) : undefined;
        const rawHours = payload.hours;
        const hours =
          rawHours === undefined || rawHours === null || rawHours === ''
            ? null
            : Number(rawHours);
        try {
          const history = this.db.getTrafficHistory({
            mac,
            ssid,
            hours: Number.isFinite(Number(hours)) ? Number(hours) : null,
          });
          return { ok: true, history };
        } catch (err) {
          console.debug('Historique trafic indisponible :', err);
          return { ok: true, history: [] };
        }
      }

      case '/api/wifi': {
        return this.withSession(async (session) => {
          const radios = await session.service.getWifiRadios();
          // Ne jamais renvoyer les mots de passe Wi-Fi au frontend.
          return {
            ok: true,
            radios: radios.map(({ password: _pw, ...rest }) => rest),
          };
        });
      }

      case '/api/wifi/password': {
        const ssid = String(payload.ssid ?? '').trim();
        const newPassword = String(payload.password ?? '');
        if (!ssid) throw new StandaloneError('Réseau Wi-Fi (SSID) obligatoire.', 400);
        if (newPassword.length < 8 || newPassword.length > 63) {
          throw new StandaloneError('Le mot de passe Wi-Fi doit contenir entre 8 et 63 caractères.', 400);
        }
        return this.withSession(async (session) => {
          await session.service.setWifiPassword(ssid, newPassword);
          return { ok: true };
        });
      }

      default:
        throw new StandaloneError(`Action inconnue : ${path}`, 404);
    }
  }
}

export { detectStorage, describeVendor };
export type { WhitelistEntry };
