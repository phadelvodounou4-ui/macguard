import type {
  DeviceRecord,
  MacGuardState,
  TetheringRiskLevel,
  TetheringSettings,
  TetheringSignal,
  TetheringSuspicion,
  TetheringSuspicionStatus,
} from '../types';
import { formatBytes, norm } from './format';

const MB = 1024 * 1024;

export const DEFAULT_TETHERING_SETTINGS: TetheringSettings = {
  enabled: true,
  lowThreshold: 20,
  mediumThreshold: 45,
  highThreshold: 70,
  totalHeavyMb: 500,
  ratioMultiplier: 2.2,
  repeatWindowMinutes: 60,
  repeatCountThreshold: 2,
};

export const RISK_META: Record<
  TetheringRiskLevel,
  { label: string; tone: 'muted' | 'info' | 'warning' | 'danger'; barClass: string }
> = {
  normal: { label: 'Normal', tone: 'muted', barClass: 'bg-[var(--mg-ink-muted)]' },
  low: { label: 'Faible', tone: 'info', barClass: 'bg-[var(--mg-info)]' },
  medium: { label: 'Moyen', tone: 'warning', barClass: 'bg-[var(--mg-warning)]' },
  high: { label: 'Fort', tone: 'danger', barClass: 'bg-[var(--mg-danger)]' },
};

export const SUSPICION_STATUS_META: Record<
  TetheringSuspicionStatus,
  { label: string; tone: 'warning' | 'info' | 'danger' | 'muted' | 'success' }
> = {
  open: { label: 'À vérifier', tone: 'warning' },
  warned: { label: 'Averti', tone: 'info' },
  limited: { label: 'Limité (1 h)', tone: 'warning' },
  quarantined: { label: 'En quarantaine', tone: 'danger' },
  blocked: { label: 'Bloqué', tone: 'danger' },
  dismissed: { label: 'Ignoré (faux positif)', tone: 'muted' },
};

export function resolveTetheringSettings(settings?: Partial<TetheringSettings>): TetheringSettings {
  const s = { ...DEFAULT_TETHERING_SETTINGS, ...(settings || {}) };
  const low = Math.max(10, Math.min(60, Number(s.lowThreshold) || DEFAULT_TETHERING_SETTINGS.lowThreshold));
  const medium = Math.max(low + 5, Math.min(85, Number(s.mediumThreshold) || DEFAULT_TETHERING_SETTINGS.mediumThreshold));
  const high = Math.max(medium + 5, Math.min(100, Number(s.highThreshold) || DEFAULT_TETHERING_SETTINGS.highThreshold));
  return {
    enabled: Boolean(s.enabled),
    lowThreshold: low,
    mediumThreshold: medium,
    highThreshold: high,
    totalHeavyMb: Math.max(50, Math.min(50000, Number(s.totalHeavyMb) || DEFAULT_TETHERING_SETTINGS.totalHeavyMb)),
    ratioMultiplier: Math.max(1.2, Math.min(10, Number(s.ratioMultiplier) || DEFAULT_TETHERING_SETTINGS.ratioMultiplier)),
    repeatWindowMinutes: Math.max(10, Math.min(10080, Number(s.repeatWindowMinutes) || DEFAULT_TETHERING_SETTINGS.repeatWindowMinutes)),
    repeatCountThreshold: Math.max(1, Math.min(20, Number(s.repeatCountThreshold) || DEFAULT_TETHERING_SETTINGS.repeatCountThreshold)),
  };
}

export function isMobileLike(device: Pick<DeviceRecord, 'name' | 'vendor'>): boolean {
  const hay = norm(`${device.name} ${device.vendor}`);
  if (/television|tv|ecran|console|playstation|xbox|nintendo|chromecast|decodeur/.test(hay)) {
    return false;
  }
  return /iphone|ipad|android|samsung|phone|mobile|telephone|tablette|tablet|tecno|xiaomi|huawei|oppo|pixel|infinix|itel|redmi/.test(hay);
}

export function isComputerLike(device: Pick<DeviceRecord, 'name' | 'vendor'>): boolean {
  const hay = norm(`${device.name} ${device.vendor}`);
  return /\bpc\b|desktop|windows|ordinateur|laptop|macbook|lenovo|asus|dell|imac|\bhp\b/.test(hay);
}

function getMedian(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function scoreToLevel(score: number, settings: TetheringSettings): TetheringRiskLevel {
  if (score >= settings.highThreshold) return 'high';
  if (score >= settings.mediumThreshold) return 'medium';
  if (score >= settings.lowThreshold) return 'low';
  return 'normal';
}

export function analyzeTethering(
  data: MacGuardState,
  customSettings?: Partial<TetheringSettings>,
): TetheringSuspicion[] {
  const settings = resolveTetheringSettings(customSettings ?? data.tethering_settings);
  const existingList = data.tethering_suspicions || [];
  const existingByMac = new Map(existingList.map((s) => [s.mac.toUpperCase(), s]));

  if (!settings.enabled) {
    return existingList;
  }

  const trafficSamples = Object.values(data.traffic)
    .map((t) => t.total_bytes)
    .filter((b) => Number.isFinite(b) && b > 0);
  const medianBytes = getMedian(trafficSamples);

  const windowCutoffMs = Date.now() - settings.repeatWindowMinutes * 60_000;
  const nowIso = new Date().toISOString();

  // Deduplicate devices by MAC keeping the allowed/online entry preferentially
  const uniqueDevices = new Map<string, DeviceRecord>();
  for (const d of data.devices) {
    const key = d.mac.toUpperCase();
    const current = uniqueDevices.get(key);
    if (
      !current ||
      (d.status === 'allowed' && current.status !== 'allowed') ||
      (d.status === current.status && d.connected && !current.connected)
    ) {
      uniqueDevices.set(key, d);
    }
  }

  const heavyBytes = settings.totalHeavyMb * MB;
  const results: TetheringSuspicion[] = [];
  const seenMacs = new Set<string>();

  for (const device of uniqueDevices.values()) {
    const macUpper = device.mac.toUpperCase();
    const sample = data.traffic[device.mac] || data.traffic[macUpper];
    const totalBytes = sample?.total_bytes || 0;
    const rxBytes = sample?.rx_bytes || 0;
    const txBytes = sample?.tx_bytes || 0;

    // Count recent heavy-usage / tethering events for this MAC
    const repeatCount = data.events.filter((ev) => {
      if (ev.action !== 'tethering') return false;
      if ((ev.mac || '').toUpperCase() !== macUpper) return false;
      const ts = new Date(ev.ts).getTime();
      return Number.isFinite(ts) && ts >= windowCutoffMs;
    }).length;

    // Ignore devices that are already removed/blocked unless we already track a suspicion
    const existing = existingByMac.get(macUpper);
    if (device.status !== 'allowed' && device.status !== 'pending' && !existing) {
      continue;
    }

    const signals: TetheringSignal[] = [];

    // 1. High cumulative volume
    if (totalBytes >= heavyBytes * 2) {
      signals.push({
        code: 'volume_spike',
        label: 'Volume très élevé',
        weight: 30,
        detail: `${formatBytes(totalBytes)} consommés (plus du double du seuil de ${settings.totalHeavyMb} Mo).`,
      });
    } else if (totalBytes >= heavyBytes) {
      signals.push({
        code: 'volume_spike',
        label: 'Volume élevé',
        weight: 20,
        detail: `${formatBytes(totalBytes)} consommés (au-dessus du seuil de ${settings.totalHeavyMb} Mo).`,
      });
    }

    // 2. Significantly above network median
    if (medianBytes > 50 * MB && totalBytes >= medianBytes * settings.ratioMultiplier) {
      const ratio = (totalBytes / medianBytes).toFixed(1).replace('.', ',');
      signals.push({
        code: 'volume_ratio',
        label: 'Consommation hors norme',
        weight: 25,
        detail: `${ratio}× supérieure à la médiane du réseau (${formatBytes(medianBytes)}).`,
      });
    }

    // 3. Mobile device carrying multi-device-like traffic
    if (isMobileLike(device) && totalBytes >= heavyBytes) {
      signals.push({
        code: 'heavy_for_mobile',
        label: 'Profil mobile très sollicité',
        weight: 20,
        detail: 'Un téléphone ou une tablette consomme rarement autant sans partage ou gros téléchargement.',
      });
    }

    // 4. Elevated upload ratio (TX) on a substantial transfer
    const txRatio = totalBytes > 0 ? txBytes / totalBytes : 0;
    if (totalBytes >= 100 * MB && txRatio >= 0.18 && rxBytes > 0) {
      signals.push({
        code: 'traffic_burst',
        label: 'Trafic montant inhabituel',
        weight: 15,
        detail: `${Math.round(txRatio * 100)} % d’envoi (${formatBytes(txBytes)}) — fréquent lors d’un relais ou partage actif.`,
      });
    } else if (isComputerLike(device) && totalBytes >= heavyBytes * 3 && device.connected) {
      signals.push({
        code: 'traffic_burst',
        label: 'Charge continue sur PC',
        weight: 15,
        detail: 'Un ordinateur très actif peut repartager le Wi-Fi (hotspot intégré).',
      });
    }

    // 5. Repeated tethering/heavy-usage alerts in event log
    if (repeatCount >= settings.repeatCountThreshold) {
      signals.push({
        code: 'repeat_pattern',
        label: 'Alertes répétées',
        weight: 20,
        detail: `${repeatCount} alerte${repeatCount > 1 ? 's' : ''} de trafic dans les ${settings.repeatWindowMinutes} dernières minutes.`,
      });
    } else if (repeatCount >= 1) {
      signals.push({
        code: 'repeat_pattern',
        label: 'Antécédent récent',
        weight: 10,
        detail: `1 alerte déjà enregistrée sur cet appareil (${settings.repeatWindowMinutes} dernières min).`,
      });
    }

    const score = Math.min(100, signals.reduce((sum, sig) => sum + sig.weight, 0));
    const level = scoreToLevel(score, settings);

    if (level !== 'normal' || existing) {
      seenMacs.add(macUpper);
      let status: TetheringSuspicionStatus = existing?.status || 'open';
      if (device.status === 'blocked' || device.status === 'denied') {
        status = 'blocked';
      } else if (device.status === 'removed' && status === 'open') {
        status = 'quarantined';
      } else if (device.status === 'allowed' && (status === 'blocked' || status === 'quarantined')) {
        status = level === 'normal' ? 'dismissed' : 'open';
      }

      results.push({
        id: existing?.id || `susp-${macUpper}`,
        mac: device.mac,
        ssid: device.ssid,
        name: device.name || device.mac,
        ip: device.ip_address || '',
        score,
        level,
        signals,
        totalBytes,
        status,
        firstDetectedAt: existing?.firstDetectedAt || nowIso,
        lastDetectedAt: nowIso,
        note: existing?.note,
      });
    }
  }

  // Keep any previously tracked suspicions whose device was no longer listed
  for (const existing of existingList) {
    if (!seenMacs.has(existing.mac.toUpperCase())) {
      results.push(existing);
    }
  }

  return results.sort((a, b) => {
    const aOpen = a.status === 'open' || a.status === 'warned' || a.status === 'limited';
    const bOpen = b.status === 'open' || b.status === 'warned' || b.status === 'limited';
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    return b.score - a.score;
  });
}

export function getActiveSuspicions(list: TetheringSuspicion[] = []): TetheringSuspicion[] {
  return list.filter(
    (s) =>
      (s.status === 'open' || s.status === 'warned' || s.status === 'limited') &&
      s.level !== 'normal',
  );
}

export function getSuspicionMap(list: TetheringSuspicion[] = []): Map<string, TetheringSuspicion> {
  const map = new Map<string, TetheringSuspicion>();
  for (const s of getActiveSuspicions(list)) {
    map.set(s.mac.toUpperCase(), s);
  }
  return map;
}
