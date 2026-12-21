import { useState } from 'react';
import { RefreshCw, Router, ShieldCheck, Wifi } from 'lucide-react';
import type { MacFilterConfig, MacGuardState, NavRoute } from '../types/macguard';
import { formatRelativeTime, formatUptime } from '../utils/format';
import {
  BackHeader,
  Button,
  Card,
  SsidCapacityRow,
  StatusText,
  Switch,
  VerticalOptionRow,
  cn,
} from '../components/ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

type FilterSection = 'policy' | 'capacity' | 'box';

interface MacFilterViewProps {
  state: MacGuardState;
  onUpdateMacFilter: (patch: Partial<MacFilterConfig>) => void;
  onRefresh: () => void;
  refreshing: boolean;
  onNavigate: (route: NavRoute) => void;
}

export function MacFilterView({
  state,
  onUpdateMacFilter,
  onRefresh,
  refreshing,
  onNavigate,
}: MacFilterViewProps) {
  const [section, setSection] = useState<FilterSection | null>(null);

  // Retour Android : revenir au menu du filtrage MAC.
  useBackHandler(section !== null, BACK_PRIORITY.subview, () => {
    setSection(null);
    return true;
  });
  const { macFilter, router, ssids } = state;

  const isTempOpen = Boolean(
    macFilter.temporaryOpenUntil && new Date(macFilter.temporaryOpenUntil).getTime() > Date.now(),
  );

  const totalUsed = ssids.reduce((sum, s) => sum + s.used, 0);
  const totalMax = ssids.reduce((sum, s) => sum + s.max, 0);

  if (!section) {
    return (
      <div className="max-w-3xl space-y-5">
        <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
          <VerticalOptionRow
            icon={<ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Activation & mode de filtrage"
            subtitle={
              isTempOpen
                ? 'Ouverture temporaire en cours'
                : macFilter.enabled
                  ? `Actif · ${macFilter.mode === 'whitelist' ? 'Liste blanche' : 'Liste noire'}`
                  : 'Désactivé — réseau ouvert'
            }
            meta={macFilter.enabled && !isTempOpen ? 'Actif' : 'Attention'}
            tone={macFilter.enabled && !isTempOpen ? 'ok' : 'warn'}
            onClick={() => setSection('policy')}
          />
          <VerticalOptionRow
            icon={<Wifi className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Entrées sur la box par réseau"
            subtitle="Occupation 2,4 GHz et 5 GHz (plafond 8 par SSID)"
            meta={`${totalUsed}/${totalMax}`}
            tone="primary"
            onClick={() => setSection('capacity')}
          />
          <VerticalOptionRow
            icon={<Router className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Informations de la box"
            subtitle={`${router.model} · ${router.provider} · ${router.gateway}`}
            meta={`${router.latencyMs} ms`}
            onClick={() => setSection('box')}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5 animate-mg-fade">
      {section === 'policy' ? (
        <>
          <BackHeader
            label="Filtrage MAC"
            title="Activation & mode de filtrage"
            subtitle="Contrôlez qui peut rejoindre le Wi-Fi de la box"
            onBack={() => setSection(null)}
            action={
              <Button variant="secondary" size="sm" onClick={onRefresh} loading={refreshing}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Synchroniser
              </Button>
            }
          />
          <Card className="space-y-5">
            <Switch
              checked={macFilter.enabled}
              onChange={(enabled) => onUpdateMacFilter({ enabled })}
              label="Activer le filtrage par adresse MAC"
              description="Désactiver le filtrage laisse le Wi-Fi ouvert à toute personne connaissant la clé WPA."
            />

            {!macFilter.enabled ? (
              <div className="rounded-[10px] border border-[var(--mg-warn)]/35 bg-[var(--mg-warn-soft)] px-4 py-3 text-[13px] text-[var(--mg-ink)]">
                Attention : votre réseau {router.provider} accepte actuellement tout nouvel appareil sans validation préalable.
              </div>
            ) : null}

            <div className="pt-4 border-t border-[var(--mg-border)] space-y-2.5">
              <div className="text-[13.5px] font-medium text-[var(--mg-ink)]">Mode de filtrage</div>
              <button
                type="button"
                onClick={() => onUpdateMacFilter({ mode: 'whitelist' })}
                className={cn(
                  'w-full rounded-[12px] border p-4 text-left transition-colors cursor-pointer',
                  macFilter.mode === 'whitelist'
                    ? 'border-[var(--mg-primary)] bg-[var(--mg-primary-soft)]'
                    : 'border-[var(--mg-border)] bg-[var(--mg-surface)] hover:bg-[var(--mg-surface-muted)]',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[var(--mg-ink)]">Liste blanche</span>
                  <StatusText tone={macFilter.mode === 'whitelist' ? 'ok' : 'neutral'}>Recommandé</StatusText>
                </div>
                <p className="mt-1 text-[12.5px] text-[var(--mg-ink-muted)] leading-snug">
                  Seules les adresses MAC enregistrées peuvent se connecter.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onUpdateMacFilter({ mode: 'blacklist' })}
                className={cn(
                  'w-full rounded-[12px] border p-4 text-left transition-colors cursor-pointer',
                  macFilter.mode === 'blacklist'
                    ? 'border-[var(--mg-primary)] bg-[var(--mg-primary-soft)]'
                    : 'border-[var(--mg-border)] bg-[var(--mg-surface)] hover:bg-[var(--mg-surface-muted)]',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold text-[var(--mg-ink)]">Liste noire</span>
                </div>
                <p className="mt-1 text-[12.5px] text-[var(--mg-ink-muted)] leading-snug">
                  Refuse uniquement les adresses MAC explicitement bannies.
                </p>
              </button>
            </div>

            <div className="pt-3 border-t border-[var(--mg-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12.5px] text-[var(--mg-ink-muted)]">
              <span>Dernière application : {formatRelativeTime(macFilter.lastApplied)}</span>
              <button
                type="button"
                onClick={() => onNavigate('connect')}
                className="font-medium text-[var(--mg-primary-text)] hover:underline cursor-pointer text-left"
              >
                Ouvrir temporairement pour détecter un appareil →
              </button>
            </div>
          </Card>
        </>
      ) : null}

      {section === 'capacity' ? (
        <>
          <BackHeader
            label="Filtrage MAC"
            title="Entrées sur la box par réseau"
            subtitle="La box Huawei HG8145V6 accepte 8 adresses MAC maximum par SSID"
            onBack={() => setSection(null)}
          />
          <Card className="divide-y divide-[var(--mg-border)]">
            {ssids.map((s) => (
              <SsidCapacityRow key={s.band} ssid={s} onClick={() => onNavigate('devices')} />
            ))}
          </Card>
        </>
      ) : null}

      {section === 'box' ? (
        <>
          <BackHeader
            label="Filtrage MAC"
            title="Informations de la box"
            subtitle={`${router.model} « ${router.provider} »`}
            onBack={() => setSection(null)}
          />
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden text-[13.5px]">
            {[
              { label: 'Modèle & opérateur', value: `${router.model} « ${router.provider} »`, mono: false },
              { label: 'Passerelle locale', value: router.gateway, mono: true },
              { label: 'Adresse WAN', value: router.wanIp, mono: true },
              { label: 'Firmware', value: router.firmware, mono: true },
              { label: 'Temps de fonctionnement', value: formatUptime(router.uptimeSeconds), mono: false },
              { label: 'Contrainte de session', value: '1 session admin unique', mono: false },
              {
                label: 'Mode d’exécution',
                value: router.sessionMode === 'standalone' ? 'Android autonome (localStorage)' : 'Relais PC Python',
                mono: false,
              },
              { label: 'Latence routeur', value: `${router.latencyMs} ms`, mono: true },
              { label: 'Numéro de série', value: router.serial, mono: true },
            ].map((row) => (
              <div key={row.label} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="text-[var(--mg-ink-muted)]">{row.label}</span>
                <span className={cn('font-medium text-[var(--mg-ink)]', row.mono && 'font-mono')}>{row.value}</span>
              </div>
            ))}
          </Card>
        </>
      ) : null}
    </div>
  );
}
