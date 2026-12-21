import { useState } from 'react';
import { Activity, AlertTriangle, BarChart3, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import type { MacDevice, MacGuardState } from '../types/macguard';
import { formatBytes } from '../utils/format';
import {
  BackHeader,
  Button,
  Card,
  DeviceIcon,
  StatusText,
  VerticalOptionRow,
  cn,
} from '../components/ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

type MonitoringSection = 'hotspot' | 'traffic' | 'technical';

interface MonitoringViewProps {
  state: MacGuardState;
  onSelectDevice: (device: MacDevice) => void;
  onDismissHotspot: (mac: string) => void;
  onRemove: (mac: string) => void;
  onOpenDiagnostic: () => void;
}

export function MonitoringView({
  state,
  onSelectDevice,
  onDismissHotspot,
  onRemove,
  onOpenDiagnostic,
}: MonitoringViewProps) {
  const [section, setSection] = useState<MonitoringSection | null>(null);

  // Retour Android : revenir au menu de surveillance.
  useBackHandler(section !== null, BACK_PRIORITY.subview, () => {
    setSection(null);
    return true;
  });
  const { tethering, devices } = state;

  const suspects = devices.filter((d) => d.hotspotSuspect).sort((a, b) => b.hotspotScore - a.hotspotScore);
  const byTraffic = [...devices]
    .filter((d) => d.rxBytes + d.txBytes > 0)
    .sort((a, b) => b.rxBytes + b.txBytes - (a.rxBytes + a.txBytes))
    .slice(0, 10);
  const maxTotal = Math.max(1, ...byTraffic.map((d) => d.rxBytes + d.txBytes));
  const totalBytes = byTraffic.reduce((s, d) => s + d.rxBytes + d.txBytes, 0);

  if (!section) {
    return (
      <div className="max-w-3xl space-y-5">
        {!tethering.trafficSourceAvailable ? (
          <div className="rounded-[12px] border border-[var(--mg-warn)]/40 bg-[var(--mg-warn-soft)] p-4 space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-[var(--mg-warn)] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-[14px] font-semibold text-[var(--mg-ink)]">
                  Source de trafic temporairement indisponible
                </div>
                <p className="mt-0.5 text-[13px] text-[var(--mg-ink-secondary)]">
                  Les compteurs RX/TX et la détection TTL ne remontent pas depuis la box Celtis.
                </p>
              </div>
            </div>
            <div className="pl-8">
              <Button size="sm" variant="secondary" onClick={onOpenDiagnostic}>
                Voir le diagnostic
              </Button>
            </div>
          </div>
        ) : null}

        <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
          <VerticalOptionRow
            icon={<ShieldAlert className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Partage de connexion suspect"
            subtitle="Appareils susceptibles de redistribuer votre Wi-Fi"
            meta={suspects.length}
            tone={suspects.length > 0 ? 'warn' : 'ok'}
            onClick={() => setSection('hotspot')}
          />
          <VerticalOptionRow
            icon={<BarChart3 className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Consommations par appareil"
            subtitle="Cumul téléchargement (RX) et envoi (TX)"
            meta={formatBytes(totalBytes)}
            tone="primary"
            onClick={() => setSection('traffic')}
          />
          <VerticalOptionRow
            icon={<Wrench className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Détails techniques"
            subtitle="Seuils TTL, connexions simultanées et source LAN"
            onClick={() => setSection('technical')}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5 animate-mg-fade">
      {section === 'hotspot' ? (
        <>
          <BackHeader
            label="Surveillance"
            title="Partage de connexion suspect"
            subtitle="Analyse des TTL anormaux et des pics de connexions"
            onBack={() => setSection(null)}
          />
          {suspects.length === 0 ? (
            <Card className="flex items-center gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mg-ok-soft)] text-[var(--mg-ok)]">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[14px] font-semibold text-[var(--mg-ink)]">Aucun partage détecté</div>
                <p className="text-[13px] text-[var(--mg-ink-muted)]">
                  Les valeurs observées restent dans les seuils normaux.
                </p>
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {suspects.map((d) => (
                <Card key={d.mac} className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mg-warn-soft)] text-[var(--mg-warn)]">
                        <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectDevice(d)}
                          className="text-[14.5px] font-semibold text-[var(--mg-ink)] hover:underline truncate block cursor-pointer"
                        >
                          {d.name}
                        </button>
                        <div className="text-[12.5px] text-[var(--mg-ink-muted)] font-mono truncate">
                          {d.owner} · {d.ssidName}
                        </div>
                      </div>
                    </div>
                    <StatusText tone="warn">Suspect</StatusText>
                  </div>

                  <p className="text-[13px] text-[var(--mg-ink-secondary)] leading-relaxed">{d.hotspotReason}</p>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-[var(--mg-ink-muted)] tabular-nums">
                    <span>TTL : <strong className="text-[var(--mg-ink)] font-mono">{d.ttlObserved ?? '—'}</strong></span>
                    <span>Connexions : <strong className="text-[var(--mg-ink)] font-mono">{d.activeConnections}</strong></span>
                    <span>Envoi : <strong className="text-[var(--mg-ink)] font-mono">{formatBytes(d.txBytes)}</strong></span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--mg-border)]">
                    <Button size="sm" variant="secondary" onClick={() => onSelectDevice(d)}>
                      Détails
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onDismissHotspot(d.mac)}>
                      Ignorer
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => onRemove(d.mac)}>
                      Retirer l’accès
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      ) : null}

      {section === 'traffic' ? (
        <>
          <BackHeader
            label="Surveillance"
            title="Consommations par appareil"
            subtitle="Cumul téléchargement (RX) et envoi (TX) sur la session"
            onBack={() => setSection(null)}
          />
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            {byTraffic.map((d) => {
              const total = d.rxBytes + d.txBytes;
              const pct = Math.max(2, Math.round((total / maxTotal) * 100));
              return (
                <button
                  key={d.mac}
                  type="button"
                  onClick={() => onSelectDevice(d)}
                  className="w-full px-4 sm:px-5 py-3.5 text-left hover:bg-[var(--mg-surface-muted)]/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--mg-surface-muted)] text-[var(--mg-ink-secondary)]">
                        <DeviceIcon category={d.category} className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-[var(--mg-ink)] truncate">{d.name}</div>
                        <div className="text-[12px] text-[var(--mg-ink-muted)] truncate">
                          {d.ssidName} · ↓ {formatBytes(d.rxBytes)} · ↑ {formatBytes(d.txBytes)}
                        </div>
                      </div>
                    </div>
                    <div className="font-mono text-[13.5px] font-semibold text-[var(--mg-ink)] tabular-nums shrink-0">
                      {formatBytes(total)}
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-[var(--mg-surface-muted)] overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-300',
                        d.hotspotSuspect ? 'bg-[var(--mg-warn)]' : 'bg-[var(--mg-primary)]',
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </Card>
        </>
      ) : null}

      {section === 'technical' ? (
        <>
          <BackHeader
            label="Surveillance"
            title="Détails techniques"
            subtitle="Paramètres d’analyse du partage de connexion"
            onBack={() => setSection(null)}
            action={
              <Button size="sm" variant="secondary" onClick={onOpenDiagnostic}>
                <Activity className="h-4 w-4" aria-hidden="true" />
                Voir le diagnostic
              </Button>
            }
          />
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden text-[13.5px]">
            <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-[var(--mg-ink-muted)]">Source de trafic</span>
              <span className="font-medium text-[var(--mg-ink)]">{tethering.trafficSourceName}</span>
            </div>
            <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-[var(--mg-ink-muted)]">État de la source</span>
              <StatusText tone={tethering.trafficSourceAvailable ? 'ok' : 'warn'}>
                {tethering.trafficSourceAvailable ? 'Active' : 'Indisponible'}
              </StatusText>
            </div>
            <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-[var(--mg-ink-muted)]">Seuil TTL suspect</span>
              <span className="font-mono font-medium text-[var(--mg-ink)]">≤ {tethering.ttlThreshold}</span>
            </div>
            <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-[var(--mg-ink-muted)]">Seuil connexions simultanées</span>
              <span className="font-mono font-medium text-[var(--mg-ink)]">≥ {tethering.connectionSpikeThreshold}</span>
            </div>
            <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <span className="text-[var(--mg-ink-muted)]">Sensibilité</span>
              <span className="font-medium text-[var(--mg-ink)]">
                {tethering.sensitivity === 'low' ? 'Faible' : tethering.sensitivity === 'strict' ? 'Stricte' : 'Normale'}
              </span>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
