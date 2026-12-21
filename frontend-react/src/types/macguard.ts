export type NavRoute =
  | 'dashboard'
  | 'devices'
  | 'schedules'
  | 'mac-filter'
  | 'monitoring'
  | 'history'
  | 'settings'
  | 'connect';

export type SettingsSection =
  | 'router'
  | 'limits'
  | 'wifi'
  | 'tethering'
  | 'appearance'
  | 'security'
  | 'diagnostic'
  | 'guide';

export type DeviceStatus = 'connected' | 'authorized' | 'expired' | 'blocked' | 'removed' | 'pending';

export type DeviceCategory = 'phone' | 'laptop' | 'tablet' | 'tv' | 'console' | 'iot' | 'unknown';

export type SsidBand = '2.4G' | '5G';

export type AccessPlan = 'permanent' | '24h' | '48h' | 'custom';

export interface MacDevice {
  mac: string;
  name: string;
  owner: string;
  vendor: string;
  ip: string | null;
  category: DeviceCategory;
  ssid: SsidBand;
  ssidName: string;
  connected: boolean;
  whitelisted: boolean;
  status: DeviceStatus;
  plan: AccessPlan;
  authorizedAt: string | null;
  expiresAt: string | null;
  lastSeen: string;
  signalDbm: number | null;
  rxBytes: number;
  txBytes: number;
  rateMbps: number | null;
  hotspotSuspect: boolean;
  hotspotReason: string | null;
  hotspotScore: number;
  ttlObserved: number | null;
  activeConnections: number;
  removedAt: string | null;
  blockedReason: string | null;
  notes: string;
}

export interface SsidOccupation {
  band: SsidBand;
  ssidName: string;
  used: number;
  max: number;
  channel: number;
  enabled: boolean;
  password: string;
  security: string;
  connectedCount: number;
}

export interface MacGuardLimit {
  globalMax: number;
  authorizedCount: number;
  perSsidMax: number;
  entries_by_ssid: Record<string, { used: number; max: number; band: SsidBand }>;
}

export interface ScheduleRule {
  id: string;
  label: string;
  days: string[];
  startTime: string;
  endTime: string;
  enabled: boolean;
  scope: 'all_timed' | 'selected';
  targetMacs: string[];
  action: 'block' | 'pause_wifi';
}

export type HistoryCategory =
  | 'connection'
  | 'authorization'
  | 'expiration'
  | 'block'
  | 'tethering'
  | 'router';

export interface HistoryEvent {
  id: string;
  timestamp: string;
  category: HistoryCategory;
  title: string;
  detail: string;
  mac?: string;
  deviceName?: string;
  actor: 'Manuel' | 'Auto-expiration' | 'Détection' | 'Box Celtis';
  severity: 'info' | 'ok' | 'warn' | 'danger';
}

export interface RouterInfo {
  model: string;
  provider: string;
  gateway: string;
  firmware: string;
  serial: string;
  uptimeSeconds: number;
  sessionActive: boolean;
  sessionMode: 'standalone' | 'python-proxy';
  singleSessionLock: boolean;
  lastSync: string;
  latencyMs: number;
  connectedTotal: number;
  wanStatus: 'online' | 'degraded' | 'offline';
  wanIp: string;
}

export interface MacFilterConfig {
  enabled: boolean;
  mode: 'whitelist' | 'blacklist';
  temporaryOpenUntil: string | null;
  temporaryOpenDurationMin: number;
  lastApplied: string;
}

export interface TetheringConfig {
  enabled: boolean;
  sensitivity: 'low' | 'normal' | 'strict';
  ttlThreshold: number;
  connectionSpikeThreshold: number;
  trafficSourceAvailable: boolean;
  trafficSourceName: string;
}

export interface AppSettings {
  routerUrl: string;
  routerUsername: string;
  routerLockTimeoutSec: number;
  globalDeviceLimit: number;
  expiryWarningHours: number;
  localNotifications: boolean;
  theme: 'light' | 'dark' | 'system';
  pinEnabled: boolean;
  pinCode: string;
  managers: { id: string; name: string; role: string; addedAt: string }[];
}

export interface DiagnosticCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error';
  value: string;
  detail: string;
}

export interface MacGuardState {
  router: RouterInfo;
  macFilter: MacFilterConfig;
  ssids: SsidOccupation[];
  limit: MacGuardLimit;
  devices: MacDevice[];
  scheduleRules: ScheduleRule[];
  history: HistoryEvent[];
  tethering: TetheringConfig;
  settings: AppSettings;
  diagnostics: DiagnosticCheck[];
  lastUpdated: string;
}

export interface RawBackendState {
  router?: Partial<RouterInfo>;
  mac_filter?: Partial<MacFilterConfig>;
  ssids?: SsidOccupation[];
  limit?: Partial<MacGuardLimit>;
  devices?: MacDevice[];
  schedule_rules?: ScheduleRule[];
  history?: HistoryEvent[];
  tethering?: Partial<TetheringConfig>;
  settings?: Partial<AppSettings>;
  diagnostics?: DiagnosticCheck[];
  last_updated?: string;
}
