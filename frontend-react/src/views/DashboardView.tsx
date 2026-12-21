import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { AccessPlan, MacDevice, MacGuardState, NavRoute, SsidBand } from '../types/macguard';
import { formatDurationRemaining, formatRelativeTime } from '../utils/format';
import { Button, Card, DeviceIcon, SectionHeader, SsidCapacityRow, StatusText, cn } from '../components/ui';

interface DashboardViewProps {
  state: MacGuardState;
  onNavigate: (route: NavRoute) => void;
  onSelectDevice: (device: MacDevice) => void;
  onAuthorize: (mac: string, plan: AccessPlan, ssid?: SsidBand) => void;
  onBlock: (mac: string) => void;
  onDismissHotspot: (mac: string) => void;
}

export function DashboardView({
  state,
  onNavigate,
  onSelectDevice,
  onAuthorize,
  onBlock,
  onDismissHotspot,
}: DashboardViewProps) {
  const { router, limit, ssids, macFilter, devices, history, settings } = state;

  const connectedDevices = devices.filter((d) => d.connected);
  const pendingDevices = devices.filter((d) => d.status === 'pending');
  const hotspotDevices = devices.filter((d) => d.hotspotSuspect);
  const expiringSoonDevices = devices.filter((d) => {
    if (!d.expiresAt || !d.whitelisted) return false;
    const diffHours = (new Date(d.expiresAt).getTime() - Date.now()) / 3600_000;
    return diffHours > 0 && diffHours <= settings.expiryWarningHours;
  });

  const actionCount = pendingDevices.length + hotspotDevices.length + expiringSoonDevices.length;

  // Gauge SVG math
  const gaugeRadius = 60;
  const circumference = 2 * Math.PI * gaugeRadius;
  const authRatio = Math.min(1, limit.authorizedCount / Math.max(1, limit.globalMax));
  const strokeDashoffset = circumference * (1 - authRatio);

  const isTempOpen = Boolean(
    macFilter.temporaryOpenUntil && new Date(macFilter.temporaryOpenUntil).getTime() > Date.now(),
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Hero réseau sombre — compact sur mobile : jauge + statut côte à côte */}
      <section className="mg-hero-panel rounded-[20px] p-4 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 lg:items-center">
          {/* Left: Gauge + core network status */}
          <div className="lg:col-span-7 flex items-center gap-4 sm:gap-5 min-w-0">
            <div className="relative flex h-[92px] w-[92px] sm:h-[110px] sm:w-[110px] shrink-0 items-center justify-center">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 150 150" aria-hidden="true">
                <circle
                  cx="75"
                  cy="75"
                  r={gaugeRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="10"
                />
                <circle
                  cx="75"
                  cy="75"
                  r={gaugeRadius}
                  fill="none"
                  stroke={authRatio >= 1 ? '#f87171' : authRatio >= 0.85 ? '#fbbf24' : '#60a5fa'}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-all duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-display text-[24px] sm:text-[28px] font-bold leading-none tracking-tight text-white tabular-nums">
                  {limit.authorizedCount}
                  <span className="text-[14px] sm:text-[16px] font-medium text-[#9eb0cd]">/{limit.globalMax}</span>
                </span>
                <span className="mt-1 text-[10px] sm:text-[11px] font-medium text-[#b9c8e0]">autorisés</span>
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium text-[#9eb0cd] truncate">
                {router.model} · {router.provider}
              </div>
              <h2 className="mt-1 font-display text-[18px] sm:text-[23px] font-bold tracking-tight leading-tight text-white">
                {isTempOpen
                  ? 'Ouverture temporaire en cours'
                  : macFilter.enabled
                    ? 'Réseau protégé par liste blanche'
                    : 'Filtrage MAC actuellement désactivé'}
              </h2>
              <p className="mt-1.5 text-[13px] text-[#b9c8e0] leading-snug">
                {isTempOpen
                  ? 'Les nouveaux appareils peuvent se présenter pour validation dans l’écran Connecter.'
                  : `${connectedDevices.length} appareil${connectedDevices.length > 1 ? 's' : ''} actif${connectedDevices.length > 1 ? 's' : ''} sur ${ssids.length} bandes Wi-Fi · sync. ${formatRelativeTime(router.lastSync).toLowerCase()}`}
              </p>

              <div className="mt-3 flex gap-2 [&>button]:flex-1 sm:[&>button]:flex-none [&>button]:justify-center">
                <Button variant="hero" size="sm" onClick={() => onNavigate('connect')}>
                  Connecter un appareil
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Button>
                <button
                  type="button"
                  onClick={() => onNavigate('mac-filter')}
                  className="inline-flex h-9 items-center justify-center px-3 rounded-[8px] text-[13px] font-medium text-[#d8e3f4] border border-white/15 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Réglages du filtrage
                </button>
              </div>
            </div>
          </div>

          {/* Right: Compact SSID & session readout inside hero */}
          <div className="lg:col-span-5 flex flex-col gap-2 pt-3 lg:pt-0 border-t lg:border-t-0 lg:border-l border-white/10 lg:pl-6">
            <div className="grid grid-cols-2 gap-2">
              {ssids.map((s) => (
                <button
                  key={s.band}
                  type="button"
                  onClick={() => onNavigate('devices')}
                  className="rounded-[12px] bg-[#17233a] border border-[#253452] p-3 text-left hover:border-[#3d5584] transition-colors cursor-pointer min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#9eb0cd]">{s.band === '5G' ? '5 GHz' : '2,4 GHz'}</span>
                    <Wifi className="h-3.5 w-3.5 shrink-0 text-[#60a5fa]" aria-hidden="true" />
                  </div>
                  <div className="mt-1 font-mono text-[12.5px] font-semibold text-white truncate">{s.ssidName}</div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-[17px] font-bold text-white tabular-nums leading-none">
                      {s.used}
                      <span className="text-[12px] font-normal text-[#9eb0cd]">/{s.max}</span>
                    </span>
                    <span className="text-[11px] text-[#9eb0cd] tabular-nums whitespace-nowrap">{s.connectedCount} actifs</span>
                  </div>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3 rounded-[10px] px-1 pt-1 text-[11.5px]">
              <span className="text-[#9eb0cd] truncate">Passerelle {router.gateway}</span>
              <span className="font-mono text-[#d8e3f4] tabular-nums whitespace-nowrap">
                1 session · {router.latencyMs} ms
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Alertes « À traiter » — juste sous le héros : l'utile d'abord */}
      <section>
        <SectionHeader
          title="À traiter"
          subtitle={
            actionCount > 0
              ? `${actionCount} point${actionCount > 1 ? 's' : ''} demandant votre attention`
              : 'Tout est en ordre sur votre réseau Wi-Fi'
          }
          action={
            actionCount > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => onNavigate('devices')}>
                Voir tout
              </Button>
            ) : null
          }
        />

        {actionCount === 0 ? (
          <Card className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mg-ok-soft)] text-[var(--mg-ok)]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-[var(--mg-ink)]">Aucune action en attente</div>
              <div className="text-[13px] text-[var(--mg-ink-muted)]">
                Aucun appareil inconnu, aucune alerte de partage ni expiration imminente.
              </div>
            </div>
          </Card>
        ) : (
          <Card padded={false} className="divide-y divide-[var(--mg-border)]">
            {pendingDevices.map((d) => (
              <div key={`pending-${d.mac}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mg-warn-soft)] text-[var(--mg-warn)]">
                    <DeviceIcon category={d.category} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="text-[14px] font-semibold text-[var(--mg-ink)] truncate">{d.name}</span>
                      <StatusText tone="warn">En attente</StatusText>
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)] font-mono truncate">
                      {d.mac} · {d.ssidName}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button size="sm" variant="primary" onClick={() => onAuthorize(d.mac, '24h', d.ssid)}>
                    Autoriser 24 h
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => onAuthorize(d.mac, 'permanent', d.ssid)}>
                    Permanent
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => onBlock(d.mac)}>
                    Refuser
                  </Button>
                </div>
              </div>
            ))}

            {hotspotDevices.map((d) => (
              <div key={`hotspot-${d.mac}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onSelectDevice(d)}
                  className="flex items-start gap-3 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mg-warn-soft)] text-[var(--mg-warn)]">
                    <ShieldAlert className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="text-[14px] font-semibold text-[var(--mg-ink)] truncate">{d.name}</span>
                      <StatusText tone="warn">Partage suspect</StatusText>
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)]">{d.hotspotReason}</div>
                  </div>
                </button>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button size="sm" variant="secondary" onClick={() => onDismissHotspot(d.mac)}>
                    Ignorer
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('monitoring')}>
                    Analyser
                  </Button>
                </div>
              </div>
            ))}

            {expiringSoonDevices.map((d) => (
              <div key={`exp-${d.mac}`} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onSelectDevice(d)}
                  className="flex items-start gap-3 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mg-surface-muted)] text-[var(--mg-ink-secondary)]">
                    <Clock className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="text-[14px] font-semibold text-[var(--mg-ink)] truncate">{d.name}</span>
                      <StatusText tone="neutral">Expire dans {formatDurationRemaining(d.expiresAt)}</StatusText>
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)] truncate">
                      {d.owner} · {d.ssidName} · Forfait {d.plan}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <Button size="sm" variant="secondary" onClick={() => onAuthorize(d.mac, '24h', d.ssid)}>
                    +24 h
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => onAuthorize(d.mac, '48h', d.ssid)}>
                    +48 h
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </section>

      {/* 4-column status tiles row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" aria-label="Tuiles d'état">
        <button
          type="button"
          onClick={() => onNavigate('devices')}
          className="mg-surface rounded-[12px] p-4 text-left hover:border-[var(--mg-border-strong)] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[var(--mg-ink-muted)]">Connectés</span>
            <Smartphone className="h-4 w-4 text-[var(--mg-ink-muted)]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-display text-[26px] font-bold text-[var(--mg-ink)] tabular-nums leading-none">
            {connectedDevices.length}
          </div>
          <div className="mt-1.5 text-[12.5px] text-[var(--mg-ink-muted)]">Actuellement sur le Wi-Fi</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('devices')}
          className="mg-surface rounded-[12px] p-4 text-left hover:border-[var(--mg-border-strong)] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[var(--mg-ink-muted)]">Autorisés</span>
            <ShieldCheck className="h-4 w-4 text-[var(--mg-ok)]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-display text-[26px] font-bold text-[var(--mg-ink)] tabular-nums leading-none">
            {limit.authorizedCount}
            <span className="text-[16px] font-medium text-[var(--mg-ink-muted)]">/{limit.globalMax}</span>
          </div>
          <div className="mt-1.5 text-[12.5px] text-[var(--mg-ink-muted)]">Liste blanche MacGuard</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('mac-filter')}
          className="mg-surface rounded-[12px] p-4 text-left hover:border-[var(--mg-border-strong)] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[var(--mg-ink-muted)]">Filtrage MAC</span>
            <ShieldCheck
              className={cn('h-4 w-4', macFilter.enabled ? 'text-[var(--mg-ok)]' : 'text-[var(--mg-warn)]')}
              aria-hidden="true"
            />
          </div>
          <div className="mt-2 font-display text-[20px] font-bold text-[var(--mg-ink)] leading-tight">
            {isTempOpen ? 'Ouvert' : macFilter.enabled ? 'Actif' : 'Désactivé'}
          </div>
          <div className="mt-1.5 text-[12.5px] text-[var(--mg-ink-muted)]">
            {macFilter.mode === 'whitelist' ? 'Liste blanche stricte' : 'Liste noire'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('monitoring')}
          className="mg-surface rounded-[12px] p-4 text-left hover:border-[var(--mg-border-strong)] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-[var(--mg-ink-muted)]">Partage suspect</span>
            <Activity
              className={cn('h-4 w-4', hotspotDevices.length > 0 ? 'text-[var(--mg-warn)]' : 'text-[var(--mg-ink-muted)]')}
              aria-hidden="true"
            />
          </div>
          <div className="mt-2 font-display text-[26px] font-bold text-[var(--mg-ink)] tabular-nums leading-none">
            {hotspotDevices.length}
          </div>
          <div className="mt-1.5 text-[12.5px] text-[var(--mg-ink-muted)]">
            {hotspotDevices.length > 0 ? 'À vérifier dans Surveillance' : 'Aucune anomalie'}
          </div>
        </button>
      </section>

      {/* Bottom 2-column split: SSID occupancy + Recent activity */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <div>
          <SectionHeader
            title="Occupation par réseau"
            subtitle="Plafond matériel Huawei HG8145V6 : 8 entrées par SSID"
            action={
              <Button variant="ghost" size="sm" onClick={() => onNavigate('devices')}>
                Appareils
              </Button>
            }
          />
          <Card className="divide-y divide-[var(--mg-border)]">
            {ssids.map((s) => (
              <SsidCapacityRow key={s.band} ssid={s} onClick={() => onNavigate('devices')} />
            ))}
          </Card>
        </div>

        <div>
          <SectionHeader
            title="Activité récente"
            subtitle="Derniers événements enregistrés"
            action={
              <Button variant="ghost" size="sm" onClick={() => onNavigate('history')}>
                Historique
              </Button>
            }
          />
          <Card padded={false} className="divide-y divide-[var(--mg-border)]">
            {history.slice(0, 4).map((evt) => (
              <div key={evt.id} className="px-4 py-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-[var(--mg-ink)] flex items-center gap-2">
                    {evt.severity === 'warn' || evt.severity === 'danger' ? (
                      <AlertTriangle
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          evt.severity === 'danger' ? 'text-[var(--mg-danger)]' : 'text-[var(--mg-warn)]',
                        )}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="truncate">{evt.title}</span>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)] line-clamp-1">{evt.detail}</div>
                </div>
                <span className="text-[12px] text-[var(--mg-ink-muted)] whitespace-nowrap shrink-0 tabular-nums">
                  {formatRelativeTime(evt.timestamp)}
                </span>
              </div>
            ))}
          </Card>
        </div>
      </section>
    </div>
  );
}
