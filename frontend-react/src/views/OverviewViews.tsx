import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Copy,
  Laptop,
  Plus,
  RotateCcw,
  Router,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Wifi,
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
  openAdd: () => void;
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
  const violetPct = over ? (maxLimit / Math.max(used, 1)) * 100 : (used / maxLimit) * 100;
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

  return (
    <div className="space-y-4" style={{ fontFamily: 'Manrope, sans-serif' }}>
      {/* Carte principale */}
      <button
        type="button"
        onClick={() => navigate('autorises')}
        className={`w-full text-left rounded-[20px] p-4 border ${over ? 'border-[#fecaca] dark:border-[var(--mg-danger-border)] bg-white dark:bg-[var(--mg-surface)]' : 'border-[#e5e7eb] dark:border-[var(--mg-border)] bg-white dark:bg-[var(--mg-surface)]'} cursor-pointer`}
        style={{ boxShadow: over ? '0 1px 4px rgba(185,28,28,0.08)' : '0 1px 4px rgba(17,24,39,0.05)' }}
        aria-label="Appareils autorisés. Ouvrir la liste des appareils autorisés"
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-[14px] font-bold text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">Appareils autorisés</p>
          {over && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#fef2f2] text-[#b91c1c] text-[12px] font-extrabold shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              Limite dépassée
            </span>
          )}
        </div>

        <div className="mt-2.5 flex items-end gap-2">
          <span className={`text-[44px] leading-none font-extrabold ${over ? 'text-[#b91c1c]' : 'text-[#111827] dark:text-[var(--mg-ink)]'}`}>
            {used}
          </span>
          <span className="text-[18px] leading-[1.2] font-bold text-[#4b5563] pb-1">/ {maxLimit} maximum</span>
        </div>

        <div className="mt-3 h-[10px] w-full rounded-full bg-[#e5e7eb] dark:bg-[var(--mg-border-strong)] overflow-hidden flex" aria-hidden="true">
          <div className="h-full bg-[#4338ca]" style={{ width: `${Math.min(100, violetPct)}%` }} />
          {over && <div className="h-full bg-[#b91c1c]" style={{ width: `${Math.min(100 - violetPct, redPct)}%` }} />}
        </div>
        <div className="sr-only" role="progressbar" aria-valuemin={0} aria-valuemax={maxLimit} aria-valuenow={used} aria-label="Appareils autorisés" />

        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">
            {over ? `${overCount} appareil${overCount > 1 ? 's' : ''} en trop` : `${Math.max(0, maxLimit - used)} place${Math.max(0, maxLimit - used) > 1 ? 's' : ''} restante${Math.max(0, maxLimit - used) > 1 ? 's' : ''}`}
          </span>
          <span className="text-[14px] font-extrabold text-[#4338ca] inline-flex items-center gap-1">
            Gérer <span aria-hidden="true">→</span>
          </span>
        </div>
      </button>

      {/* Connectés maintenant */}
      <button
        type="button"
        onClick={() => navigate('connectes')}
        className="w-full text-left bg-white dark:bg-[var(--mg-surface)] rounded-[20px] p-4 border border-[#e5e7eb] dark:border-[var(--mg-border)] cursor-pointer"
        style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}
        aria-label="Connectés maintenant. Ouvrir la liste des appareils connectés"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#047857] shrink-0" aria-hidden="true" />
            <span className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)]">Connectés maintenant</span>
          </div>
          <span className="text-[30px] leading-none font-extrabold text-[#111827] dark:text-[var(--mg-ink)]">{online.length}</span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">Appareils autorisés actuellement sur le Wi-Fi</span>
          <span className="text-[14px] font-extrabold text-[#4338ca] shrink-0">Voir <span aria-hidden="true">→</span></span>
        </div>
      </button>

      {/* À traiter */}
      <section className="space-y-3">
        <h3 className="text-[16px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)]">À traiter</h3>
        {alerts.length === 0 ? (
          <div className="bg-white dark:bg-[var(--mg-surface)] rounded-[16px] p-4 border border-[#e5e7eb] dark:border-[var(--mg-border)] flex items-center gap-3" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
            <span className="w-9 h-9 rounded-full bg-[#ecfdf5] text-[#047857] flex items-center justify-center shrink-0" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
            </span>
            <div>
              <p className="text-[14px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)]">Tout est en ordre</p>
              <p className="text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">Aucune alerte à traiter pour le moment.</p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {alerts.map((a) => {
              const toneCls = a.tone === 'danger'
                ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                : a.tone === 'warning'
                  ? 'border-[#fde68a] bg-[#fffbeb] text-[#92400e]'
                  : 'border-[#e5e7eb] bg-white text-[#374151]';
              const btnCls = a.tone === 'danger'
                ? 'text-[#991b1b] border-[#fecaca] bg-white'
                : 'text-[#92400e] border-[#fde68a] bg-white';
              return (
                <div key={a.id} className={`rounded-[16px] border p-3.5 flex items-start justify-between gap-3 ${toneCls}`}>
                  <p className="text-[13px] leading-snug font-medium break-words pt-1 min-w-0">{a.text}</p>
                  <button
                    type="button"
                    onClick={a.onAction}
                    className={`shrink-0 min-h-[36px] px-3 rounded-[10px] border text-[12px] font-extrabold cursor-pointer ${btnCls}`}
                  >
                    {a.actionLabel}
                  </button>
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
  const blocked = data.devices.filter((d) => d.status === 'blocked' || d.status === 'denied');

  const counts = {
    connectes: online.length,
    autorises: allowedList.length,
    expires: expired.length,
    bloques: blocked.length,
  } as const;

  const tabs: Array<{ id: import('../types').DevicesTab; label: string; count: number }> = [
    { id: 'connectes', label: 'Connectés', count: counts.connectes },
    { id: 'autorises', label: 'Autorisés', count: counts.autorises },
    { id: 'expires', label: 'Expirés', count: counts.expires },
    { id: 'bloques', label: 'Bloqués', count: counts.bloques },
  ];

  const normalized = query.trim().toLowerCase();
  const match = (name?: string, mac?: string, ip?: string) => {
    if (!normalized) return true;
    return `${name || ''} ${mac || ''} ${ip || ''}`.toLowerCase().includes(normalized);
  };

  const suspicionMap = getSuspicionMap(data.tethering_suspicions);
  const macCounts = new Map<string, number>();
  for (const d of online) {
    const mac = (d.mac || '').toUpperCase();
    macCounts.set(mac, (macCounts.get(mac) || 0) + 1);
  }

  return (
    <div className="space-y-4" style={{ fontFamily: 'Manrope, sans-serif' }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[20px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)]">Appareils</p>
          <p className="text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">Gérez les appareils connectés et autorisés.</p>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`shrink-0 min-h-[40px] px-3 rounded-full border text-[13px] font-extrabold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#4338ca] text-white border-[#4338ca]'
                  : 'bg-white dark:bg-[var(--mg-surface)] text-[#374151] dark:text-[var(--mg-ink)] border-[#e5e7eb] dark:border-[var(--mg-border)]'
              }`}
              aria-pressed={active}
            >
              <span>{t.label}</span>
              <span className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold ${active ? 'bg-white/20 text-white' : 'bg-[#f3f4f6] text-[#4b5563]'}`}>
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[#6b7280]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher par nom, MAC ou IP"
          aria-label="Rechercher un appareil"
          className="w-full h-12 pl-11 pr-4 rounded-[14px] bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[14px] text-[#111827] dark:text-[var(--mg-ink)] placeholder:text-[#6b7280] outline-none focus:border-[#4338ca] focus:ring-2 focus:ring-[#4338ca]/15"
        />
      </div>

      {tab === 'connectes' && (() => {
        const filtered = online.filter((d) => match(d.name, d.mac, d.ip));
        if (filtered.length === 0) {
          return <EmptyCard text={query ? 'Aucun appareil connecté ne correspond.' : 'Aucun appareil n’est connecté pour le moment.'} onClear={query ? () => setQuery('') : undefined} />;
        }
        return (
          <div className="space-y-3">
            {filtered.map((item) => {
              const mac = (item.mac || '').toUpperCase();
              const isDuplicate = (macCounts.get(mac) || 0) > 1;
              const isPhone = /phone|android|iphone|samsung|huawei|xiaomi|oppo|redmi|pixel|mobile/i.test(`${item.name || ''} ${item.vendor || ''}`);
              const DeviceIcon = isPhone ? Smartphone : Laptop;
              const ip = item.ip || '—';
              const network = (item as any).ssidText || item.ssid || '—';
              const last = item.lastSeen || null;
              const susp = suspicionMap.get(mac.toLowerCase());
              return (
                <article key={`c-${mac}-${item.ip || ''}`} className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-4" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="w-11 h-11 rounded-full bg-[#eef2ff] text-[#4338ca] flex items-center justify-center shrink-0">
                        <DeviceIcon className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] break-words">{item.name || 'Appareil'}</p>
                        <p className="mt-0.5 text-[12px] font-mono text-[#4b5563] break-all">{mac}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 pt-1">
                      <span className="w-2 h-2 rounded-full bg-[#047857]" aria-hidden="true" />
                      <span className="text-[12px] font-extrabold text-[#047857]">En ligne</span>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">IP :</span> <span className="font-mono">{ip}</span></p>
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Réseau :</span> {network}</p>
                    <p className="text-[#4b5563] col-span-2"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Dernière activité :</span> {last ? ago(String(last)) : '—'}</p>
                  </div>
                  {isDuplicate && <p className="mt-2 text-[12px] font-semibold text-[#b45309]">Adresse MAC en double détectée.</p>}
                  {susp && <p className="mt-1 text-[12px] font-semibold text-[#92400e]">Partage de connexion suspect ({susp.level === 'high' ? 'élevé' : susp.level === 'medium' ? 'moyen' : 'faible'}).</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => onCopyMac(mac)} className="min-h-[36px] px-3 rounded-[10px] border border-[#e5e7eb] bg-white text-[12px] font-bold text-[#374151]">Copier MAC</button>
                    <DeviceActionControls item={item} handlers={deviceHandlers} />
                  </div>
                </article>
              );
            })}
          </div>
        );
      })()}

      {tab === 'autorises' && (() => {
        const filtered = allowedList.filter((d) => match(d.name, d.mac, d.ip));
        if (filtered.length === 0) return <EmptyCard text={query ? 'Aucun appareil autorisé ne correspond.' : 'Aucun appareil autorisé.'} onClear={query ? () => setQuery('') : undefined} />;
        return (
          <div className="space-y-3">
            {filtered.map((item) => {
              const mac = (item.mac || '').toUpperCase();
              return (
                <article key={`a-${mac}-${item.ssid || ''}`} className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-4" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] break-words">{item.name || 'Appareil'}</p>
                      <p className="mt-0.5 text-[12px] font-mono text-[#4b5563] break-all">{mac}</p>
                    </div>
                    <span className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold ${item.online ? 'bg-[#ecfdf5] text-[#047857]' : 'bg-[#f3f4f6] text-[#4b5563]'}`}>
                      {item.online ? 'En ligne' : 'Hors ligne'}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Réseau :</span> {(item as any).ssidText || item.ssid || '—'}</p>
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">IP :</span> <span className="font-mono">{item.ip || '—'}</span></p>
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Date d'ajout :</span> {item.firstSeen ? ago(String(item.firstSeen)) : '—'}</p>
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Fin d'accès :</span> {(item as any).expiration?.expires_at ? String((item as any).expiration.expires_at) : 'Aucune'}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => onCopyMac(mac)} className="min-h-[36px] px-3 rounded-[10px] border border-[#e5e7eb] bg-white text-[12px] font-bold text-[#374151]">Copier MAC</button>
                    <DeviceActionControls item={item} handlers={deviceHandlers} />
                  </div>
                </article>
              );
            })}
          </div>
        );
      })()}

      {tab === 'expires' && (() => {
        const filtered = expired.filter((d) => match(d.name, d.mac, d.ip));
        if (filtered.length === 0) return <EmptyCard text={query ? 'Aucun appareil expiré ne correspond.' : 'Aucun appareil expiré.'} onClear={query ? () => setQuery('') : undefined} />;
        return (
          <div className="space-y-3">
            {filtered.map((item) => {
              const mac = (item.mac || '').toUpperCase();
              return (
                <article key={`e-${mac}-${item.ssid || ''}`} className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-4" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] break-words">{item.name || 'Appareil'}</p>
                      <p className="mt-0.5 text-[12px] font-mono text-[#4b5563] break-all">{mac}</p>
                    </div>
                    <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-[#fff7ed] text-[#b45309]">Expiré</span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Réseau :</span> {(item as any).ssidText || item.ssid || '—'}</p>
                    <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Fin d'accès :</span> {(item as any).expiration?.expires_at ? String((item as any).expiration.expires_at) : '—'}</p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => onCopyMac(mac)} className="min-h-[36px] px-3 rounded-[10px] border border-[#e5e7eb] bg-white text-[12px] font-bold text-[#374151]">Copier MAC</button>
                    <DeviceActionControls item={item} handlers={deviceHandlers} />
                  </div>
                </article>
              );
            })}
          </div>
        );
      })()}

      {tab === 'bloques' && (() => {
        const items = blocked
          .map((d) => ({
            name: d.name || 'Appareil',
            mac: (d.mac || '').toUpperCase(),
            ip: d.ip_address || '',
            ssidName: d.ssid ? (data.router.ssids.find((s) => s.internal === d.ssid)?.name || d.ssid) : '—',
            ssid: d.ssid || '',
            status: d.status,
            raw: d,
          }))
          .filter((d) => match(d.name, d.mac, d.ip));
        if (items.length === 0) return <EmptyCard text={query ? 'Aucun appareil bloqué ne correspond.' : 'Aucun appareil bloqué.'} onClear={query ? () => setQuery('') : undefined} />;
        return (
          <div className="space-y-3">
            {items.map((item) => (
              <article key={`b-${item.mac}-${item.ssidName}`} className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-4" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] break-words">{item.name}</p>
                    <p className="mt-0.5 text-[12px] font-mono text-[#4b5563] break-all">{item.mac}</p>
                  </div>
                  <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-[#fef2f2] text-[#b91c1c]">Bloqué</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
                  <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">Réseau :</span> {item.ssidName}</p>
                  <p className="text-[#4b5563]"><span className="font-semibold text-[#111827] dark:text-[var(--mg-ink)]">IP :</span> <span className="font-mono">{item.ip || '—'}</span></p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => onCopyMac(item.mac)} className="min-h-[36px] px-3 rounded-[10px] border border-[#e5e7eb] bg-white text-[12px] font-bold text-[#374151]">Copier MAC</button>
                  {/* ActionControls attend un DeviceItem; on fournit un fallback minimal */}
                  <DeviceActionControls
                    item={{ name: item.name, mac: item.mac, ip: item.ip, status: item.status as any, ssid: item.ssid || '', ssidName: item.ssidName, online: false } as any}
                    handlers={deviceHandlers}
                  />
                </div>
              </article>
            ))}
          </div>
        );
      })()}
    </div>
  );
}

function EmptyCard({ text, onClear }: { text: string; onClear?: () => void }) {
  return (
    <div className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-6 text-center" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
      <p className="text-[15px] font-bold text-[#111827] dark:text-[var(--mg-ink)]">Aucun appareil trouvé</p>
      <p className="mt-1 text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">{text}</p>
      {onClear && (
        <button type="button" onClick={onClear} className="mt-4 min-h-[44px] px-4 rounded-[12px] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[13px] font-bold text-[#4338ca]">
          Effacer la recherche
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 2. Appareils connectés (legacy) */
export function ConnectedView({ data, navigate, onCopyMac, deviceHandlers }: ViewProps) {
  const [query, setQuery] = useState('');
  const all = buildDeviceItems(data);
  const online = all.filter((d) => d.status === 'allowed' && d.online);

  const normalized = query.trim().toLowerCase();
  const filtered = online.filter((d) => {
    if (!normalized) return true;
    const hay = `${d.name || ''} ${d.mac || ''} ${d.ip || ''}`.toLowerCase();
    return hay.includes(normalized);
  });

  const macCounts = new Map<string, number>();
  for (const d of online) {
    const mac = (d.mac || '').toUpperCase();
    macCounts.set(mac, (macCounts.get(mac) || 0) + 1);
  }
  const suspicionMap = getSuspicionMap(data.tethering_suspicions);

  return (
    <div className="space-y-4" style={{ fontFamily: 'Manrope, sans-serif' }}>
      {/* Ligne de résumé */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="relative inline-flex w-2.5 h-2.5 shrink-0" aria-hidden="true">
            <span className="absolute inset-0 rounded-full bg-[#047857]" />
            <span className="absolute -inset-1 rounded-full bg-[#047857]/20" />
          </span>
          <p className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] truncate">
            {online.length} appareil{online.length > 1 ? 's' : ''} en ligne
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('autorises')}
          className="min-h-[44px] px-4 rounded-[12px] bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[#4338ca] dark:text-[var(--mg-accent)] text-[13px] font-extrabold shrink-0"
        >
          Tous les autorisés
        </button>
      </div>

      {/* Recherche */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[#6b7280]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher par nom, MAC ou IP"
          aria-label="Rechercher un appareil connecté"
          className="w-full h-12 pl-11 pr-4 rounded-[14px] bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[14px] text-[#111827] dark:text-[var(--mg-ink)] placeholder:text-[#6b7280] outline-none focus:border-[#4338ca] focus:ring-2 focus:ring-[#4338ca]/15"
        />
      </div>

      {/* Liste */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-6 text-center" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
          <p className="text-[15px] font-bold text-[#111827] dark:text-[var(--mg-ink)]">Aucun appareil trouvé</p>
          <p className="mt-1 text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">
            {query ? 'Essayez un autre nom, une autre adresse MAC ou une autre IP.' : 'Aucun appareil n’est connecté pour le moment.'}
          </p>
          {query && (
            <button type="button" onClick={() => setQuery('')} className="mt-4 min-h-[44px] px-4 rounded-[12px] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[13px] font-bold text-[#4338ca] dark:text-[var(--mg-accent)]">
              Effacer la recherche
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const mac = (item.mac || '').toUpperCase();
            const isDuplicate = (macCounts.get(mac) || 0) > 1;
            const isPhone = /phone|android|iphone|samsung|huawei|xiaomi|oppo|redmi|pixel|mobile/i.test(`${item.name || ''} ${item.vendor || ''}`);
            const TypeIcon = isPhone ? Smartphone : Laptop;
            const statusAllowed = item.status === 'allowed';
            return (
              <article
                key={item.key}
                className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-[14px]"
                style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}
              >
                <div className="flex flex-col gap-[10px]">
                  {/* Ligne 1 */}
                  <div className="flex items-start gap-3">
                    <span className="w-11 h-11 rounded-[12px] bg-[#eef2ff] text-[#4338ca] flex items-center justify-center shrink-0">
                      <TypeIcon className="w-[22px] h-[22px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] truncate">{item.name || 'Appareil sans nom'}</p>
                      <p className="text-[12px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)] truncate mt-0.5">
                        {(item.vendor || 'Inconnu')}{item.ip ? ` · ${item.ip}` : ''}
                      </p>
                    </div>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] font-extrabold shrink-0 border ${
                      statusAllowed
                        ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#047857]'
                        : 'bg-[#f3f4f6] border-[#e5e7eb] text-[#4b5563]'
                    }`}>
                      {statusAllowed ? <Check className="w-3.5 h-3.5" /> : null}
                      {statusAllowed ? 'Autorisé' : ({pending:'En attente',expired:'Expiré',blocked:'Bloqué',denied:'Refusé',removed:'Retiré'} as Record<string,string>)[item.status] || item.status}
                    </span>
                  </div>

                  {/* Ligne 2 */}
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onCopyMac(item.mac)}
                      className="min-h-[44px] inline-flex items-center gap-2 text-left min-w-0"
                      aria-label={`Copier l'adresse MAC ${item.mac}`}
                      title="Copier la MAC"
                    >
                      <span className="font-mono text-[13px] font-semibold text-[#111827] dark:text-[var(--mg-ink)] truncate">{item.mac}</span>
                      <Copy className="w-4 h-4 text-[#6b7280] shrink-0" aria-hidden="true" />
                    </button>
                    <div className="flex items-center gap-2 shrink-0 text-[12px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">
                      <span className="w-2 h-2 rounded-full bg-[#047857]" aria-hidden="true" />
                      <span>{ago(item.lastSeen) || "à l'instant"}</span>
                    </div>
                  </div>

                  {/* Ligne 3 */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] bg-[#f4f5fb] dark:bg-[var(--mg-surface-subtle)] text-[12.5px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">
                      <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{item.ssidText || item.ssid || 'Réseau Wi-Fi'}</span>
                    </span>
                    {(() => {
                      const susp = suspicionMap.get(item.mac.toUpperCase());
                      if (!susp) return null;
                      const risk = RISK_META[susp.level];
                      const toneClass = susp.level === 'high'
                        ? 'bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]'
                        : susp.level === 'medium'
                          ? 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]'
                          : 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]';
                      return (
                        <button
                          type="button"
                          onClick={() => navigate('surveillance')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-[12px] font-bold ${toneClass}`}
                          title="Voir le détail dans Surveillance"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          Partage {risk.label.toLowerCase()} ({susp.score}/100)
                        </button>
                      );
                    })()}
                    {isDuplicate && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#fffbeb] border border-[#fde68a] text-[#92400e] text-[12px] font-bold">
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        MAC en double
                      </span>
                    )}
                  </div>

                  {/* Ligne 4 */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => deviceHandlers.onExpiration(item)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-[12px] bg-[#fff7ed] border border-[#fed7aa] text-[#92400e] text-[14px] font-extrabold px-3"
                    >
                      <Clock className="w-4 h-4" aria-hidden="true" />
                      <span>Fin d'accès</span>
                    </button>
                    <div className="shrink-0">
                      <DeviceActionControls item={item} handlers={deviceHandlers} />
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 3. Appareils autorisés */
type AuthTab = 'active' | 'expired' | 'closed' | 'all';

export function AuthorizedView({ data, onCopyMac, deviceHandlers, navigate }: ViewProps) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<AuthTab>('active');
  const [visibleCount, setVisibleCount] = useState(8);
  const items = buildDeviceItems(data);

  const allowedCount = items.filter((d) => d.status === 'allowed').length;
  const expiredCount = items.filter((d) => d.status === 'expired').length;
  const closedCount = items.filter((d) => CLOSED_STATUSES.has(d.status)).length;
  const totalNonPending = items.filter((d) => d.status !== 'pending').length;

  const filtered = filterItems(items, query, (item) => {
    if (tab === 'active') return item.status === 'allowed' || item.status === 'expired';
    if (tab === 'expired') return item.status === 'expired';
    if (tab === 'closed') return CLOSED_STATUSES.has(item.status);
    return item.status !== 'pending';
  });

  const suspicionMap = getSuspicionMap(data.tethering_suspicions);
  const visible = filtered.slice(0, visibleCount);
  const remainingCount = Math.max(0, filtered.length - visible.length);

  const tabs: Array<{ id: AuthTab; label: string; count: number }> = [
    { id: 'active', label: 'Autorisés', count: allowedCount + expiredCount },
    { id: 'expired', label: 'Expirés', count: expiredCount },
    { id: 'closed', label: 'Bloqués', count: closedCount },
    { id: 'all', label: 'Tous', count: totalNonPending },
  ];

  const statusBadge = (item: DeviceItem) => {
    if (item.status === 'allowed') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ecfdf5] border border-[#a7f3d0] text-[#047857] text-[12px] font-extrabold shrink-0">
          <Check className="w-3.5 h-3.5" />
          Autorisé
        </span>
      );
    }
    const map: Record<string, { label: string; cls: string }> = {
      expired: { label: 'Expiré', cls: 'bg-[#f3f4f6] border-[#e5e7eb] text-[#4b5563]' },
      blocked: { label: 'Bloqué', cls: 'bg-[#f3f4f6] border-[#e5e7eb] text-[#4b5563]' },
      denied: { label: 'Refusé', cls: 'bg-[#f3f4f6] border-[#e5e7eb] text-[#4b5563]' },
      removed: { label: 'Retiré', cls: 'bg-[#f3f4f6] border-[#e5e7eb] text-[#4b5563]' },
      pending: { label: 'En attente', cls: 'bg-[#f3f4f6] border-[#e5e7eb] text-[#4b5563]' },
    };
    const s = map[item.status] || { label: item.status, cls: 'bg-[#f3f4f6] border-[#e5e7eb] text-[#4b5563]' };
    return <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[12px] font-extrabold shrink-0 ${s.cls}`}>{s.label}</span>;
  };

  const expirationText = (item: DeviceItem) => {
    const exp = item.expiration;
    if (!exp) return 'Permanent';
    if (exp.forfait) return exp.remaining_seconds > 0 ? `Forfait (${remaining(exp.remaining_seconds)})` : 'Forfait expiré';
    if (exp.expires_at) return formatDateTime(exp.expires_at);
    return 'Permanent';
  };

  return (
    <div className="space-y-4" style={{ fontFamily: 'Manrope, sans-serif' }}>
      <p className="text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">
        Gérez la liste blanche de la box, programmez des coupures ou réautorisez un appareil retiré.
      </p>

      {/* Recherche */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[#6b7280]" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setVisibleCount(8); }}
          placeholder="Rechercher par nom, MAC ou IP"
          aria-label="Rechercher un appareil"
          className="w-full h-12 pl-11 pr-4 rounded-[14px] bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[14px] text-[#111827] dark:text-[var(--mg-ink)] placeholder:text-[#6b7280] outline-none focus:border-[#4338ca] focus:ring-2 focus:ring-[#4338ca]/15"
        />
      </div>

      {/* Onglets-compteurs */}
      <div className="grid grid-cols-4 gap-2">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { setTab(t.id); setVisibleCount(8); }}
              className={`min-h-[56px] rounded-[14px] px-1 py-2 flex flex-col items-center justify-center gap-0.5 border ${
                active
                  ? 'bg-[#eef2ff] dark:bg-[var(--mg-accent-soft)] border-[#4338ca] dark:border-[var(--mg-accent)] text-[#4338ca] dark:text-[var(--mg-accent)] border-[1.5px]'
                  : 'bg-white dark:bg-[var(--mg-surface)] border-[#e5e7eb] dark:border-[var(--mg-border)] text-[#374151] dark:text-[var(--mg-ink-secondary)]'
              }`}
              aria-pressed={active}
            >
              <span className="text-[18px] leading-none font-extrabold">{t.count}</span>
              <span className="text-[11px] leading-tight font-semibold">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Liste */}
      {visible.length === 0 ? (
        <div className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-6 text-center" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
          <p className="text-[15px] font-bold text-[#111827] dark:text-[var(--mg-ink)]">Aucun appareil trouvé</p>
          <p className="mt-1 text-[13px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">
            {query ? 'Essayez un autre nom, une autre adresse MAC ou une autre IP.' : 'Aucun appareil dans cette catégorie.'}
          </p>
          {query ? (
            <button type="button" onClick={() => setQuery('')} className="mt-4 min-h-[44px] px-4 rounded-[12px] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[13px] font-bold text-[#4338ca] dark:text-[var(--mg-accent)]">
              Effacer la recherche
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((item) => {
            const isPhone = /phone|android|iphone|samsung|huawei|xiaomi|oppo|redmi|pixel|mobile/i.test(`${item.name || ''} ${item.vendor || ''}`);
            const TypeIcon = isPhone ? Smartphone : Laptop;
            return (
              <article key={item.key} className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] p-[14px]" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
                <div className="flex flex-col gap-[10px]">
                  {/* Ligne 1 */}
                  <div className="flex items-start gap-3">
                    <span className="w-11 h-11 rounded-[12px] bg-[#eef2ff] text-[#4338ca] flex items-center justify-center shrink-0">
                      <TypeIcon className="w-[22px] h-[22px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] truncate">{item.name || 'Appareil sans nom'}</p>
                      <p className="text-[12px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)] truncate mt-0.5">
                        {(item.vendor || 'Inconnu')}{item.ip ? ` · ${item.ip}` : ''}
                      </p>
                    </div>
                    {statusBadge(item)}
                  </div>

                  {/* Ligne 2 */}
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onCopyMac(item.mac)}
                      className="min-h-[44px] inline-flex items-center gap-2 text-left min-w-0"
                      aria-label={`Copier l'adresse MAC ${item.mac}`}
                      title="Copier la MAC"
                    >
                      <span className="font-mono text-[13px] font-semibold text-[#111827] dark:text-[var(--mg-ink)] truncate">{item.mac}</span>
                      <Copy className="w-4 h-4 text-[#6b7280] shrink-0" aria-hidden="true" />
                    </button>
                    <div className="text-[12px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)] shrink-0">
                      {item.firstSeen ? `Ajouté le ${formatDate(item.firstSeen)}` : 'Ajouté le —'}
                    </div>
                  </div>

                  {/* Ligne 3 */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[10px] bg-[#f4f5fb] dark:bg-[var(--mg-surface-subtle)] text-[12.5px] text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">
                      <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{item.ssidText || item.ssid || 'Réseau Wi-Fi'}</span>
                    </span>
                    {(() => {
                      const susp = suspicionMap.get(item.mac.toUpperCase());
                      if (!susp) return null;
                      const risk = RISK_META[susp.level];
                      const toneClass = susp.level === 'high'
                        ? 'bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]'
                        : susp.level === 'medium'
                          ? 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]'
                          : 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]';
                      return (
                        <button
                          type="button"
                          onClick={() => navigate('surveillance')}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border text-[12px] font-bold ${toneClass}`}
                          title="Voir le détail dans Surveillance"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          Partage {risk.label.toLowerCase()} ({susp.score}/100)
                        </button>
                      );
                    })()}
                    <span className={`inline-flex items-center px-2.5 py-1.5 rounded-[10px] text-[12.5px] font-semibold ${item.status === 'expired' ? 'bg-[#fef2f2] text-[#b91c1c] border border-[#fecaca]' : 'bg-[#eef2ff] dark:bg-[var(--mg-accent-soft)] text-[#4338ca] dark:text-[var(--mg-accent)]'}`}>
                      {item.status === 'expired' ? `Expiré — ${expirationText(item)}` : expirationText(item)}
                    </span>
                  </div>

                  {item.status === 'expired' && (
                    <p className="text-[12.5px] text-[#92400e] bg-[#fffbeb] border border-[#fde68a] rounded-[10px] px-3 py-2">
                      Accès expiré : l’appareil est déconnecté mais reste visible ici. Vous pouvez le réautoriser facilement.
                    </p>
                  )}

                  {/* Ligne 4 */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => deviceHandlers.onExpiration(item)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-[12px] bg-[#fff7ed] border border-[#fed7aa] text-[#92400e] text-[14px] font-extrabold px-3"
                    >
                      <Clock className="w-4 h-4" aria-hidden="true" />
                      <span>Fin d'accès</span>
                    </button>
                    <div className="shrink-0">
                      <DeviceActionControls item={item} handlers={deviceHandlers} />
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          {remainingCount > 0 && (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 8)}
              className="w-full min-h-[48px] rounded-[14px] bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[#4338ca] dark:text-[var(--mg-accent)] text-[14px] font-extrabold"
            >
              Afficher les {remainingCount} autres appareils
            </button>
          )}
        </div>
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
    <div className="space-y-4 pb-4 max-w-[760px] mx-auto" style={{ fontFamily: 'Manrope, sans-serif' }}>
      {!router.connected && (
        <div
          className="flex flex-col sm:flex-row sm:items-start gap-3 rounded-[16px] border border-[#fecaca] bg-[#fef2f2] p-4 text-[#991b1b]"
          role="alert"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-extrabold text-[#b91c1c]">Connexion à la box indisponible</p>
            <p className="mt-1 text-[13px] leading-snug break-words">
              {router.error
                ? `Impossible de joindre la box : ${router.error}`
                : "MacGuard n'arrive pas à joindre la box pour le moment. Vérifiez la connexion, puis réessayez."}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={onRefresh}
              className="mt-3 bg-white border-[#fecaca] text-[#b91c1c] hover:bg-[#fff7f7]"
            >
              Réessayer
            </Button>
          </div>
        </div>
      )}

      {/* 1. Carte d'état */}
      <section className="rounded-[20px] border border-[#e5e7eb] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.05)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2.5">
          {shownEnabled ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#ecfdf5] text-[#047857] border border-[#a7f3d0] text-[12.5px] font-extrabold">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Filtrage actif
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fef2f2] text-[#b91c1c] border border-[#fecaca] text-[12.5px] font-extrabold">
              <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
              Filtrage désactivé
            </span>
          )}
          {shownPolicy === 'whitelist' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#eef2ff] text-[#4338ca] border border-[#c7d2fe] text-[12.5px] font-extrabold">
              Liste blanche
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fff7ed] text-[#c2410c] border border-[#fed7aa] text-[12.5px] font-extrabold">
              Liste noire
            </span>
          )}
        </div>
        <p className="mt-3 text-[13px] leading-snug text-[#4b5563] break-words">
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
      <section className="rounded-[20px] border border-[#e5e7eb] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#e5e7eb]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[#111827]">Contrôles de filtrage</h2>
          <p className="mt-1 text-[13px] leading-snug text-[#4b5563] break-words">
            Activez la protection et choisissez le mode de gestion au même endroit.
          </p>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Filtrage MAC */}
          <div>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-[15px] font-extrabold text-[#111827]">Filtrage MAC</h3>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <span className={`text-[13px] font-bold ${shownEnabled ? 'text-[#047857]' : 'text-[#4b5563]'}`}>
                  {pendingFilter ? '…' : (shownEnabled ? 'Activé' : 'Désactivé')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={shownEnabled}
                  aria-label="Activer le filtrage MAC"
                  disabled={!router.connected || pendingFilter}
                  onClick={requestToggleFilter}
                  className={`relative inline-flex h-11 w-[68px] shrink-0 items-center rounded-full border px-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338ca] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                    shownEnabled ? 'bg-[#4338ca] border-[#4338ca]' : 'bg-[#d1d5db] border-[#9ca3af]'
                  }`}
                >
                  <span
                    className={`block h-8 w-8 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-200 ${shownEnabled ? 'translate-x-[26px]' : 'translate-x-0'}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
            <p className="mt-2 text-[13px] leading-snug text-[#4b5563] break-words">
              {shownEnabled
                ? 'Seuls les appareils autorisés peuvent rejoindre votre réseau Wi-Fi.'
                : 'Tout appareil disposant du mot de passe Wi-Fi peut se connecter.'}
            </p>
          </div>

          <div className="h-px bg-[#e5e7eb]" aria-hidden="true" />

          {/* Mode de gestion */}
          <div>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-[15px] font-extrabold text-[#111827]">Mode de gestion</h3>
              {pendingPolicy ? <span className="text-[12px] font-semibold text-[#4b5563]">Application…</span> : null}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1 rounded-[16px] bg-[#f3f4f6] p-1" role="group" aria-label="Mode de gestion du filtrage">
              <button
                type="button"
                aria-pressed={shownPolicy === 'whitelist'}
                disabled={!router.connected || pendingPolicy}
                onClick={() => requestPolicy('whitelist')}
                className={`min-h-[44px] rounded-[12px] px-2 py-2 text-[13px] font-extrabold transition-all duration-150 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338ca] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                  shownPolicy === 'whitelist'
                    ? 'bg-[#4338ca] text-white shadow-[0_2px_8px_rgba(67,56,202,0.25)]'
                    : 'bg-transparent text-[#4b5563] hover:bg-white/70'
                }`}
              >
                <span className="flex flex-col items-center justify-center leading-tight">
                  <span>Liste blanche</span>
                  <span className={`text-[10px] font-bold ${shownPolicy === 'whitelist' ? 'text-[#c7d2fe]' : 'text-[#6b7280]'}`}>Recommandé</span>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={shownPolicy === 'blacklist'}
                disabled={!router.connected || pendingPolicy}
                onClick={() => requestPolicy('blacklist')}
                className={`min-h-[44px] rounded-[12px] px-2 py-2 text-[13px] font-extrabold transition-all duration-150 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4338ca] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                  shownPolicy === 'blacklist'
                    ? 'bg-[#4338ca] text-white shadow-[0_2px_8px_rgba(67,56,202,0.25)]'
                    : 'bg-transparent text-[#4b5563] hover:bg-white/70'
                }`}
              >
                Liste noire
              </button>
            </div>

            <p className="mt-3 text-[13px] leading-snug text-[#4b5563] break-words">
              {shownPolicy === 'whitelist'
                ? 'Seuls vos appareils enregistrés sont autorisés à se connecter.'
                : 'Tous les appareils peuvent se connecter, sauf ceux que vous bloquez.'}
            </p>
          </div>
        </div>
      </section>

      {/* 3. Places utilisées par réseau Wi-Fi */}
      <section className="rounded-[20px] border border-[#e5e7eb] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#e5e7eb]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[#111827]">Places utilisées par réseau Wi-Fi</h2>
          <p className="mt-1 text-[13px] leading-snug text-[#4b5563] break-words">
            Capacité maximale imposée par la box sur chaque bande
          </p>
        </div>
        <div className="p-4 sm:p-5 space-y-3">
          {router.ssids.length === 0 ? (
            <div className="rounded-[16px] border border-dashed border-[#d1d5db] bg-[#f9fafb] p-5 text-center">
              <p className="text-[14px] font-bold text-[#111827]">Aucun réseau Wi-Fi disponible</p>
              <p className="mt-1 text-[13px] text-[#4b5563]">Les informations réseau apparaîtront quand la box sera connectée.</p>
            </div>
          ) : (
            router.ssids.map((ssid) => {
              const used = stats.entriesBySsid[ssid.internal] || 0;
              const pct = maxPerSsid ? Math.min(100, Math.round((used / maxPerSsid) * 100)) : 0;
              const free = Math.max(0, maxPerSsid - used);
              const isFull = used >= maxPerSsid;
              const isWarn = !isFull && maxPerSsid > 0 && used / maxPerSsid >= 0.75;
              const barColor = isFull ? 'bg-[#b91c1c]' : isWarn ? 'bg-[#d97706]' : 'bg-[#4338ca]';
              const countColor = isFull ? 'text-[#b91c1c]' : isWarn ? 'text-[#b45309]' : 'text-[#111827]';
              return (
                <article
                  key={ssid.internal}
                  className="rounded-[16px] border border-[#e5e7eb] bg-[#f8f9ff] p-[14px] flex flex-col gap-2 min-w-0"
                >
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <h3 className="text-[15px] leading-snug font-extrabold text-[#111827] break-words min-w-0">
                      {ssid.name || ssid.internal || 'Réseau Wi-Fi'}
                    </h3>
                    {ssid.enabled ? (
                      <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full bg-[#ecfdf5] text-[#047857] border border-[#a7f3d0] text-[11px] font-extrabold">
                        Actif
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center px-2.5 py-1 rounded-full bg-[#f3f4f6] text-[#4b5563] border border-[#e5e7eb] text-[11px] font-extrabold">
                        Inactif
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-[8px] bg-[#eef2f7] text-[#4b5563] text-[12px] font-semibold font-mono">
                      {ssid.internal}
                    </span>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-[8px] bg-[#eef2f7] text-[#4b5563] text-[12px] font-semibold">
                      {bandLabel(ssid.band) || 'Bande inconnue'}
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-3 text-[14px] mb-1.5">
                      <span className="font-medium text-[#4b5563]">Occupation</span>
                      <span className={`font-extrabold mg-tabular ${countColor}`}>{used} / {maxPerSsid}</span>
                    </div>
                    <div
                      className="h-2.5 w-full rounded-full bg-[#e5e7eb] overflow-hidden"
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
                    <p className="text-[13px] leading-snug font-semibold text-[#b91c1c] break-words">
                      Complet : aucun nouvel appareil ne pourra se connecter sur cette bande
                    </p>
                  ) : (
                    <p className="text-[13px] leading-snug text-[#4b5563]">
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
      <section className="rounded-[20px] border border-[#e5e7eb] bg-white shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden">
        <button
          type="button"
          aria-expanded={showBoxInfo}
          onClick={() => setShowBoxInfo((v) => !v)}
          className="w-full min-h-[56px] flex items-center justify-between gap-3 px-4 sm:px-5 py-4 text-left cursor-pointer hover:bg-[#f9fafb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#4338ca]"
        >
          <div>
            <h2 className="text-[16px] font-extrabold text-[#111827]">Infos de la box</h2>
            <p className="mt-0.5 text-[13px] text-[#4b5563]">Identifiants SSID, capacité et informations box.</p>
          </div>
          <span className="text-[13px] font-bold text-[#4338ca] shrink-0">{showBoxInfo ? 'Masquer' : 'Afficher'}</span>
        </button>
        {showBoxInfo && (
          <div className="px-4 sm:px-5 pb-4 sm:pb-5 border-t border-[#eef0f5] space-y-4">
            <div className="pt-4 space-y-0">
              <div className="flex items-center justify-between gap-4 min-h-[44px] py-2 border-b border-[#eef0f5]">
                <span className="text-[14px] text-[#4b5563]">Entrées max par SSID</span>
                <span className="text-[14px] font-extrabold text-[#111827]">{maxPerSsid}</span>
              </div>
              <div className="flex items-center justify-between gap-4 min-h-[44px] py-2">
                <span className="text-[14px] text-[#4b5563]">Modèle / firmware</span>
                <span className="text-[13px] font-medium text-[#4b5563] text-right">Information non fournie par la box (modèle géré : Celtis / Huawei)</span>
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-[13px] font-bold text-[#111827]">Identifiants SSID</p>
              {data.router.ssids.length === 0 ? (
                <p className="text-[13px] text-[#4b5563]">Aucun réseau lu depuis la box.</p>
              ) : (
                <div className="space-y-2">
                  {data.router.ssids.map((s) => (
                    <div key={s.internal} className="flex items-center justify-between gap-3 rounded-[12px] border border-[#e5e7eb] bg-[#f9fafb] px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#111827] break-words">{s.name || s.internal}</p>
                        <p className="text-[12px] font-mono text-[#4b5563] break-all">{s.internal}</p>
                      </div>
                      <span className="text-[12px] font-bold text-[#4b5563] shrink-0">{s.enabled ? 'Activé' : 'Désactivé'}</span>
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
            className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[#e5e7eb] bg-white p-5 shadow-2xl"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#d1d5db]" aria-hidden="true" />
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-[12px] bg-[#fef2f2] text-[#b91c1c] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 id="mg-filter-disable-title" className="text-[17px] leading-tight font-extrabold text-[#111827]">
                  Désactiver le filtrage ?
                </h3>
                <p id="mg-filter-disable-desc" className="mt-2 text-[13.5px] leading-relaxed text-[#4b5563] break-words">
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
                className="inline-flex items-center justify-center w-full h-12 rounded-[14px] bg-[#b91c1c] text-white text-[14px] font-bold cursor-pointer hover:bg-[#991b1b] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b91c1c] focus-visible:ring-offset-2"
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
            className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[#e5e7eb] bg-white p-5 shadow-2xl"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[#d1d5db]" aria-hidden="true" />
            <h3 id="mg-filter-blacklist-title" className="text-[17px] leading-tight font-extrabold text-[#111827]">
              Passer en liste noire ?
            </h3>
            <div className="mt-3 flex items-start gap-2.5 rounded-[14px] border border-[#fde68a] bg-[#fffbeb] p-3.5 text-[#92400e]">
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
                className="inline-flex items-center justify-center w-full h-12 rounded-[14px] bg-[#c2410c] text-white text-[14px] font-bold cursor-pointer hover:bg-[#9a3412] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c2410c] focus-visible:ring-offset-2"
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
