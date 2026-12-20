/**
 * Analyse des reponses HTML/JS du routeur (portage de router/parsing.py).
 *
 * Le routeur n'expose pas d'API JSON : les pages embarquent du JavaScript
 * contenant les donnees. Ce module transforme ces blobs bruts en objets
 * stables, en isolant le fragile (regex) du reste du code.
 */

import { RouterParseError } from './errors.ts';

/* ------------------------------------------------------------------ regex */

const RE_JS_ESCAPE = /\\x([0-9A-Fa-f]{2})/g;
// En JavaScript, un antislash devant un caractere qui n'est pas un echappement
// valide est simplement ignore : "\[" vaut "[". Le firmware s'en sert pour
// echapper les crochets des traces de journal.
const RE_JS_LOOSE_ESCAPE = /\\([^xu0-7\\'"nrtbfv])/g;
export const RE_MAC = /([0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5})/;
const RE_MAC_FULL = /^([0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5})$/;
const RE_MAC_FILTER_ENTRY =
  /new\s+stMacFilter\s*\(\s*"([^"]+)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\)/g;
const RE_ATTACH_CONF =
  /new\s+stAttachConf\s*\(\s*"([^"]+)"\s*,\s*"?([^"\)]+)"?\s*\)/g;
const RE_ONTTOKEN =
  /name=["']onttoken["'][^>]*?value=["']([0-9a-fA-F]+)["']/;
const RE_USER_DEVICE = /new\s+USERDevice\s*\(([^)]*)\)/g;
const RE_WLAN_INFO = /new\s+stWlanInfo\s*\(([^)]*)\)/g;
const RE_LOG_BLOB = /\.value\s*=\s*'([\s\S]{10,}?)\\?'\s*;/g;

const RE_WLAN_ST = /new\s+stWlan\s*\((.*?)\)/g;
const RE_WLAN_PSK = /new\s+stPreSharedKey\s*\((.*?)\)/g;

/* ------------------------------------------------------------------ types */

export interface WhitelistEntry {
  domain: string;
  ssid: string;
  device_name: string;
  mac: string;
}

export interface FilterState {
  enabled: boolean;
  policy: 'whitelist' | 'blacklist';
  per_ssid_policy: Record<string, string>;
}

export interface LanDevice {
  mac: string;
  ip_address: string;
  ssid: string;
  hostname: string;
  status: string;
  last_seen: string;
  device_type: string;
  alias: string;
  port_type: string;
  ip_type: string;
  isOnline: boolean;
}

export interface SsidInfo {
  internal: string;
  visible_name: string;
  band: string;
  enabled: boolean;
  number: number;
}

export interface DeviceTraffic {
  mac: string;
  rx_bytes: number;
  tx_bytes: number;
  total_bytes: number;
}

export interface WlanRadioConfig {
  domain: string;
  instance: number;
  ssid: string;
  enabled: boolean;
  advertised: boolean;
  beaconType: string;
  wpaEnc: string;
  wpaAuth: string;
  wpa11iEnc: string;
  wpa11iAuth: string;
  password: string;
}


/* ------------------------------------------------------------------ outils */

function htmlUnescape(text: string): string {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Decode les echappements \xNN utilises par le firmware. */
export function decodeJsEscapes(text: string): string {
  const decoded = String(text || '').replace(RE_JS_ESCAPE, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  return decoded.replace(RE_JS_LOOSE_ESCAPE, '$1');
}

/** Normalise une adresse MAC en majuscules separees par ":". */
export function normalizeMac(mac: string): string {
  if (!mac) return '';
  const cleaned = String(mac).replace(/[^0-9A-Fa-f]/g, '');
  if (cleaned.length !== 12) return String(mac).trim().toUpperCase();
  let out = '';
  for (let i = 0; i < 12; i += 2) {
    if (i) out += ':';
    out += cleaned.slice(i, i + 2).toUpperCase();
  }
  return out;
}

/** Normalise un identifiant de SSID ("SSID5" -> "SSID-5"). */
export function normalizeSsid(value: string): string {
  const text = String(value || '').trim();
  const match = /^ssid[-_ ]?(\d+)$/i.exec(text);
  if (match) return `SSID-${parseInt(match[1], 10)}`;
  return text;
}

/** Vrai si la chaine est une adresse MAC valide (6 octets hexadecimaux). */
export function isValidMac(mac: string): boolean {
  const text = String(mac || '').trim();
  return RE_MAC_FULL.test(text) && text.replace(/[^0-9A-Fa-f]/g, '').length === 12;
}

/** Decoupe les arguments d'un appel JS en tenant compte des guillemets. */
export function splitJsArgs(args: string): string[] {
  const values: string[] = [];
  let current = '';
  let inString = false;
  let quoteChar = '';
  let escaped = false;

  for (const char of String(args || '')) {
    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }
    if (char === '\\') {
      current += char;
      escaped = true;
      continue;
    }
    if (inString) {
      if (char === quoteChar) inString = false;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quoteChar = char;
      continue;
    }
    if (char === ',') {
      values.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  values.push(current.trim());
  return values;
}

function ssidNumberOf(ssid: string): number {
  const match = /(\d+)$/.exec(String(ssid || ''));
  return match ? parseInt(match[1], 10) : 0;
}

/* ------------------------------------------------------------------ parseurs */

export function extractLogText(pageHtml: string): string {
  const chunks: string[] = [];
  const re = new RegExp(RE_LOG_BLOB.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(pageHtml)) !== null) {
    let blob = decodeJsEscapes(match[1]);
    if (blob.endsWith("'")) blob = blob.slice(0, -1);
    chunks.push(blob);
  }
  return chunks.join('\n');
}

export function parseWhitelist(pageHtml: string): WhitelistEntry[] {
  const decoded = decodeJsEscapes(pageHtml);
  const entries: WhitelistEntry[] = [];
  const re = new RegExp(RE_MAC_FILTER_ENTRY.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(decoded)) !== null) {
    const mac = normalizeMac(match[4]);
    if (!isValidMac(mac)) continue;
    entries.push({
      domain: match[1],
      ssid: normalizeSsid(match[2].trim()),
      device_name: htmlUnescape(match[3]).trim(),
      mac,
    });
  }
  return entries;
}

export function parseFilterState(pageHtml: string): FilterState {
  const decoded = decodeJsEscapes(pageHtml);

  const enableMatch = /var\s+enableFilter\s*=\s*['"](\d)['"]/.exec(decoded);
  const enabled = Boolean(enableMatch && enableMatch[1] === '1');

  const modeMatch = /var\s+Mode\s*=\s*['"](\d)['"]/.exec(decoded);
  const policy: 'whitelist' | 'blacklist' =
    modeMatch && modeMatch[1] === '1' ? 'whitelist' : 'blacklist';

  const perSsid: Record<string, string> = {};
  const re = new RegExp(RE_ATTACH_CONF.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(decoded)) !== null) {
    const domain = match[1];
    const rawPolicy = match[2].trim();
    const value = Number.parseInt(rawPolicy, 10);
    if (!Number.isFinite(value)) continue;
    const inst = /WLANConfiguration\.(\d+)/.exec(domain);
    if (!inst) continue;
    perSsid[`SSID-${inst[1]}`] = value === 1 ? 'whitelist' : 'blacklist';
  }

  return { enabled, policy, per_ssid_policy: perSsid };
}

export function parseOnttoken(pageHtml: string): string {
  const match = RE_ONTTOKEN.exec(pageHtml);
  if (!match) {
    throw new RouterParseError(
      "Jeton 'onttoken' introuvable dans la page : session expiree ou " +
        'firmware inattendu. Reconnectez-vous au routeur et reessayez.',
    );
  }
  return match[1];
}

export function parseLanDevices(devinfoJs: string): LanDevice[] {
  const decoded = decodeJsEscapes(devinfoJs);
  const devices: LanDevice[] = [];
  const seen = new Set<string>();
  const re = new RegExp(RE_USER_DEVICE.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = re.exec(decoded)) !== null) {
    const args = splitJsArgs(match[1]);
    if (args.length < 10) continue;
    const value = (index: number): string =>
      index < args.length ? args[index].trim() : '';
    const mac = normalizeMac(value(2));
    if (!isValidMac(mac)) continue;
    const key = `${mac}|${value(1)}|${value(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const status = value(6);
    devices.push({
      mac,
      ip_address: value(1),
      ssid: normalizeSsid(value(3)),
      ip_type: value(4),
      device_type: value(5),
      status,
      port_type: value(7),
      last_seen: value(8),
      hostname: value(9),
      alias: value(13),
      isOnline: status.toLowerCase() === 'online',
    });
  }
  return devices;
}

export function parseWlanBasicConfig(html: string): WlanRadioConfig[] {
  const decoded = decodeJsEscapes(html);
  const keys = new Map<string, string>();
  const reKey = new RegExp(RE_WLAN_PSK.source, 'g');
  let km: RegExpExecArray | null;
  while ((km = reKey.exec(decoded)) !== null) {
    const a = splitJsArgs(km[1]);
    if (a.length >= 3) {
      keys.set(a[0].trim(), htmlUnescape(a[2] || ''));
    }
  }

  const radios: WlanRadioConfig[] = [];
  const reWlan = new RegExp(RE_WLAN_ST.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = reWlan.exec(decoded)) !== null) {
    const a = splitJsArgs(m[1]);
    if (a.length < 18) continue;
    const domain = a[0].trim();
    const instMatch = /WLANConfiguration\.(\d+)/.exec(domain);
    if (!instMatch) continue;
    const instance = parseInt(instMatch[1], 10);
    const beaconType = (a[8] || '').trim();
    radios.push({
      domain,
      instance,
      ssid: htmlUnescape(a[3] || ''),
      enabled: (a[4] || '').trim() === '1',
      advertised: (a[6] || '').trim() === '1',
      beaconType,
      wpaEnc: (a[12] || '').trim(),
      wpaAuth: (a[13] || '').trim(),
      wpa11iEnc: (a[16] || '').trim(),
      wpa11iAuth: (a[17] || '').trim(),
      password: keys.get(`${domain}.PreSharedKey.1`) || '',
    });
  }
  return radios.sort((a, b) => a.instance - b.instance);
}

export function parseWlanInfo(wlanListJs: string): SsidInfo[] {
  const decoded = decodeJsEscapes(wlanListJs);
  const ssids = new Map<string, SsidInfo>();
  const re = new RegExp(RE_WLAN_INFO.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = re.exec(decoded)) !== null) {
    const args = splitJsArgs(match[1]);
    if (args.length < 6) continue;
    const domain = args[0].trim();
    const visible = htmlUnescape(args[2].trim());
    const band = args[5].trim();
    const inst = /WLANConfiguration\.(\d+)/.exec(domain);
    if (!inst) continue;
    const number = parseInt(inst[1], 10);
    ssids.set(`SSID-${number}`, {
      internal: `SSID-${number}`,
      visible_name: visible,
      band,
      enabled: args[3].trim() === '1' && args[4].trim() === '1',
      number,
    });
  }

  return Array.from(ssids.values()).sort((a, b) => a.number - b.number);
}

export function parseTrafficStats(body: string): Record<string, DeviceTraffic> {
  const stats: Record<string, DeviceTraffic> = {};
  for (const rawLine of String(body || '').split(/\r?\n/)) {
    const line = decodeJsEscapes(rawLine);
    const macMatch = RE_MAC.exec(line);
    if (!macMatch) continue;
    const mac = normalizeMac(macMatch[1]);
    if (!isValidMac(mac)) continue;
    const tail = line.slice(macMatch.index + macMatch[0].length);
    const numbers = (tail.match(/\d+/g) || []).map((n) => parseInt(n, 10));
    const rx = numbers.length > 0 ? numbers[0] : 0;
    const tx = numbers.length > 1 ? numbers[1] : 0;
    const total = rx || tx ? rx + tx : numbers.length > 0 ? numbers[0] : 0;
    stats[mac] = { mac, rx_bytes: rx, tx_bytes: tx, total_bytes: total };
  }
  return stats;
}

export { ssidNumberOf };
