/**
 * Client HTTP du routeur (portage de macguard/router/client.py).
 *
 * Chaine de session :
 *   1. POST /asp/GetRandCount.asp -> jeton anti-CSRF de connexion
 *   2. POST /login.cgi            -> UserName + PassWord (base64) + jeton
 *   3. le cookie de session retourne autorise ensuite les pages .asp
 *
 * Le routeur n'accepte qu'une session d'administration a la fois et renvoie
 * 403 quand elle expire : le client se reconnecte automatiquement.
 */

import {
  RouterAuthError,
  RouterConnectionError,
  RouterError,
  RouterSessionError,
} from './errors.ts';
import {
  parseFilterState,
  parseLanDevices,
  parseOnttoken,
  parseTrafficStats,
  parseWhitelist,
  parseWlanBasicConfig,
  parseWlanInfo,
} from './parsing.ts';
import type {
  DeviceTraffic,
  FilterState,
  LanDevice,
  SsidInfo,
  WhitelistEntry,
  WlanRadioConfig,
} from './parsing.ts';
import type { HttpTransport } from './transport.ts';

export const PAGE_WLAN_MAC_FILTER = '/html/bbsp/wlanmacfilter/wlanmacfilter.asp';
export const PAGE_WLAN_BASIC = '/html/amp/wlanbasic/WlanBasic.asp';
export const OBJ_WIFI_COVER = 'InternetGatewayDevice.X_HW_DEBUG.AMP.WifiCoverSetWlanBasic';
export const OBJ_WLAN_CFG_ACTION1 = 'InternetGatewayDevice.X_HW_DEBUG.AMP.WLANConfigAction1';
export const OBJ_WLAN_CFG_ACTION2 = 'InternetGatewayDevice.X_HW_DEBUG.AMP.WLANConfigAction2';
export const PAGE_LAN_MAC_FILTER = '/html/bbsp/macfilter/macfilter.asp';
export const PAGE_TRAFFIC_STATS = '/html/bbsp/statistics/statistics.asp';

export const OBJ_WLAN_MAC_FILTER =
  'InternetGatewayDevice.X_HW_Security.WLANMacFilter';
export const OBJ_SECURITY = 'InternetGatewayDevice.X_HW_Security';

/** Sources de compteurs de trafic par appareil, par ordre de priorite. */
export const TRAFFIC_SOURCE_CANDIDATES: readonly string[] = [
  '/html/bbsp/statistics/statistics.asp',
  '/html/bbsp/stat/statistics.asp',
  '/html/bbsp/stats/statistics.asp',
  '/html/bbsp/bandwidth/statistics.asp',
  '/html/bbsp/gigabeam/statistics.asp',
  '/html/bbsp/igm/statistics.asp',
  '/html/bbsp/hw/statistics.asp',
  '/html/bbsp/qos/statistics.asp',
  '/html/bbsp/rate/statistics.asp',
  '/html/bbsp/acc/statistics.asp',
  '/html/bbsp/monitor/statistics.asp',
  '/html/bbsp/data/statistics.asp',
  '/html/bbsp/info/statistics.asp',
  '/html/bbsp/report/statistics.asp',
  '/html/bbsp/realtime/statistics.asp',
  '/html/bbsp/wanstats/wanstats.asp',
  '/html/bbsp/wan/wan2.asp',
  '/html/bbsp/interface/interface.asp',
  '/html/bbsp/interfaces/interfaces.asp',
  '/html/bbsp/flow/flow.asp',
  '/html/bbsp/perf/perf.asp',
  '/html/bbsp/perfstats/perfstats.asp',
  '/html/bbsp/monitor/monitor2.asp',
  '/html/bbsp/diag/diagstat.asp',
  '/html/diag/traffic/traffic.asp',
];

const APP_COOKIE = 'Cookie=body:Language:english:id=-1';

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Verrou asynchrone FIFO (une seule operation routeur a la fois). */
export class AsyncMutex {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn, fn);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}

function encodeForm(data: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    params.append(key, value === null || value === undefined ? '' : String(value));
  }
  return params.toString();
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export interface RouterClientOptions {
  url: string;
  username: string;
  password: string;
  timeoutSeconds?: number;
  trafficStatsUrl?: string;
  transport: HttpTransport;
}

export class RouterClient {
  readonly url: string;
  readonly username: string;
  readonly password: string;
  readonly timeoutMs: number;
  readonly trafficStatsUrl: string;
  private readonly transport: HttpTransport;
  private readonly cookies = new Map<string, string>();
  private readonly mutex = new AsyncMutex();
  private loggedIn = false;
  private lastSessionCheck = 0;
  private trafficCached: { at: number; stats: Record<string, DeviceTraffic> } | null = null;
  private trafficUnavailableUntil = 0;

  constructor(options: RouterClientOptions) {
    this.url = options.url.replace(/\/+$/, '');
    this.username = options.username;
    this.password = options.password;
    this.timeoutMs = (options.timeoutSeconds ?? 15) * 1000;
    this.trafficStatsUrl = options.trafficStatsUrl || PAGE_TRAFFIC_STATS;
    this.transport = options.transport;
  }

  /* ------------------------------------------------------------ bas niveau */

  get isLoggedIn(): boolean {
    return this.loggedIn;
  }

  private hasSessionCookie(): boolean {
    return this.cookies.has('Cookie');
  }

  private storeCookies(setCookies: string[]): void {
    for (const raw of setCookies || []) {
      const first = String(raw || '').split(';')[0];
      const eq = first.indexOf('=');
      if (eq <= 0) continue;
      const name = first.slice(0, eq).trim();
      const value = first.slice(eq + 1).trim();
      if (name) this.cookies.set(name, value);
    }
  }

  private cookieHeader(): string {
    const parts: string[] = [];
    for (const [name, value] of this.cookies) parts.push(`${name}=${value}`);
    return parts.join('; ');
  }

  /** Requete brute (sans verrou : l'appelant doit le detenir). */
  private async rawRequest(
    method: string,
    path: string,
    data?: Record<string, unknown> | null,
    options?: { extraHeaders?: Record<string, string>; allowForbidden?: boolean },
  ): Promise<string> {
    const url = this.url + path;
    const headers: Record<string, string> = {
      Referer: `${this.url}/`,
      Accept: '*/*',
    };
    // Avant connexion, le firmware attend un cookie applicatif "body:...".
    // Apres connexion, on envoie le cookie de session ; l'ecraser donnerait 403.
    if (!this.hasSessionCookie()) headers.Cookie = APP_COOKIE;
    else headers.Cookie = this.cookieHeader();
    if (options?.extraHeaders) Object.assign(headers, options.extraHeaders);

    let body: string | null = null;
    if (data !== undefined && data !== null) {
      body = encodeForm(data);
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }

    let response;
    try {
      response = await this.transport({
        method,
        url,
        headers,
        body,
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      const reason = err instanceof Error && err.message ? err.message : String(err);
      throw new RouterConnectionError(
        `Routeur injoignable sur ${this.url} (${reason}). ` +
          'Vérifiez que le téléphone est connecté au Wi-Fi de la box et que ' +
          "l'adresse de la box est correcte.",
      );
    }

    this.storeCookies(response.setCookies);

    if (response.status === 403) {
      if (options?.allowForbidden) return response.body;
      throw new RouterSessionError(
        'Session expirée sur le routeur (HTTP 403) : reconnexion automatique.',
      );
    }
    if (response.status >= 400) {
      throw new RouterConnectionError(
        `Erreur HTTP ${response.status} sur ${method} ${path} : ${response.statusText || ''}`.trim(),
      );
    }
    return response.body;
  }

  private rawGet(
    path: string,
    options?: { allowForbidden?: boolean },
  ): Promise<string> {
    return this.rawRequest('GET', path, null, options);
  }

  private rawPost(
    path: string,
    data?: Record<string, unknown> | null,
    options?: { allowForbidden?: boolean },
  ): Promise<string> {
    return this.rawRequest('POST', path, data ?? null, options);
  }

  /* ------------------------------------------------------------ session */

  async login(force = false): Promise<void> {
    await this.mutex.run(() => this.loginLocked(force));
  }

  private async loginLocked(force = false): Promise<void> {
    if (this.loggedIn && !force) return;

    let token = await this.rawPost('/asp/GetRandCount.asp');
    // Le firmware renvoie un BOM UTF-8 devant le jeton : il doit etre retire.
    token = token.trim().replace(/^\uFEFF+/, '').trim();
    if (!token) {
      throw new RouterAuthError(
        "Le routeur n'a pas renvoyé de jeton de connexion (/asp/GetRandCount.asp). " +
          "L'adresse est-elle bien celle du routeur ?",
      );
    }

    const payload: Record<string, unknown> = {
      UserName: this.username,
      // Le firmware attend le mot de passe encode en base64 (et non hache).
      PassWord: encodeBase64Utf8(this.password),
      Language: 'english',
      'x.X_HW_Token': token,
    };
    const response = await this.rawPost('/login.cgi', payload);

    if (
      response.includes('Incorrect User Name/Password') ||
      response.toLowerCase().includes('incorrect user name')
    ) {
      throw new RouterAuthError(
        'Identifiants du routeur refusés (User Name / Password incorrect).',
      );
    }

    // Verification : on tente de lire une page qui exige une session.
    const probe = await this.rawGet(PAGE_WLAN_MAC_FILTER, { allowForbidden: true });
    if (RouterClient.looksLikeLoginPage(probe)) {
      const waiting = probe.includes('Waiting...');
      throw new RouterAuthError(
        waiting
          ? "Connexion refusée par la box. Vérifiez l'identifiant et le mot de passe administrateur. " +
              "Si les identifiants sont corrects, une autre session administrateur est peut-être déjà ouverte sur la box " +
              "(depuis un navigateur ou un autre appareil). Déconnectez-vous de cette autre session, puis réessayez."
          : "Échec de l'authentification sur le routeur (session non établie). " +
              "Vérifiez l'identifiant et le mot de passe administrateur de la box. " +
              "Si une autre session administrateur est déjà ouverte ailleurs, déconnectez-la puis réessayez. " +
              'Si le routeur a verrouillé le compte après plusieurs essais, attendez quelques minutes.',
      );
    }
    this.loggedIn = true;
    this.lastSessionCheck = Date.now();
  }

  static looksLikeLoginPage(body: string): boolean {
    if (!body) return false;
    if (body.includes('Waiting...') && body.includes('top.location.replace')) return true;
    return body.includes('id="txt_Username"');
  }

  /**
   * Verifie que la session est toujours active. La verification est limitee a
   * une toutes les 3 secondes : sur telephone chaque aller-retour vers la box
   * coute quelques centaines de millisecondes. Un HTTP 403 (session chassee)
   * reste detecte a chaque requete et declenche la reconnexion automatique.
   */
  private async ensureSession(): Promise<void> {
    if (!this.loggedIn) {
      await this.loginLocked(false);
      return;
    }
    if (Date.now() - this.lastSessionCheck < 3000) return;
    let body: string;
    try {
      body = await this.rawGet(PAGE_WLAN_MAC_FILTER, { allowForbidden: true });
    } catch (err) {
      if (err instanceof RouterSessionError) {
        this.loggedIn = false;
        await this.loginLocked(true);
        return;
      }
      throw err;
    }
    if (RouterClient.looksLikeLoginPage(body)) {
      this.loggedIn = false;
      await this.loginLocked(true);
      return;
    }
    this.lastSessionCheck = Date.now();
  }

  /**
   * Execute une operation complete sous verrou, en reconnectant si la session
   * a expire (le routeur chasse les sessions precedentes a chaque connexion).
   */
  private async runLocked<T>(action: () => Promise<T>): Promise<T> {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await this.ensureSession();
        return await action();
      } catch (err) {
        if (err instanceof RouterSessionError) {
          lastError = err;
          this.loggedIn = false;
          if (attempt < 2) {
            await sleep(500 * (attempt + 1));
            try {
              await this.loginLocked(true);
            } catch (loginErr) {
              if (!(loginErr instanceof RouterError)) throw loginErr;
              // on retentera a l'iteration suivante
            }
          }
          continue;
        }
        throw err;
      }
    }
    throw lastError instanceof Error ? lastError : new RouterSessionError('Session routeur expirée.');
  }

  private withLock<T>(fn: () => Promise<T>): Promise<T> {
    return this.mutex.run(fn);
  }

  /* ------------------------------------------------------------ lecture */

  getWlanMacFilterPage(): Promise<string> {
    return this.withLock(() => this.runLocked(() => this.rawGet(PAGE_WLAN_MAC_FILTER)));
  }

  async getWhitelist(): Promise<WhitelistEntry[]> {
    return parseWhitelist(await this.getWlanMacFilterPage());
  }

  async getFilterState(): Promise<FilterState> {
    return parseFilterState(await this.getWlanMacFilterPage());
  }

  async getOnttoken(): Promise<string> {
    return parseOnttoken(await this.getWlanMacFilterPage());
  }

  async getLanDevices(): Promise<LanDevice[]> {
    const body = await this.withLock(() =>
      this.runLocked(() =>
        this.rawPost('/html/bbsp/common/GetLanUserDevInfo.asp'),
      ),
    );
    return parseLanDevices(body);
  }

  async getSsids(): Promise<SsidInfo[]> {
    const body = await this.withLock(() =>
      this.runLocked(() => this.rawGet('/html/amp/common/wlan_list.asp')),
    );
    return parseWlanInfo(body);
  }

  async getWlanBasicPage(): Promise<string> {
    return this.withLock(() => this.runLocked(() => this.rawGet(PAGE_WLAN_BASIC)));
  }

  async getWifiRadios(): Promise<WlanRadioConfig[]> {
    const body = await this.getWlanBasicPage();
    return parseWlanBasicConfig(body);
  }

  async setWifiPassword(radio: WlanRadioConfig, newPassword: string): Promise<void> {
    const password = String(newPassword ?? '');
    if (password.length < 8 || password.length > 63) {
      throw new RouterError('Le mot de passe Wi-Fi doit contenir entre 8 et 63 caractères.');
    }

    const domain = radio.domain;
    const k = `${domain}.PreSharedKey.1`;
    const params = new URLSearchParams({
      y: domain,
      k,
      w: OBJ_WIFI_COVER,
      c1: OBJ_WLAN_CFG_ACTION1,
      c2: OBJ_WLAN_CFG_ACTION2,
      RequestFile: PAGE_WLAN_BASIC.replace(/^\//, ''),
    });

    const data: Record<string, unknown> = {
      'y.SSID': radio.ssid,
      'y.SSIDAdvertisementEnabled': radio.advertised ? 1 : 0,
      'y.Enable': radio.enabled ? 1 : 0,
      'y.BeaconType': radio.beaconType,
      'k.PreSharedKey': password,
      'c1.Action': 'Apply',
      'c2.Action': 'Restart',
      'c2.SSIDList': String(radio.instance),
    };

    if (radio.beaconType === 'WPA') {
      data['y.WPAAuthenticationMode'] = radio.wpaAuth;
      data['y.WPAEncryptionModes'] = radio.wpaEnc;
    } else if (radio.beaconType === '11i' || radio.beaconType === 'WPA2') {
      data['y.IEEE11iAuthenticationMode'] = radio.wpa11iAuth;
      data['y.IEEE11iEncryptionModes'] = radio.wpa11iEnc;
    } else {
      data['y.X_HW_WPAand11iAuthenticationMode'] = radio.wpa11iAuth || radio.wpaAuth;
      data['y.X_HW_WPAand11iEncryptionModes'] = radio.wpa11iEnc || radio.wpaEnc;
    }

    await this.withLock(async () => {
      const token = await this.runLocked(async () => {
        const page = await this.rawGet(PAGE_WLAN_BASIC);
        return parseOnttoken(page);
      });
      const payload: Record<string, unknown> = { ...data, 'x.X_HW_Token': token };
      const response = await this.runLocked(() => this.rawPost(`/set.cgi?${params.toString()}`, payload));
      if (response.includes('Result:Error') || response.includes('Result%3AError')) {
        throw new RouterError(`Le routeur a refusé la modification du Wi-Fi : ${response.trim().slice(0, 300)}`);
      }
    });
  }

  async getDebugLog(): Promise<string> {
    const body = await this.withLock(() =>
      this.runLocked(() => this.rawGet('/html/ssmp/debuglog/debuglogview.asp')),
    );
    return body;
  }

  async getTrafficStats(): Promise<Record<string, DeviceTraffic>> {
    const now = Date.now();
    if (this.trafficCached && now - this.trafficCached.at < 4000) {
      return this.trafficCached.stats;
    }
    // Firmware sans page de statistiques exploitable : inutile de reessayer
    // toutes les 15 secondes (chaque essai coute plusieurs secondes).
    if (now < this.trafficUnavailableUntil) return {};

    const sources: string[] = [this.trafficStatsUrl];
    for (const path of TRAFFIC_SOURCE_CANDIDATES) {
      if (path !== this.trafficStatsUrl) sources.push(path);
    }
    for (const path of sources) {
      try {
        const body = await this.withLock(() =>
          this.runLocked(() => this.rawGet(path)),
        );
        const stats = parseTrafficStats(body);
        if (Object.keys(stats).length > 0) {
          this.trafficCached = { at: Date.now(), stats };
          this.trafficUnavailableUntil = 0;
          return stats;
        }
      } catch (err) {
        if (!(err instanceof RouterError)) throw err;
        // source absente sur ce firmware : on essaie la suivante
      }
    }
    this.trafficUnavailableUntil = Date.now() + 5 * 60 * 1000;
    return {};
  }

  /* ------------------------------------------------------------ ecriture */

  /** Execute un CGI d'ecriture et verifie qu'il n'a pas echoue (verrou detenu). */
  private async cgiWriteLocked(
    path: string,
    data: Record<string, unknown>,
  ): Promise<string> {
    const token = await this.runLocked(() =>
      this.rawGet(PAGE_WLAN_MAC_FILTER).then((page) => parseOnttoken(page)),
    );
    const payload: Record<string, unknown> = { ...data, 'x.X_HW_Token': token };
    const response = await this.runLocked(() => this.rawPost(path, payload));
    if (response.includes('Result:Error') || response.includes('Result%3AError')) {
      throw new RouterError(
        `Le routeur a refusé l'écriture : ${response.trim().slice(0, 300)}`,
      );
    }
    return response;
  }

  private cgiWrite(path: string, data: Record<string, unknown>): Promise<string> {
    return this.withLock(() => this.cgiWriteLocked(path, data));
  }

  addWhitelistEntry(mac: string, ssid: string, deviceName = ''): Promise<void> {
    return this.cgiWrite(
      `/add.cgi?x=${OBJ_WLAN_MAC_FILTER}&RequestFile=${PAGE_WLAN_MAC_FILTER.replace(/^\//, '')}`,
      {
        'x.SourceMACAddress': mac,
        'x.SSIDName': ssid,
        'x.DeviceName': deviceName,
        'x.Enable': 1,
      },
    ).then(() => undefined);
  }

  updateWhitelistEntry(
    domain: string,
    mac: string,
    ssid: string,
    deviceName = '',
  ): Promise<void> {
    return this.cgiWrite(
      `/set.cgi?x=${domain}&RequestFile=${PAGE_WLAN_MAC_FILTER.replace(/^\//, '')}`,
      {
        'x.SourceMACAddress': mac,
        'x.SSIDName': ssid,
        'x.DeviceName': deviceName,
        'x.Enable': 1,
      },
    ).then(() => undefined);
  }

  deleteWhitelistEntry(domain: string): Promise<void> {
    return this.cgiWrite(
      `/del.cgi?RequestFile=${PAGE_WLAN_MAC_FILTER.replace(/^\//, '')}`,
      { [domain]: '' },
    ).then(() => undefined);
  }

  setFilterEnabled(enabled: boolean): Promise<void> {
    return this.cgiWrite(
      `/set.cgi?x=${OBJ_SECURITY}&RequestFile=${PAGE_WLAN_MAC_FILTER.replace(/^\//, '')}`,
      { 'x.WlanMacFilterRight': enabled ? 1 : 0 },
    ).then(() => undefined);
  }

  setPolicy(whitelist: boolean): Promise<void> {
    return this.cgiWrite(
      `/set.cgi?x=${OBJ_SECURITY}&RequestFile=${PAGE_WLAN_MAC_FILTER.replace(/^\//, '')}`,
      { 'x.WlanMacFilterPolicy': whitelist ? 1 : 0 },
    ).then(() => undefined);
  }

  /** Ferme la session d'administration du routeur. */
  async logout(): Promise<boolean> {
    return this.withLock(async () => {
      try {
        await this.rawPost('/logout.cgi');
      } catch (err) {
        // Le routeur coupe la connexion sans reponse : comportement normal.
        if (!(err instanceof RouterError)) throw err;
      } finally {
        this.loggedIn = false;
        this.cookies.clear();
      }
      return true;
    });
  }
}
