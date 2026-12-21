export type DeviceStatus = 'pending' | 'allowed' | 'expired' | 'blocked' | 'denied' | 'removed';

export type FilterPolicy = 'whitelist' | 'blacklist';

export type ThemeMode = 'auto' | 'light' | 'dark';

export type ViewId =
  | 'tableau-de-bord'
  | 'appareils'
  | 'connectes'
  | 'autorises'
  | 'filtrage'
  | 'decouverte'
  | 'programmations'
  | 'surveillance'
  | 'historique'
  | 'routeur'
  | 'securite'
  | 'parametres'
  | 'diagnostic'
  | 'guide';

export type DevicesTab = 'tous' | 'connectes' | 'autorises' | 'expires' | 'bloques' | 'retires';

export interface SsidInfo {
  internal: string;
  name: string;
  band: string;
  enabled: boolean;
}

export interface RouterFilter {
  enabled: boolean;
  policy: FilterPolicy;
}

export interface RouterState {
  connected: boolean;
  error: string | null;
  session: 'ouverte' | 'fermée' | 'erreur';
  filter: RouterFilter;
  ssids: SsidInfo[];
}

export interface ExpirationInfo {
  mac: string;
  ssid: string;
  name: string;
  vendor?: string;
  expires_at: string;
  remaining_seconds: number;
  expired: boolean;
  consumed?: boolean;
  forfait?: boolean;
  budget_seconds?: number;
  valid_seconds?: number;
  authorized_at?: string;
  used_seconds?: number;
  valid?: boolean;
}

export interface DeviceRecord {
  mac: string;
  ssid: string;
  name: string;
  vendor: string;
  ip_address: string;
  status: DeviceStatus;
  connected: boolean;
  first_seen: string;
  last_seen: string;
  is_private_mac?: boolean;
  is_roaming?: boolean;
  authorized_bands?: string[];
  source?: string;
}

export interface DeviceItem {
  key: string;
  mac: string;
  ssid: string;
  name: string;
  vendor: string;
  ip: string;
  status: DeviceStatus;
  online: boolean;
  firstSeen: string;
  lastSeen: string;
  isPrivateMac: boolean;
  isRoaming: boolean;
  authorizedBands: string[];
  ssidText: string;
  expiration: ExpirationInfo | null;
}

export interface TrafficEntry {
  mac: string;
  rx_bytes: number;
  tx_bytes: number;
  total_bytes: number;
}

export type EventAction =
  | 'detected'
  | 'allowed'
  | 'denied'
  | 'removed'
  | 'blocked'
  | 'expired'
  | 'limit_reached'
  | 'error'
  | 'info'
  | 'tethering';

export interface EventEntry {
  id: string;
  ts: string;
  action: EventAction;
  name?: string;
  mac?: string;
  ssid?: string;
  detail?: string;
}

export interface TetheringAlert {
  active: boolean;
  mac: string;
  name: string;
  ip_address: string;
  total_bytes: number;
  detail: string;
}

export type TetheringRiskLevel = 'normal' | 'low' | 'medium' | 'high';

export type TetheringSuspicionStatus =
  | 'open'
  | 'warned'
  | 'limited'
  | 'quarantined'
  | 'blocked'
  | 'dismissed';

export type TetheringSignalCode =
  | 'volume_spike'
  | 'volume_ratio'
  | 'heavy_for_mobile'
  | 'traffic_burst'
  | 'repeat_pattern';

export interface TetheringSignal {
  code: TetheringSignalCode;
  label: string;
  weight: number;
  detail: string;
}

export interface TetheringSettings {
  enabled: boolean;
  lowThreshold: number;
  mediumThreshold: number;
  highThreshold: number;
  totalHeavyMb: number;
  ratioMultiplier: number;
  repeatWindowMinutes: number;
  repeatCountThreshold: number;
}

export interface TetheringSuspicion {
  id: string;
  mac: string;
  ssid: string;
  name: string;
  ip: string;
  score: number;
  level: TetheringRiskLevel;
  signals: TetheringSignal[];
  totalBytes: number;
  status: TetheringSuspicionStatus;
  firstDetectedAt: string;
  lastDetectedAt: string;
  note?: string;
}

export interface MacGuardState {
  router: RouterState;
  limit: {
    value: number;
    router_max_per_ssid: number;
    used?: number;
    entries_by_ssid?: Record<string, number>;
  };
  devices: DeviceRecord[];
  expirations: ExpirationInfo[];
  traffic: Record<string, TrafficEntry>;
  traffic_source: 'capture' | 'routeur' | 'indisponible';
  capture: {
    running: boolean;
    packets: number;
    resolved: number;
    interface: string;
    note: string;
  };
  tethering: TetheringAlert;
  tethering_settings?: TetheringSettings;
  tethering_suspicions?: TetheringSuspicion[];
  heavy_usage_threshold_mb: number;
  discovery: {
    active: boolean;
    duration: number;
    remaining: number;
    endsAt: number | null;
  };
  loopback_only: boolean;
  monitor: {
    enabled: boolean;
    interval: number;
    last_run: string;
    last_error: string | null;
  };
  events: EventEntry[];
  server_time: string;
}

export interface ToastMessage {
  id: string;
  message: string;
  variant: 'success' | 'error' | 'warning' | 'info';
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'primary' | 'success';
  onConfirm: () => void;
}

export interface PromptOptions {
  title: string;
  message: string;
  label?: string;
  value?: string;
  placeholder?: string;
  confirmText?: string;
  onConfirm: (value: string) => void;
}
