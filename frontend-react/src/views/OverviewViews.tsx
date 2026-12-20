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
import type { DeviceItem, MacGuardState, ViewId } from '../types';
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
  navigate: (view: ViewId) => void;
  openAdd: () => void;
  onCopyMac: (mac: string) => void;
  deviceHandlers: DeviceActionHandlers;
}

/* ------------------------------------------------------------------ 1. Tableau de bord */
export function DashboardView({ data, navigate, openAdd }: ViewProps) {
  const items = buildDeviceItems(data);
  const stats = getDeviceStats(data);
  const allowed = items.filter((d) => d.status === 'allowed');
  const online = allowed.filter((d) => d.online);
  const pending = items.filter((d) => d.status === 'pending');
  const blocked = data.devices.filter((d) => d.status === 'blocked' || d.status === 'denied');

  const used = stats.used;
  const maxLimit = Math.max(1, data.limit.value);
  const over = used > maxLimit;
  const overCount = Math.max(0, used - maxLimit);
  const violetPct = over ? (maxLimit / Math.max(used, 1)) * 100 : (used / maxLimit) * 100;
  const redPct = over ? (overCount / Math.max(used, 1)) * 100 : 0;

  const quickItems: Array<{
    view: ViewId;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    iconBg: string;
    iconColor: string;
  }> = [
    { view: 'decouverte', title: 'Connecter', desc: 'Appairer un appareil', icon: Search, iconBg: '#eef2ff', iconColor: '#4338ca' },
    { view: 'programmations', title: 'Programmations', desc: 'Accès temporaires', icon: Calendar, iconBg: '#eef2ff', iconColor: '#4338ca' },
    { view: 'filtrage', title: 'Filtrage MAC', desc: 'Règles de la box', icon: Shield, iconBg: '#ecfdf5', iconColor: '#047857' },
    { view: 'surveillance', title: 'Surveillance', desc: 'Activité en direct', icon: Activity, iconBg: '#ecfdf5', iconColor: '#047857' },
    { view: 'historique', title: 'Historique', desc: 'Actions passées', icon: Clock, iconBg: '#fff7ed', iconColor: '#b45309' },
    { view: 'routeur', title: 'Infos routeur', desc: 'Box Celtis', icon: Router, iconBg: '#f3f4f6', iconColor: '#374151' },
  ];

  return (
    <div className="space-y-4" style={{ fontFamily: 'Manrope, sans-serif' }}>
      {/* Carte principale */}
      <section
        className={`rounded-[20px] p-4 border ${over ? 'border-[#fecaca] dark:border-[var(--mg-danger-border)] bg-white dark:bg-[var(--mg-surface)]' : 'border-[#e5e7eb] dark:border-[var(--mg-border)] bg-white dark:bg-[var(--mg-surface)]'}`}
        style={{
          boxShadow: over ? '0 1px 4px rgba(185,28,28,0.08)' : '0 1px 4px rgba(17,24,39,0.05)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-[14px] font-bold text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">Appareils autorisés</p>
          {over && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#fef2f2] text-[#b91c1c] text-[12px] font-extrabold shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" />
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
          <button
            type="button"
            onClick={() => navigate('autorises')}
            className="text-[14px] font-extrabold text-[#4338ca] inline-flex items-center gap-1 min-h-[44px] px-1 -mr-1"
          >
            Gérer <span aria-hidden="true">→</span>
          </button>
        </div>
      </section>

      {(() => {
        const highOrMedium = getActiveSuspicions(data.tethering_suspicions).filter(
          (s) => s.level === 'medium' || s.level === 'high',
        );
        if (highOrMedium.length === 0) return null;
        return (
          <InlineAlert
            tone={highOrMedium.some((s) => s.level === 'high') ? 'danger' : 'warning'}
            title="Partage de connexion suspect :"
            action={
              <button
                type="button"
                onClick={() => navigate('surveillance')}
                className="min-h-[36px] px-3 rounded-[10px] border border-[#e5e7eb] dark:border-[var(--mg-border)] bg-white dark:bg-[var(--mg-surface)] text-[13px] font-bold text-[#111827] dark:text-[var(--mg-ink)]"
              >
                Vérifier
              </button>
            }
          >
            {highOrMedium.length} appareil{highOrMedium.length > 1 ? 's' : ''} présente
            {highOrMedium.length > 1 ? 'nt' : ''} un profil anormal (estimation comportementale sans TTL).
          </InlineAlert>
        );
      })()}

      {/* Trois compteurs */}
      <section className="grid grid-cols-3 gap-[10px]">
        <div className="bg-white dark:bg-[var(--mg-surface)] rounded-[16px] p-3 border border-[#e5e7eb] dark:border-[var(--mg-border)]" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#047857]" aria-hidden="true" />
            <span className="text-[13px] font-bold text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">Connectés</span>
          </div>
          <div className="mt-2 text-[30px] leading-none font-extrabold text-[#111827] dark:text-[var(--mg-ink)]">{online.length}</div>
          <button type="button" onClick={() => navigate('connectes')} className="mt-2 min-h-[44px] text-[13px] font-extrabold text-[#4338ca]">
            Voir
          </button>
        </div>

        <div className="bg-white dark:bg-[var(--mg-surface)] rounded-[16px] p-3 border border-[#e5e7eb] dark:border-[var(--mg-border)]" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#b45309]" aria-hidden="true" />
            <span className="text-[13px] font-bold text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">En attente</span>
          </div>
          <div className={`mt-2 text-[30px] leading-none font-extrabold ${pending.length > 0 ? 'text-[#111827] dark:text-[var(--mg-ink)]' : 'text-[#6b7280] dark:text-[var(--mg-ink-muted)]'}`}>{pending.length}</div>
          {pending.length > 0 ? (
            <button type="button" onClick={() => navigate('decouverte')} className="mt-2 min-h-[44px] text-[13px] font-extrabold text-[#4338ca]">
              Voir
            </button>
          ) : (
            <div className="mt-2 min-h-[44px] flex items-center text-[13px] font-semibold text-[#6b7280] dark:text-[var(--mg-ink-muted)]">À jour</div>
          )}
        </div>

        <div className="bg-white dark:bg-[var(--mg-surface)] rounded-[16px] p-3 border border-[#e5e7eb] dark:border-[var(--mg-border)]" style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#6b7280]" aria-hidden="true" />
            <span className="text-[13px] font-bold text-[#4b5563] dark:text-[var(--mg-ink-secondary)]">Bloqués</span>
          </div>
          <div className={`mt-2 text-[30px] leading-none font-extrabold ${blocked.length > 0 ? 'text-[#111827] dark:text-[var(--mg-ink)]' : 'text-[#6b7280] dark:text-[var(--mg-ink-muted)]'}`}>{blocked.length}</div>
          {blocked.length > 0 ? (
            <button type="button" onClick={() => navigate('autorises')} className="mt-2 min-h-[44px] text-[13px] font-extrabold text-[#4338ca]">
              Voir
            </button>
          ) : (
            <div className="mt-2 min-h-[44px] flex items-center text-[13px] font-semibold text-[#6b7280] dark:text-[var(--mg-ink-muted)]">Aucun</div>
          )}
        </div>
      </section>

      {/* Accès rapides */}
      <section className="space-y-3">
        <h3 className="text-[16px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)]">Accès rapides</h3>
        <div className="grid grid-cols-2 gap-[10px]">
          {quickItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => navigate(item.view)}
                className="bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] rounded-[16px] px-3 py-2.5 min-h-[64px] flex items-center gap-3 text-left active:scale-[0.99] transition-transform"
                style={{ boxShadow: '0 1px 4px rgba(17,24,39,0.05)' }}
              >
                <span
                  className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
                  style={{ backgroundColor: item.iconBg, color: item.iconColor }}
                >
                  <Icon className="w-6 h-6" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] leading-tight truncate">{item.title}</span>
                  <span className="block text-[12px] text-[#4b5563] leading-tight mt-0.5 truncate">{item.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ 2. Appareils connectés */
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
  navigate,
  onToggleFilter,
  onTogglePolicy,
}: ViewProps & {
  onToggleFilter: () => void;
  onTogglePolicy: () => void;
}) {
  const { router, limit } = data;
  const enabled = router.filter.enabled;
  const policy = router.filter.policy;
  const stats = getDeviceStats(data);
  const maxPerSsid = limit.router_max_per_ssid;

  return (
    <div className="space-y-6">
      <div className="mg-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-center">
          <h2 className="mg-heading-lg">Filtrage MAC</h2>
          <p className="mg-body-secondary mt-1.5 max-w-xl">
            Activez la protection par adresse matérielle et vérifiez les places disponibles sur chacune des bandes Wi-Fi de votre box Celtis.
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-4 text-[13px]">
            {enabled ? (
              <SemanticText tone="success">Filtrage actif</SemanticText>
            ) : (
              <SemanticText tone="warning">Filtrage désactivé</SemanticText>
            )}
            <span className="text-[var(--mg-ink-muted)]" aria-hidden="true">·</span>
            <span className="text-[var(--mg-ink-secondary)]">
              {policy === 'whitelist' ? 'Liste blanche (recommandé)' : 'Liste noire'}
            </span>
          </div>
        </div>
        <div className="lg:col-span-5 h-44 lg:h-auto bg-[var(--mg-surface-subtle)] overflow-hidden">
          <img
            src="/src/assets/images/card_shield_3d_1797724086887.jpg"
            alt="Bouclier hexagonal de sécurité réseau en verre dépoli et aluminium brossé"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center lg:h-full mg-studio-img"
          />
        </div>
      </div>

      {!router.connected && (
        <InlineAlert
          tone="danger"
          title="Box non connectée."
          action={
            <Button variant="secondary" size="sm" onClick={() => navigate('parametres')}>
              Se connecter
            </Button>
          }
        >
          La session d'administration est fermée. Reconnectez la box pour appliquer des modifications.
        </InlineAlert>
      )}

      <Card
        title="Contrôles de filtrage"
        subtitle="Activez la protection et choisissez le mode de gestion au même endroit"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 divide-y md:divide-y-0 md:divide-x divide-[var(--mg-border)]">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 md:pb-0 md:pr-6">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[14.5px] font-bold">
                {enabled ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-[var(--mg-success)]" />
                    <span className="text-[var(--mg-success)]">Filtrage actif</span>
                  </>
                ) : (
                  <>
                    <ShieldOff className="w-4 h-4 text-[var(--mg-warning)]" />
                    <span className="text-[var(--mg-warning)]">Filtrage désactivé</span>
                  </>
                )}
              </div>
              <p className="mg-body-secondary mt-1.5">
                {enabled
                  ? 'Seuls les appareils autorisés peuvent rejoindre votre réseau Wi-Fi.'
                  : 'Tout appareil disposant du mot de passe Wi-Fi peut se connecter.'}
              </p>
            </div>
            <Button
              variant={enabled ? 'danger-soft' : 'primary'}
              size="sm"
              disabled={!router.connected}
              onClick={onToggleFilter}
            >
              {enabled ? 'Désactiver' : 'Activer'}
            </Button>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-4 pt-5 md:pt-0 md:pl-6">
            <div className="min-w-0 flex-1">
              <div className="text-[14.5px] font-bold text-[var(--mg-ink)]">
                {policy === 'whitelist' ? 'Liste blanche (recommandé)' : 'Liste noire'}
              </div>
              <p className="mg-body-secondary mt-1.5">
                {policy === 'whitelist'
                  ? 'Seuls vos appareils enregistrés sont autorisés à se connecter.'
                  : 'Seuls les appareils listés sont bloqués ; tous les autres passent.'}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={!router.connected}
              onClick={onTogglePolicy}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{policy === 'whitelist' ? 'Passer en liste noire' : 'Passer en liste blanche'}</span>
            </Button>
          </div>
        </div>
      </Card>

      <Card
        title="Places utilisées par réseau Wi-Fi"
        subtitle="Capacité maximale imposée par la box sur chaque bande"
        noPadding
      >
        <div className="mg-table-scroll overflow-x-auto">
          <table className="mg-table w-full border-collapse">
            <thead>
              <tr>
                <th>Réseau</th>
                <th>Identifiant</th>
                <th>Bande</th>
                <th>État</th>
                <th className="text-right">Occupation</th>
              </tr>
            </thead>
            <tbody>
              {router.ssids.map((ssid) => {
                const used = stats.entriesBySsid[ssid.internal] || 0;
                const pct = maxPerSsid ? Math.min(100, Math.round((used / maxPerSsid) * 100)) : 0;
                return (
                  <tr key={ssid.internal}>
                    <td className="font-semibold text-[var(--mg-ink)]">{ssid.name}</td>
                    <td className="mg-mono text-[var(--mg-ink-muted)]">{ssid.internal}</td>
                    <td className="text-[var(--mg-ink-secondary)]">{bandLabel(ssid.band)}</td>
                    <td>
                      {ssid.enabled ? (
                        <SemanticText tone="success">Actif</SemanticText>
                      ) : (
                        <SemanticText tone="muted">Désactivé</SemanticText>
                      )}
                    </td>
                    <td className="min-w-[200px]">
                      <div className="flex items-center justify-end gap-3">
                        <div className="w-28 h-1.5 rounded-full bg-[var(--mg-surface-subtle)] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              used >= maxPerSsid ? 'bg-[var(--mg-warning)]' : 'bg-[var(--mg-accent)]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[13px] font-medium text-[var(--mg-ink)] mg-tabular w-10 text-right">
                          {used} / {maxPerSsid}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
