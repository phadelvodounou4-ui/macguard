import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  Clock,
  ChevronRight,
  Copy,
  Globe,
  Laptop,
  Plus,
  RotateCcw,
  Router,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { DeviceItem, MacGuardState, ViewId, DevicesTab } from '../types';
import { CLOSED_STATUSES } from '../data/initialState';
import {
  ago,
  bandLabel,
  buildDeviceItems,
  filterItems,
  formatBytes,
  formatDate,
  formatDateTime,
  getDeviceStats,
  remaining,
  ssidName,
} from '../utils/format';
import {
  Button,
  Card,
  DeviceIdentity,
  EmptyState,
  FilterToolbar,
  InlineAlert,
  KeyValueGrid,
  KpiCard,
  SearchField,
  SegmentedControl,
  SemanticText,
  StatusLabel,
  ViewHead,
} from '../components/ui';
import { getActiveSuspicions, getSuspicionMap, RISK_META } from '../utils/tethering';
import {
  DeviceActionControls,
  EventRow,
  ExpirationSummary,
  type DeviceActionHandlers,
} from '../components/ActionHelpers';

export interface ViewProps {
  data: MacGuardState;
  navigate: (view: ViewId, tab?: DevicesTab) => void;
  onCopyMac: (mac: string) => void;
  deviceHandlers: DeviceActionHandlers;
}

/* ------------------------------------------------------------------ 1. Tableau de bord */
export function DashboardView({ data, navigate }: ViewProps) {
  const items = buildDeviceItems(data);
  const stats = getDeviceStats(data);
  const allowed = items.filter((d) => d.status === 'allowed');
  const online = allowed.filter((d) => d.online);
  const pending = items.filter((d) => d.status === 'pending');

  const used = stats.used;
  const maxLimit = Math.max(1, data.limit.value);
  const over = used > maxLimit;
  const overCount = Math.max(0, used - maxLimit);
  const applyPct = over ? (maxLimit / Math.max(used, 1)) * 100 : (used / maxLimit) * 100;
  const redPct = over ? (overCount / Math.max(used, 1)) * 100 : 0;

  // Doublons MAC (même MAC sur plusieurs noms/entrées) — signal factuel existant côté données
  const macCounts = new Map<string, number>();
  for (const d of data.devices) {
    const mac = (d.mac || '').toLowerCase();
    if (!mac) continue;
    macCounts.set(mac, (macCounts.get(mac) || 0) + 1);
  }
  const duplicateMacs = Array.from(macCounts.values()).filter((n) => n > 1).length;

  type AlertItem = { id: string; tone: 'warning' | 'danger' | 'info'; text: string; actionLabel: string; onAction: () => void };
  const alerts: AlertItem[] = [];
  if (!data.router.connected) {
    alerts.push({
      id: 'offline',
      tone: 'danger',
      text: data.router.error || 'La box est hors ligne ou injoignable.',
      actionLabel: 'Ouvrir les paramètres',
      onAction: () => navigate('parametres'),
    });
  }
  if (over) {
    alerts.push({
      id: 'limit',
      tone: 'danger',
      text: `Limite dépassée : ${used} appareils autorisés pour ${maxLimit} maximum.`,
      actionLabel: 'Voir les autorisés',
      onAction: () => navigate('autorises'),
    });
  }
  if (pending.length > 0) {
    alerts.push({
      id: 'pending',
      tone: 'warning',
      text: `${pending.length} appareil${pending.length > 1 ? 's' : ''} en attente d'autorisation.`,
      actionLabel: 'Ouvrir les appareils',
      onAction: () => navigate('appareils', 'connectes'),
    });
  }
  if (duplicateMacs > 0) {
    alerts.push({
      id: 'dup',
      tone: 'warning',
      text: `${duplicateMacs} adresse${duplicateMacs > 1 ? 's' : ''} MAC en double détectée${duplicateMacs > 1 ? 's' : ''}.`,
      actionLabel: 'Voir les appareils',
      onAction: () => navigate('appareils', 'autorises'),
    });
  }
  if (!data.router.filter.enabled) {
    alerts.push({
      id: 'filteroff',
      tone: 'warning',
      text: 'Le filtrage MAC est inactif sur la box.',
      actionLabel: 'Ouvrir le filtrage',
      onAction: () => navigate('filtrage'),
    });
  }

  const alertIconFor = (id: string) => {
    switch (id) {
      case 'offline': return WifiOff;
      case 'limit': return Users;
      case 'dup': return Copy;
      case 'filteroff': return ShieldOff;
      default: return Clock;
    }
  };

  return (
    <div className="space-y-4">
      {/* Hero réseau — panneau sombre type Fing */}
      <section className="relative overflow-hidden rounded-[24px] bg-[var(--mg-hero)] text-[var(--mg-hero-ink)] border border-[var(--mg-hero-border)] p-5 sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 w-72 h-72">
          <span className="absolute inset-0 rounded-full border border-white/10" />
          <span className="absolute inset-9 rounded-full border border-white/10" />
          <span className="absolute inset-[4.5rem] rounded-full border border-white/10" />
        </div>
        <div className="relative">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[12px] font-bold">
              <span className={`w-2 h-2 rounded-full shrink-0 ${data.router.connected ? 'bg-[var(--mg-hero-accent)]' : 'bg-[#F97066]'}`} aria-hidden="true" />
              Box Celtis · {data.router.connected ? 'Connectée' : 'Hors ligne'}
            </span>
            {over && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-extrabold text-[var(--mg-danger)]">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                Limite dépassée
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => navigate('autorises')}
            className="mt-5 w-full text-left cursor-pointer rounded-[16px] disabled:opacity-45 disabled:cursor-not-allowed"
            aria-label="Appareils autorisés. Ouvrir la liste des appareils autorisés"
          >
            <span className="flex items-center justify-between gap-3">
              <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--mg-hero-ink-secondary)]">Appareils autorisés</span>
              <span className="inline-flex items-center gap-1 text-[13px] font-bold text-[var(--mg-hero-ink)]">Gérer <ChevronRight className="w-4 h-4" aria-hidden="true" /></span>
            </span>
            <span className="mt-2 flex items-end gap-2">
              <span className="text-[52px] leading-none font-extrabold tracking-tight">{used}</span>
              <span className="text-[18px] leading-[1.4] font-bold text-[var(--mg-hero-ink-secondary)]">/ {maxLimit}</span>
            </span>
            <span className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-white/15" aria-hidden="true">
              <span className="h-full bg-[var(--mg-hero-accent)]" style={{ width: `${Math.min(100, applyPct)}%` }} />
              {over && <span className="h-full bg-[#F97066]" style={{ width: `${Math.min(100 - applyPct, redPct)}%` }} />}
            </span>
            <span className="sr-only" role="progressbar" aria-valuemin={0} aria-valuemax={maxLimit} aria-valuenow={used} aria-label="Appareils autorisés" />
            <span className="mt-2.5 block text-[13px] font-medium text-[var(--mg-hero-ink-secondary)]">
              {over ? `${overCount} appareil${overCount > 1 ? 's' : ''} en trop` : `${Math.max(0, maxLimit - used)} place${Math.max(0, maxLimit - used) > 1 ? 's' : ''} restante${Math.max(0, maxLimit - used) > 1 ? 's' : ''}`}
            </span>
          </button>

          {data.router.ssids.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {data.router.ssids.map((ssid) => (
                <span key={ssid.internal} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[12px] font-semibold">
                  <Wifi className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-[180px] truncate">{ssid.name || ssid.internal}</span>
                  {bandLabel(ssid.band) && <span className="text-[var(--mg-hero-ink-secondary)] font-medium">· {bandLabel(ssid.band)}</span>}
                </span>
              ))}
            </div>
          )}

          <div className="mt-5 h-px bg-white/15" aria-hidden="true" />

          <button
            type="button"
            onClick={() => navigate('connectes')}
            className="mt-4 flex w-full items-center justify-between gap-3 text-left cursor-pointer rounded-[14px] disabled:opacity-45 disabled:cursor-not-allowed"
            aria-label="Connectés maintenant. Ouvrir la liste des appareils connectés"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="inline-flex w-11 h-11 items-center justify-center rounded-full bg-white/10 shrink-0" aria-hidden="true">
                <Users className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-bold">Connectés maintenant</span>
                <span className="block truncate text-[12px] font-medium text-[var(--mg-hero-ink-secondary)]">Appareils autorisés sur le Wi-Fi</span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <span className="text-[26px] leading-none font-extrabold tabular-nums">{online.length}</span>
              <ChevronRight className="w-4 h-4 text-[var(--mg-hero-ink-secondary)]" aria-hidden="true" />
            </span>
          </button>
        </div>
      </section>

      {/* Tuiles d'état */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => navigate('filtrage')}
          className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-4 text-left cursor-pointer transition-colors hover:border-[var(--mg-border-strong)] disabled:opacity-45 disabled:cursor-not-allowed"
          aria-label={`Filtrage MAC ${data.router.filter.enabled ? 'actif' : 'inactif'}. Ouvrir le filtrage`}
        >
          <span className={`inline-flex w-11 h-11 items-center justify-center rounded-[13px] ${data.router.filter.enabled ? 'bg-[var(--mg-accent-soft)] text-[var(--mg-accent)]' : 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)]'}`} aria-hidden="true">
            {data.router.filter.enabled ? <ShieldCheck className="w-5 h-5" /> : <ShieldOff className="w-5 h-5" />}
          </span>
          <span className="mt-3 block text-[20px] leading-none font-extrabold tracking-tight">{data.router.filter.enabled ? 'Actif' : 'Inactif'}</span>
          <span className="mt-1.5 block text-[12px] font-semibold text-[var(--mg-ink-secondary)]">Filtrage MAC</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('appareils', 'autorises')}
          className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-4 text-left cursor-pointer transition-colors hover:border-[var(--mg-border-strong)] disabled:opacity-45 disabled:cursor-not-allowed"
          aria-label="Réseaux Wi-Fi de la box. Voir les appareils autorisés"
        >
          <span className="inline-flex w-11 h-11 items-center justify-center rounded-[13px] bg-[var(--mg-info-soft)] text-[var(--mg-info)]" aria-hidden="true">
            <Router className="w-5 h-5" />
          </span>
          <span className="mt-3 block text-[20px] leading-none font-extrabold tracking-tight tabular-nums">{data.router.ssids.length}</span>
          <span className="mt-1.5 block truncate text-[12px] font-semibold text-[var(--mg-ink-secondary)]">
            {data.router.ssids.length > 0 ? data.router.ssids.map((x) => x.name || x.internal).join(' · ') : 'Réseaux Wi-Fi'}
          </span>
        </button>
      </div>

      {/* À traiter */}
      <section className="space-y-3">
        <div className="flex items-center gap-2.5">
          <h3 className="text-[16px] font-extrabold tracking-tight text-[var(--mg-ink)] dark:text-[var(--mg-ink)]">À traiter</h3>
          {alerts.length > 0 && (
            <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[var(--mg-danger)] text-white text-[11px] font-extrabold tabular-nums">{alerts.length}</span>
          )}
        </div>
        {alerts.length === 0 ? (
          <div className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] px-5 py-7 text-center">
            <span className="mx-auto inline-flex w-14 h-14 items-center justify-center rounded-full bg-[var(--mg-success-soft)] text-[var(--mg-success)]" aria-hidden="true">
              <Check className="w-6 h-6" />
            </span>
            <p className="mt-3 text-[15px] font-extrabold text-[var(--mg-ink)] dark:text-[var(--mg-ink)]">Tout est en ordre</p>
            <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">Aucune alerte à traiter pour le moment.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {alerts.map((a) => {
              const AlertIcon = alertIconFor(a.id);
              const tileCls = a.tone === 'danger'
                ? 'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)]'
                : 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)]';
              const btnCls = a.tone === 'danger'
                ? 'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] border border-[var(--mg-danger-border)] hover:brightness-[0.97]'
                : 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] border border-[var(--mg-warning-border)] hover:brightness-[0.97]';
              return (
                <div key={a.id} className="flex items-start gap-3.5 rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-4">
                  <span className={`inline-flex w-11 h-11 items-center justify-center rounded-[13px] shrink-0 ${tileCls}`} aria-hidden="true">
                    <AlertIcon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] leading-snug font-semibold break-words">{a.text}</p>
                    <button
                      type="button"
                      onClick={a.onAction}
                      className={`mt-2.5 inline-flex min-h-[38px] items-center px-3.5 rounded-full text-[12.5px] font-bold cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed ${btnCls}`}
                    >
                      {a.actionLabel}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ 2. Appareils (fusion Connectés / Autorisés) */
export function DevicesView({
  data,
  navigate,
  onCopyMac,
  deviceHandlers,
  tab,
  onTabChange,
}: ViewProps & { tab: import('../types').DevicesTab; onTabChange: (t: import('../types').DevicesTab) => void }) {
  const [query, setQuery] = useState('');
  const all = buildDeviceItems(data);
  const online = all.filter((d) => d.status === 'allowed' && d.online);
  const allowedList = all.filter((d) => d.status === 'allowed');
  const expired = all.filter((d) => d.status === 'expired');
  const blocked = all.filter((d) => d.status === 'blocked' || d.status === 'denied');
  const removed = all.filter((d) => d.status === 'removed');

  const counts = {
    connectes: online.length,
    autorises: allowedList.length,
    expires: expired.length,
    bloques: blocked.length,
    retires: removed.length,
  } as const;

  const tabs: Array<{ id: import('../types').DevicesTab; label: string; count: number }> = [
    { id: 'connectes', label: 'Connectés', count: counts.connectes },
    { id: 'autorises', label: 'Autorisés', count: counts.autorises },
    { id: 'expires', label: 'Expirés', count: counts.expires },
    { id: 'bloques', label: 'Bloqués', count: counts.bloques },
    { id: 'retires', label: 'Retirés', count: counts.retires },
  ];

  const normalized = query.trim().toLowerCase();
  const match = (name?: string, mac?: string, ip?: string, extra?: string) => {
    if (!normalized) return true;
    return `${name || ''} ${mac || ''} ${ip || ''} ${extra || ''}`.toLowerCase().includes(normalized);
  };

  const suspicionMap = getSuspicionMap(data.tethering_suspicions);
  const macCounts = new Map<string, number>();
  for (const d of online) {
    const mac = (d.mac || '').toUpperCase();
    macCounts.set(mac, (macCounts.get(mac) || 0) + 1);
  }

  // Occupation réelle par SSID (entrées autorisées sur la box / liste blanche).
  // On préfère le comptage serveur (state.limit.entries_by_ssid) quand disponible,
  // car il reflète exactement ce que la box compte pour la limite des 8 par SSID.
  const maxPerSsid = Math.max(1, Number(data.limit.router_max_per_ssid) || 8);
  const ssidUsage: Array<{ ssid: string; name: string; band: string; used: number }> = [];
  const seenSsid = new Set<string>();
  const entriesBySsid = data.limit.entries_by_ssid || {};
  const allowedBySsid = new Map<string, number>();
  for (const d of allowedList) {
    allowedBySsid.set(d.ssid, (allowedBySsid.get(d.ssid) || 0) + 1);
  }
  for (const s of data.router.ssids) {
    seenSsid.add(s.internal);
    const used = entriesBySsid[s.internal] ?? allowedBySsid.get(s.internal) ?? 0;
    ssidUsage.push({ ssid: s.internal, name: s.name || s.internal, band: bandLabel(s.band), used });
  }
  for (const [ssid, used] of Object.entries(entriesBySsid)) {
    if (seenSsid.has(ssid)) continue;
    ssidUsage.push({ ssid, name: ssid, band: '', used: Number(used) || 0 });
  }
  for (const [ssid, used] of allowedBySsid.entries()) {
    if (seenSsid.has(ssid)) continue;
    if (ssidUsage.some((x) => x.ssid === ssid)) continue;
    ssidUsage.push({ ssid, name: ssidName(data.router.ssids, ssid), band: '', used });
  }

  const statusLabel = (status: string) => {
    switch (status) {
      case 'allowed': return { text: 'Autorisé', cls: 'bg-[var(--mg-success-soft)] text-[var(--mg-success)]' };
      case 'pending': return { text: 'En attente', cls: 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)]' };
      case 'expired': return { text: 'Expiré', cls: 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)]' };
      case 'blocked':
      case 'denied': return { text: 'Bloqué', cls: 'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)]' };
      case 'removed': return { text: 'Retiré', cls: 'bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)]' };
      default: return { text: status, cls: 'bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)]' };
    }
  };

  const renderCard = (item: DeviceItem, keyPrefix: string) => {
    const mac = (item.mac || '').toUpperCase();
    const isDuplicate = (macCounts.get(mac) || 0) > 1;
    const isPhone = /phone|android|iphone|samsung|huawei|xiaomi|oppo|redmi|pixel|mobile/i.test(`${item.name || ''} ${item.vendor || ''}`);
    const DeviceIcon = isPhone ? Smartphone : Laptop;
    const ip = item.ip || '—';
    const network = (item as any).ssidText || item.ssid || '—';
    const last = item.lastSeen || null;
    const susp = suspicionMap.get(mac.toLowerCase());
    const st = statusLabel(item.status);
    const showOnline = item.status === 'allowed';
    const avatarTint = isPhone
      ? 'bg-[var(--mg-info-soft)] text-[var(--mg-info)] border-[var(--mg-info-border)]'
      : 'bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] border-[var(--mg-accent-border)]';
    const metaCell = (label: string, value: React.ReactNode, mono = false) => (
      <div className="min-w-0">
        <p className="text-[10.5px] font-bold uppercase tracking-[0.07em] text-[var(--mg-ink-muted)]">{label}</p>
        <p className={`mt-1 break-words text-[13px] font-semibold text-[var(--mg-ink)] ${mono ? 'font-mono text-[12.5px]' : ''}`}>{value}</p>
      </div>
    );
    return (
      <article key={`${keyPrefix}-${mac}-${item.ssid || ''}-${item.status}`} className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-4 sm:p-5 transition-colors hover:border-[var(--mg-border-strong)]">
        <div className="flex items-start gap-3.5">
          <span className="relative shrink-0">
            <span className={`inline-flex w-[54px] h-[54px] items-center justify-center rounded-full border ${avatarTint}`}>
              <DeviceIcon className="w-6 h-6" aria-hidden="true" />
            </span>
            {showOnline && (
              <span className={`absolute bottom-0 right-0 w-4 h-4 rounded-full border-2 border-[var(--mg-surface)] ${item.online ? 'bg-[var(--mg-success)]' : 'bg-[var(--mg-ink-muted)]'}`} aria-label={item.online ? 'En ligne' : 'Hors ligne'} role="img" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-extrabold tracking-tight text-[var(--mg-ink)] break-words">{item.name || 'Appareil'}</p>
            <p className="mt-0.5 font-mono text-[12px] text-[var(--mg-ink-secondary)] break-all">{mac}</p>
            {item.vendor && <p className="mt-0.5 truncate text-[12px] text-[var(--mg-ink-muted)]">{item.vendor}</p>}
          </div>
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold ${st.cls}`}>{st.text}</span>
            {showOnline && (
              <span className={`text-[11px] font-bold ${item.online ? 'text-[var(--mg-success)]' : 'text-[var(--mg-ink-muted)]'}`}>{item.online ? 'En ligne' : 'Hors ligne'}</span>
            )}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-[14px] bg-[var(--mg-surface-subtle)] p-3.5">
          {metaCell('Réseau', network)}
          {metaCell('Adresse IP', ip, true)}
          {metaCell("Date d'ajout", item.firstSeen ? ago(String(item.firstSeen)) : '—')}
          {item.status === 'expired'
            ? metaCell("Fin d'accès", (item as any).expiration?.expires_at ? String((item as any).expiration.expires_at) : '—')
            : metaCell('Dernière activité', last ? ago(String(last)) : '—')}
        </div>
        {isDuplicate && <p className="mt-2.5 text-[12px] font-semibold text-[var(--mg-warning)]">Adresse MAC en double détectée.</p>}
        {susp && <p className="mt-1 text-[12px] font-semibold text-[var(--mg-warning)]">Partage de connexion suspect ({susp.level === 'high' ? 'élevé' : susp.level === 'medium' ? 'moyen' : 'faible'}).</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onCopyMac(mac)} className="inline-flex min-h-[40px] items-center px-4 rounded-full border border-[var(--mg-border)] bg-[var(--mg-surface)] text-[13px] font-bold text-[var(--mg-ink)] hover:bg-[var(--mg-surface-hover)] hover:border-[var(--mg-border-strong)] transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer">Copier MAC</button>
          <DeviceActionControls item={item} handlers={deviceHandlers} />
        </div>
      </article>
    );
  };

  const listForTab = (t: typeof tab): DeviceItem[] => {
    switch (t) {
      case 'connectes': return online;
      case 'autorises': return allowedList;
      case 'expires': return expired;
      case 'bloques': return blocked;
      case 'retires': return removed;
      default: return online;
    }
  };

  const emptyText = (t: typeof tab): string => {
    const base: Record<string, string> = {
      connectes: "Aucun appareil n'est connecté pour le moment.",
      autorises: 'Aucun appareil autorisé.',
      expires: 'Aucun appareil expiré.',
      bloques: 'Aucun appareil bloqué.',
      retires: 'Aucun appareil retiré.',
    };
    return base[t] || 'Aucun appareil.';
  };

  const current = listForTab(tab).filter((d) => match(d.name, d.mac, d.ip, (d as any).ssidText || d.ssid));

  return (
    <div className="space-y-4">

      {ssidUsage.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-extrabold tracking-tight text-[var(--mg-ink)]">Occupation par réseau Wi-Fi</h3>
              <p className="mt-0.5 text-[12.5px] text-[var(--mg-ink-secondary)]">Maximum {maxPerSsid} appareils autorisés par réseau sur la box. Retirez une entrée pour libérer une place.</p>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-[var(--mg-accent-soft)] border border-[var(--mg-accent-border)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--mg-accent)]">
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              {getDeviceStats(data).used}/{Math.max(1, data.limit.value)} global
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {ssidUsage.map((x) => {
              const full = x.used >= maxPerSsid;
              const pct = Math.max(0, Math.min(100, (x.used / maxPerSsid) * 100));
              const ssidDevices = allowedList.filter((d) => d.ssid === x.ssid);
              return (
                <article key={x.ssid} className="min-w-0 rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-extrabold tracking-tight">{x.name}</p>
                      {x.band && (
                        <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--mg-surface-subtle)] px-2 py-0.5 text-[11px] font-bold text-[var(--mg-ink-secondary)]">
                          <Wifi className="w-3 h-3" aria-hidden="true" /> {x.band}
                        </span>
                      )}
                    </div>
                    <span className={`shrink-0 text-[24px] leading-none font-extrabold tracking-tight tabular-nums ${full ? 'text-[var(--mg-danger)]' : ''}`}>{x.used}<span className="text-[14px] font-bold text-[var(--mg-ink-muted)]">/{maxPerSsid}</span></span>
                  </div>
                  <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--mg-surface-subtle)]" aria-hidden="true">
                    <div className={`h-full rounded-full ${full ? 'bg-[var(--mg-danger)]' : 'bg-[var(--mg-accent)]'}`} style={{ width: `${pct}%` }} />
                  </div>
                  {full && (
                    <p className="mt-2 text-[11.5px] font-bold text-[var(--mg-danger)]">Limite atteinte : retirez une entrée pour libérer une place.</p>
                  )}
                  {(ssidDevices.length > 0 || x.used > ssidDevices.length) && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {ssidDevices.map((d) => (
                        <span key={`${x.ssid}-${d.mac}`} className="inline-flex items-center max-w-full min-h-[26px] px-2.5 rounded-full bg-[var(--mg-surface-subtle)] border border-[var(--mg-border)] text-[11.5px] font-semibold text-[var(--mg-ink-secondary)]">
                          <span className="truncate">{d.name || d.mac}</span>
                        </span>
                      ))}
                      {x.used > ssidDevices.length && (
                        <span className="inline-flex items-center min-h-[26px] px-2.5 rounded-full bg-[var(--mg-warning-soft)] border border-[var(--mg-warning-border)] text-[11.5px] font-bold text-[var(--mg-warning)]">
                          +{x.used - ssidDevices.length} autre{x.used - ssidDevices.length > 1 ? 's' : ''} entrée{x.used - ssidDevices.length > 1 ? 's' : ''} sur la box
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 mg-scroll" role="tablist" aria-label="Filtrer les appareils">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              role="tab"
              aria-selected={active}
              className={`shrink-0 min-h-[42px] px-4 rounded-full border text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                active
                  ? 'bg-[var(--mg-primary)] text-white border-[var(--mg-primary)]'
                  : 'bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] text-[var(--mg-ink-secondary)] border-[var(--mg-border)] hover:text-[var(--mg-ink)] hover:border-[var(--mg-border-strong)]'
              }`}
              aria-pressed={active}
            >
              <span>{t.label}</span>
              <span className={`inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full text-[11px] font-extrabold tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)]'}`}>
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--mg-ink-muted)] pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher par nom, MAC ou IP"
          aria-label="Rechercher un appareil"
          className="w-full h-[52px] pl-12 pr-4 rounded-full bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[14px] text-[var(--mg-ink)] dark:text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)] outline-none focus:border-[var(--mg-accent)] focus:ring-2 focus:ring-[var(--mg-focus-ring)]"
        />
      </div>

      {current.length === 0 ? (
        <EmptyCard text={query ? 'Aucun appareil ne correspond à cette recherche.' : emptyText(tab)} onClear={query ? () => setQuery('') : undefined} />
      ) : (
        <div className="space-y-3">
          {current.map((item) => renderCard(item, tab))}
        </div>
      )}
    </div>
  );
}

function EmptyCard({ text, onClear }: { text: string; onClear?: () => void }) {
  return (
    <div className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] px-5 py-9 text-center">
      <span className="mx-auto mb-3 inline-flex w-14 h-14 items-center justify-center rounded-full bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-muted)]" aria-hidden="true">
        <Search className="w-6 h-6" />
      </span>
      <p className="text-[15px] font-extrabold tracking-tight text-[var(--mg-ink)] dark:text-[var(--mg-ink)]">Aucun appareil trouvé</p>
      <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">{text}</p>
      {onClear && (
        <button type="button" onClick={onClear} className="mt-4 min-h-[44px] px-4 rounded-[12px] border border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[13px] font-bold text-[var(--mg-accent)]">
          Effacer la recherche
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 4. Filtrage MAC */
export function FilteringView({
  data,
  onRefresh,
  onSetFilterEnabled,
  onSetPolicy,
}: ViewProps & {
  onRefresh: () => void;
  onSetFilterEnabled: (enabled: boolean) => Promise<{ ok: boolean; error?: string }>;
  onSetPolicy: (policy: 'whitelist' | 'blacklist') => Promise<{ ok: boolean; error?: string }>;
}) {
  const { router, limit } = data;
  const enabled = router.filter.enabled;
  const policy = router.filter.policy;
  const stats = getDeviceStats(data);
  const maxPerSsid = Math.max(1, Number(limit.router_max_per_ssid) || 8);

  const [pendingFilter, setPendingFilter] = useState(false);
  const [pendingPolicy, setPendingPolicy] = useState(false);
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);
  const [optimisticPolicy, setOptimisticPolicy] = useState<'whitelist' | 'blacklist' | null>(null);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [confirmBlacklist, setConfirmBlacklist] = useState(false);
  const [showBoxInfo, setShowBoxInfo] = useState(false);

  const shownEnabled = optimisticEnabled ?? enabled;
  const shownPolicy = optimisticPolicy ?? policy;

  const requestToggleFilter = () => {
    if (!router.connected || pendingFilter) return;
    if (shownEnabled) {
      setConfirmDisable(true);
      return;
    }
    void applyFilter(true);
  };

  const applyFilter = async (next: boolean) => {
    if (!router.connected || pendingFilter) return;
    setPendingFilter(true);
    setOptimisticEnabled(next);
    try {
      const res = await onSetFilterEnabled(next);
      if (!res.ok) setOptimisticEnabled(null);
    } catch {
      setOptimisticEnabled(null);
    } finally {
      setPendingFilter(false);
      setOptimisticEnabled(null);
    }
  };

  const requestPolicy = (next: 'whitelist' | 'blacklist') => {
    if (!router.connected || pendingPolicy || next === shownPolicy) return;
    if (next === 'blacklist') {
      setConfirmBlacklist(true);
      return;
    }
    void applyPolicy('whitelist');
  };

  const applyPolicy = async (next: 'whitelist' | 'blacklist') => {
    if (!router.connected || pendingPolicy) return;
    setPendingPolicy(true);
    setOptimisticPolicy(next);
    try {
      const res = await onSetPolicy(next);
      if (!res.ok) setOptimisticPolicy(null);
    } catch {
      setOptimisticPolicy(null);
    } finally {
      setPendingPolicy(false);
      setOptimisticPolicy(null);
    }
  };

  return (
    <div className="space-y-4 pb-4 max-w-[760px] mx-auto">
      {!router.connected && (
        <div
          className="flex flex-col sm:flex-row sm:items-start gap-3 rounded-[12px] border border-[var(--mg-danger-border)] bg-[var(--mg-danger-soft)] p-4 text-[var(--mg-danger)]"
          role="alert"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-extrabold text-[var(--mg-danger)]">Connexion à la box indisponible</p>
            <p className="mt-1 text-[13px] leading-snug break-words">
              {router.error
                ? `Impossible de joindre la box : ${router.error}`
                : "MacGuard n'arrive pas à joindre la box pour le moment. Vérifiez la connexion, puis réessayez."}
            </p>
            <p className="mt-2 text-[12px] text-[var(--mg-danger)]/90">Utilisez l’icône Actualiser en haut de l’écran pour réessayer.</p>
          </div>
        </div>
      )}

      {/* 1. Carte d'état */}
      <section className="rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] shadow-[0_1px_3px_rgba(17,24,39,0.05)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2.5">
          {shownEnabled ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--mg-success-soft)] text-[var(--mg-success)] border border-[var(--mg-success-border)] text-[12.5px] font-extrabold">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Filtrage actif
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] border border-[var(--mg-danger-border)] text-[12.5px] font-extrabold">
              <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
              Filtrage désactivé
            </span>
          )}
          {shownPolicy === 'whitelist' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] border border-[var(--mg-accent-border)] text-[12.5px] font-extrabold">
              Liste blanche
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] border border-[var(--mg-warning-border)] text-[12.5px] font-extrabold">
              Liste noire
            </span>
          )}
        </div>
        <p className="mt-3 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
          {shownPolicy === 'blacklist'
            ? (shownEnabled
                ? 'Les appareils de la liste noire sont bloqués ; les autres peuvent se connecter.'
                : 'Le filtrage est désactivé : tous les appareils qui ont la clé Wi-Fi peuvent se connecter.')
            : (shownEnabled
                ? 'Seuls les appareils autorisés peuvent rejoindre votre réseau Wi-Fi.'
                : 'Le filtrage est désactivé : tous les appareils qui ont la clé Wi-Fi peuvent se connecter.')}
        </p>
      </section>

      {/* 2. Contrôles de filtrage */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Contrôles de filtrage</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
            Activez la protection et choisissez le mode de gestion au même endroit.
          </p>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Filtrage MAC */}
          <div>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Filtrage MAC</h3>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className={`text-[13px] font-bold ${shownEnabled ? 'text-[var(--mg-success)]' : 'text-[var(--mg-ink-secondary)]'}`}>
                  {pendingFilter ? '…' : (shownEnabled ? 'Activé' : 'Désactivé')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={shownEnabled}
                  aria-label="Activer le filtrage MAC"
                  disabled={!router.connected || pendingFilter}
                  onClick={requestToggleFilter}
                  className={`relative inline-flex h-11 w-[68px] shrink-0 items-center rounded-full border px-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                    shownEnabled ? 'bg-[var(--mg-primary)] border-[var(--mg-accent)]' : 'bg-[var(--mg-border-strong)] border-[var(--mg-ink-muted)]'
                  }`}
                >
                  <span
                    className={`block h-8 w-8 rounded-full bg-[var(--mg-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-200 ${shownEnabled ? 'translate-x-[26px]' : 'translate-x-0'}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
            <p className="mt-2 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
              {shownEnabled
                ? 'Seuls les appareils autorisés peuvent rejoindre votre réseau Wi-Fi.'
                : 'Tout appareil disposant du mot de passe Wi-Fi peut se connecter.'}
            </p>
          </div>

          <div className="h-px bg-[var(--mg-border)]" aria-hidden="true" />

          {/* Mode de gestion */}
          <div>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Mode de gestion</h3>
              {pendingPolicy ? <span className="text-[12px] font-semibold text-[var(--mg-ink-secondary)]">Application…</span> : null}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1 rounded-[12px] bg-[var(--mg-surface-subtle)] p-1" role="group" aria-label="Mode de gestion du filtrage">
              <button
                type="button"
                aria-pressed={shownPolicy === 'whitelist'}
                disabled={!router.connected || pendingPolicy}
                onClick={() => requestPolicy('whitelist')}
                className={`min-h-[44px] rounded-[9px] px-2 py-2 text-[13px] font-extrabold transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                  shownPolicy === 'whitelist'
                    ? 'bg-[var(--mg-primary)] text-white '
                    : 'bg-transparent text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-hover)]'
                }`}
              >
                <span className="flex flex-col items-center justify-center leading-tight">
                  <span>Liste blanche</span>
                  <span className={`text-[10px] font-bold ${shownPolicy === 'whitelist' ? 'text-[var(--mg-accent-on-solid)]' : 'text-[var(--mg-ink-muted)]'}`}>Recommandé</span>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={shownPolicy === 'blacklist'}
                disabled={!router.connected || pendingPolicy}
                onClick={() => requestPolicy('blacklist')}
                className={`min-h-[44px] rounded-[9px] px-2 py-2 text-[13px] font-extrabold transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                  shownPolicy === 'blacklist'
                    ? 'bg-[var(--mg-primary)] text-white '
                    : 'bg-transparent text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-hover)]'
                }`}
              >
                Liste noire
              </button>
            </div>

            <p className="mt-3 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
              {shownPolicy === 'whitelist'
                ? 'Seuls vos appareils enregistrés sont autorisés à se connecter.'
                : 'Tous les appareils peuvent se connecter, sauf ceux que vous bloquez.'}
            </p>
          </div>
        </div>
      </section>

      {/* 3. Places utilisées par réseau Wi-Fi */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Places utilisées par réseau Wi-Fi</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
            Capacité maximale imposée par la box sur chaque bande
          </p>
        </div>
        <div className="p-4 sm:p-5 space-y-3">
          {router.ssids.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[var(--mg-border-strong)] bg-[var(--mg-surface-subtle)] p-5 text-center">
              <p className="text-[14px] font-bold text-[var(--mg-ink)]">Aucun réseau Wi-Fi disponible</p>
              <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)]">Les informations réseau apparaîtront quand la box sera connectée.</p>
            </div>
          ) : (
            router.ssids.map((ssid) => {
              const used = stats.entriesBySsid[ssid.internal] || 0;
              const pct = maxPerSsid ? Math.min(100, Math.round((used / maxPerSsid) * 100)) : 0;
              const free = Math.max(0, maxPerSsid - used);
              const isFull = used >= maxPerSsid;
              const isWarn = !isFull && maxPerSsid > 0 && used / maxPerSsid >= 0.75;
              const barColor = isFull ? 'bg-[var(--mg-danger-solid)]' : isWarn ? 'bg-[var(--mg-warning)]' : 'bg-[var(--mg-primary)]';
              const countColor = isFull ? 'text-[var(--mg-danger)]' : isWarn ? 'text-[var(--mg-warning)]' : 'text-[var(--mg-ink)]';
              return (
                <article
                  key={ssid.internal}
                  className="rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] p-[14px] flex flex-col gap-2 min-w-0"
                >
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <h3 className="text-[15px] leading-snug font-extrabold text-[var(--mg-ink)] break-words min-w-0">
                      {ssid.name || ssid.internal || 'Réseau Wi-Fi'}
                    </h3>
                    {ssid.enabled ? (
                      <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--mg-success-soft)] text-[var(--mg-success)] border border-[var(--mg-success-border)] text-[11px] font-extrabold">
                        Actif
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)] border border-[var(--mg-border)] text-[11px] font-extrabold">
                        Inactif
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-[8px] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)] text-[12px] font-semibold font-mono">
                      {ssid.internal}
                    </span>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-[8px] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)] text-[12px] font-semibold">
                      {bandLabel(ssid.band) || 'Bande inconnue'}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-3 text-[14px] mb-1.5">
                      <span className="font-medium text-[var(--mg-ink-secondary)]">Occupation</span>
                      <span className={`font-extrabold mg-tabular ${countColor}`}>{used} / {maxPerSsid}</span>
                    </div>
                    <div
                      className="h-2.5 w-full rounded-full bg-[var(--mg-border)] overflow-hidden"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={maxPerSsid}
                      aria-valuenow={used}
                      aria-label={`Occupation ${ssid.name || ssid.internal}`}
                    >
                      <div className={`h-full rounded-full transition-all duration-300 ${barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  {isFull ? (
                    <p className="text-[13px] leading-snug font-semibold text-[var(--mg-danger)] break-words">
                      Complet : aucun nouvel appareil ne pourra se connecter sur cette bande
                    </p>
                  ) : (
                    <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)]">
                      {free} place{free > 1 ? 's' : ''} libre{free > 1 ? 's' : ''}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* Infos de la box (absorbées depuis Infos routeur) */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <button
          type="button"
          aria-expanded={showBoxInfo}
          onClick={() => setShowBoxInfo((v) => !v)}
          className="w-full min-h-[56px] flex items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left cursor-pointer hover:bg-[var(--mg-surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mg-accent)]"
        >
          <div>
            <h2 className="text-[16px] font-extrabold text-[var(--mg-ink)]">Infos de la box</h2>
            <p className="mt-0.5 text-[13px] text-[var(--mg-ink-secondary)]">Identifiants SSID, capacité et informations box.</p>
          </div>
          <span className="text-[13px] font-bold text-[var(--mg-accent)] shrink-0">{showBoxInfo ? 'Masquer' : 'Afficher'}</span>
        </button>
        {showBoxInfo && (
          <div className="px-4 sm:px-5 pb-4 sm:pb-5 border-t border-[var(--mg-surface-subtle)] space-y-4">
            <div className="pt-4 space-y-0">
              <div className="flex items-center justify-between gap-4 min-h-[44px] py-2 border-b border-[var(--mg-surface-subtle)]">
                <span className="text-[14px] text-[var(--mg-ink-secondary)]">Entrées max par SSID</span>
                <span className="text-[14px] font-extrabold text-[var(--mg-ink)]">{maxPerSsid}</span>
              </div>
              <div className="flex items-center justify-between gap-4 min-h-[44px] py-2">
                <span className="text-[14px] text-[var(--mg-ink-secondary)]">Modèle / firmware</span>
                <span className="text-[13px] font-medium text-[var(--mg-ink-secondary)] text-right">Information non fournie par la box (modèle géré : Celtis / Huawei)</span>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-[13px] font-bold text-[var(--mg-ink)]">Identifiants SSID</p>
              {data.router.ssids.length === 0 ? (
                <p className="text-[13px] text-[var(--mg-ink-secondary)]">Aucun réseau lu depuis la box.</p>
              ) : (
                <div className="space-y-2">
                  {data.router.ssids.map((s) => (
                    <div key={s.internal} className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[var(--mg-ink)] break-words">{s.name || s.internal}</p>
                        <p className="text-[12px] font-mono text-[var(--mg-ink-secondary)] break-all">{s.internal}</p>
                      </div>
                      <span className="text-[12px] font-bold text-[var(--mg-ink-secondary)] shrink-0">{s.enabled ? 'Activé' : 'Désactivé'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Confirmation désactivation (bas d'écran) */}
      {confirmDisable && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0B1120]/55 px-0 sm:px-4" onClick={() => setConfirmDisable(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mg-filter-disable-title"
            aria-describedby="mg-filter-disable-desc"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-5 shadow-2xl"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--mg-border-strong)]" aria-hidden="true" />
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-[12px] bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 id="mg-filter-disable-title" className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">
                  Désactiver le filtrage ?
                </h3>
                <p id="mg-filter-disable-desc" className="mt-2 text-[13.5px] leading-relaxed text-[var(--mg-ink-secondary)] break-words">
                  Désactiver le filtrage ouvre le Wi-Fi à tous les appareils qui ont la clé. Continuer ?
                </p>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" onClick={() => setConfirmDisable(false)} className="w-full" style={{ height: 48, borderRadius: 14 }}>
                Annuler
              </Button>
              <button
                type="button"
                onClick={() => { setConfirmDisable(false); void applyFilter(false); }}
                className="inline-flex items-center justify-center w-full h-12 rounded-[10px] bg-[var(--mg-danger-solid)] text-white text-[14px] font-bold cursor-pointer hover:bg-[var(--mg-danger-solid-hover)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-danger)] focus-visible:ring-offset-2"
              >
                Désactiver
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation passage en liste noire (bas d'écran) */}
      {confirmBlacklist && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0B1120]/55 px-0 sm:px-4" onClick={() => setConfirmBlacklist(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mg-filter-blacklist-title"
            aria-describedby="mg-filter-blacklist-desc"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-5 shadow-2xl"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--mg-border-strong)]" aria-hidden="true" />
            <h3 id="mg-filter-blacklist-title" className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">
              Passer en liste noire ?
            </h3>
            <div className="mt-3 flex items-start gap-2.5 rounded-[10px] border border-[var(--mg-warning-border)] bg-[var(--mg-warning-soft)] p-3.5 text-[var(--mg-warning)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p id="mg-filter-blacklist-desc" className="text-[13px] leading-snug break-words">
                En liste noire, tout appareil inconnu pourra se connecter. Ce mode est déconseillé.
              </p>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" onClick={() => setConfirmBlacklist(false)} className="w-full" style={{ height: 48, borderRadius: 14 }}>
                Annuler
              </Button>
              <button
                type="button"
                onClick={() => { setConfirmBlacklist(false); void applyPolicy('blacklist'); }}
                className="inline-flex items-center justify-center w-full h-12 rounded-[10px] bg-[var(--mg-warning-strong)] text-white text-[14px] font-bold cursor-pointer hover:bg-[var(--mg-warning-strong-hover)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-warning)] focus-visible:ring-offset-2"
              >
                Passer en liste noire
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
