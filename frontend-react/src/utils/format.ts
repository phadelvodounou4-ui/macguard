import type { DeviceItem, MacGuardState, SsidInfo } from '../types';

export function norm(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    const date = new Date(value > 1e12 ? value : value * 1000);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const text = String(value).trim();
  const date = new Date(text.includes('T') ? text : text.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return String(value ?? '');
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return String(value ?? '');
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function ago(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '';
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return "à l'instant";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 31) return `il y a ${days} j`;
  return formatDate(date);
}

export function remaining(seconds: number): string {
  const total = Math.max(0, Number(seconds) || 0);
  if (total <= 0) return 'maintenant';
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) {
    const rest = hours % 24;
    return rest ? `${days} j ${rest} h` : `${days} j`;
  }
  if (hours >= 1) {
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  return `${Math.max(1, minutes)} min`;
}

export function formatBytes(value: number): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let size = num;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  const digits = size >= 100 || index === 0 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(digits).replace('.', ',')} ${units[index]}`;
}

export function validateMac(raw: string): { valid: boolean; mac?: string; message: string } {
  const value = String(raw ?? '').trim();
  if (!value) {
    return { valid: false, message: "Saisissez l'adresse MAC de l'appareil." };
  }
  if (!/^[0-9a-fA-F:\-\s]+$/.test(value)) {
    return { valid: false, message: 'Utilisez uniquement des chiffres et les lettres A à F.' };
  }
  const digits = value.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (digits.length < 12) {
    return {
      valid: false,
      message: `Adresse incomplète : ${digits.length}/12 caractères. Format attendu : AA:BB:CC:DD:EE:FF.`,
    };
  }
  if (digits.length > 12) {
    return { valid: false, message: 'Adresse trop longue : elle doit contenir exactement 12 caractères.' };
  }
  return {
    valid: true,
    mac: digits.match(/.{2}/g)!.join(':'),
    message: 'Adresse MAC valide.',
  };
}

export function formatMac(raw: string): string {
  const digits = String(raw ?? '').replace(/[^0-9a-fA-F]/g, '').toUpperCase().slice(0, 12);
  if (digits.length === 12) return digits.match(/.{2}/g)!.join(':');
  if (digits.length > 2) return digits.match(/.{1,2}/g)!.join(':');
  return digits;
}

export function toLocalInput(date: Date): string {
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function bandLabel(band: string): string {
  const text = String(band || '').toLowerCase();
  if (text.includes('2.4') || text.includes('2,4')) return '2,4 GHz';
  if (text.includes('5')) return '5 GHz';
  return band || '';
}

export function ssidFound(ssids: SsidInfo[], ssid: string): SsidInfo | undefined {
  return ssids.find((item) => item.internal === ssid);
}

export function ssidName(ssids: SsidInfo[], ssid: string): string {
  return ssidFound(ssids, ssid)?.name || ssid || 'Réseau inconnu';
}

export function ssidLabel(ssids: SsidInfo[], ssid: string): string {
  const found = ssidFound(ssids, ssid);
  const name = found?.name || ssid || 'Réseau inconnu';
  const band = found ? bandLabel(found.band) : '';
  return band ? `${name} · ${band}` : name;
}

export function deviceKey(mac: string, ssid: string): string {
  return `${mac.toUpperCase()}|${ssid}`;
}

export function buildDeviceItems(data: MacGuardState): DeviceItem[] {
  const expirationIndex = new Map(
    data.expirations.map((exp) => [deviceKey(exp.mac, exp.ssid), exp]),
  );

  const items: DeviceItem[] = data.devices.map((device) => {
    const key = deviceKey(device.mac, device.ssid);
    const expiration =
      device.status === 'allowed' || device.status === 'expired'
        ? expirationIndex.get(key) || null
        : null;
    return {
      key,
      mac: device.mac,
      ssid: device.ssid,
      name: device.name.trim(),
      vendor: device.vendor.trim(),
      ip: device.ip_address.trim(),
      status: device.status,
      online: device.connected,
      firstSeen: device.first_seen,
      lastSeen: device.last_seen,
      isPrivateMac: Boolean(device.is_private_mac),
      isRoaming: Boolean(device.is_roaming),
      authorizedBands: device.authorized_bands || [],
      ssidText: ssidLabel(data.router.ssids, device.ssid),
      expiration,
    };
  });

  const order: Record<string, number> = {
    pending: 0,
    allowed: 1,
    expired: 2,
    blocked: 3,
    denied: 4,
    removed: 5,
  };

  items.sort((a, b) => {
    const diff = (order[a.status] ?? 9) - (order[b.status] ?? 9);
    if (diff !== 0) return diff;
    if (a.status === 'allowed' && a.online !== b.online) return a.online ? -1 : 1;
    return (a.name || a.mac).localeCompare(b.name || b.mac, 'fr', { sensitivity: 'base' });
  });

  return items;
}

export function filterItems<T extends { name?: string; mac?: string; vendor?: string; ssidText?: string; ip?: string }>(
  items: T[],
  query: string,
  extra: (item: T) => boolean = () => true,
): T[] {
  const needle = norm(query);
  return items.filter((item) => {
    if (!extra(item)) return false;
    if (!needle) return true;
    return norm(`${item.name ?? ''} ${item.mac ?? ''} ${item.vendor ?? ''} ${item.ssidText ?? ''} ${item.ip ?? ''}`).includes(needle);
  });
}

/**
 * Source unique du compteur d'occupation de la limite (accueil, paramètres,
 * filtrage MAC). Seuls les appareils actuellement `allowed` comptent : un
 * appareil expiré est déconnecté et ne consomme plus de place.
 */
export function getDeviceStats(data: MacGuardState) {
  const allowedDevices = data.devices.filter((d) => d.status === 'allowed');
  const allowedMacs = new Set(allowedDevices.map((d) => d.mac.toUpperCase()));
  const entriesBySsid: Record<string, number> = {};
  for (const d of allowedDevices) {
    entriesBySsid[d.ssid] = (entriesBySsid[d.ssid] || 0) + 1;
  }

  // Occupation par bande : uniquement si les SSID exposent réellement leur bande.
  const bandBySsid = new Map<string, '2,4 GHz' | '5 GHz'>();
  const availableBands = new Set<'2,4 GHz' | '5 GHz'>();
  for (const ssid of data.router.ssids) {
    const label = bandLabel(ssid.band);
    if (label === '2,4 GHz' || label === '5 GHz') {
      bandBySsid.set(ssid.internal, label);
      availableBands.add(label);
    }
  }
  const bandMacs: Record<'2,4 GHz' | '5 GHz', Set<string>> = {
    '2,4 GHz': new Set<string>(),
    '5 GHz': new Set<string>(),
  };
  for (const d of allowedDevices) {
    const band = bandBySsid.get(d.ssid);
    if (band) bandMacs[band].add(d.mac.toUpperCase());
  }
  const byBand = (['2,4 GHz', '5 GHz'] as const)
    .filter((band) => availableBands.has(band))
    .map((band) => ({ band, used: bandMacs[band].size }));

  return {
    used: allowedMacs.size,
    entriesBySsid,
    byBand,
  };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

