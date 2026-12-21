import { useMemo, useState } from 'react';
import {
  Ban,
  ChevronRight,
  Clock,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  UserMinus,
  Wifi,
  X,
} from 'lucide-react';
import type { AccessPlan, MacDevice, MacGuardState, NavRoute, SsidBand } from '../types/macguard';
import { formatDurationRemaining, formatRelativeTime } from '../utils/format';
import {
  BackHeader,
  Button,
  Card,
  DeviceIcon,
  EmptyState,
  Input,
  SectionHeader,
  SsidCapacityRow,
  StatusText,
  VerticalOptionRow,
  cn,
} from '../components/ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

type DeviceTab = 'connected' | 'authorized' | 'expired' | 'blocked' | 'removed';

interface DevicesViewProps {
  state: MacGuardState;
  onSelectDevice: (device: MacDevice) => void;
  onAuthorize: (mac: string, plan: AccessPlan, ssid?: SsidBand) => void;
  onRemove: (mac: string) => void;
  onBlock: (mac: string) => void;
  onNavigate: (route: NavRoute) => void;
}

const TAB_META: Record<DeviceTab, { title: string; subtitle: string }> = {
  connected: { title: 'Connectés', subtitle: 'Appareils actuellement actifs sur le Wi-Fi' },
  authorized: { title: 'Autorisés', subtitle: 'Appareils inscrits dans la liste blanche' },
  expired: { title: 'Expirés', subtitle: 'Forfaits 24 h / 48 h arrivés à échéance' },
  blocked: { title: 'Bloqués', subtitle: 'Appareils refusés définitivement' },
  removed: { title: 'Retirés', subtitle: 'Retirés de la liste blanche, prêts à réautoriser' },
};

export function DevicesView({
  state,
  onSelectDevice,
  onAuthorize,
  onRemove,
  onBlock,
  onNavigate,
}: DevicesViewProps) {
  const [selectedTab, setSelectedTab] = useState<DeviceTab | null>(null);
  const [query, setQuery] = useState('');
  const [bandFilter, setBandFilter] = useState<'all' | SsidBand>('all');

  // Retour Android : revenir au menu des catégories (même action que « Catégories d'appareils »).
  useBackHandler(Boolean(selectedTab), BACK_PRIORITY.subview, () => {
    setSelectedTab(null);
    setBandFilter('all');
    return true;
  });

  const counts = useMemo(
    () => ({
      connected: state.devices.filter((d) => d.connected).length,
      authorized: state.devices.filter((d) => d.whitelisted && d.status !== 'removed' && d.status !== 'blocked').length,
      expired: state.devices.filter((d) => d.status === 'expired').length,
      blocked: state.devices.filter((d) => d.status === 'blocked').length,
      removed: state.devices.filter((d) => d.status === 'removed').length,
    }),
    [state.devices],
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.devices.filter((d) => {
      if (selectedTab) {
        const matchTab =
          selectedTab === 'connected'
            ? d.connected
            : selectedTab === 'authorized'
              ? d.whitelisted && d.status !== 'removed' && d.status !== 'blocked'
              : d.status === selectedTab;
        if (!matchTab) return false;
      }
      if (bandFilter !== 'all' && d.ssid !== bandFilter) return false;
      if (!q) return Boolean(selectedTab);
      return (
        d.name.toLowerCase().includes(q) ||
        d.owner.toLowerCase().includes(q) ||
        d.mac.toLowerCase().includes(q) ||
        d.vendor.toLowerCase().includes(q) ||
        (d.ip ?? '').toLowerCase().includes(q)
      );
    });
  }, [state.devices, selectedTab, query, bandFilter]);

  const showDeviceList = Boolean(selectedTab) || query.trim().length > 0;

  return (
    <div className="max-w-3xl space-y-6">
      {selectedTab ? (
        <BackHeader
          label="Catégories d’appareils"
          title={TAB_META[selectedTab].title}
          subtitle={`${TAB_META[selectedTab].subtitle} (${counts[selectedTab]})`}
          onBack={() => {
            setSelectedTab(null);
            setBandFilter('all');
          }}
        />
      ) : null}

      {/* Recherche d'abord */}
      <div className="space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--mg-ink-muted)]"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher par nom, propriétaire, MAC ou IP…"
            className="pl-9 pr-9"
            aria-label="Rechercher un appareil"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Effacer la recherche"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-muted)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {showDeviceList ? (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
            <span className="text-[12.5px] font-medium text-[var(--mg-ink-muted)]">Bande Wi-Fi :</span>
            <div className="grid grid-cols-3 gap-1 rounded-[10px] border border-[var(--mg-border)] bg-[var(--mg-surface-muted)] p-1 sm:w-auto">
              {(
                [
                  { id: 'all', label: 'Toutes' },
                  { id: '2.4G', label: '2,4 GHz' },
                  { id: '5G', label: '5 GHz' },
                ] as const
              ).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBandFilter(b.id)}
                  className={cn(
                    'h-8 px-3 rounded-[7px] text-[13px] font-medium whitespace-nowrap transition-colors cursor-pointer',
                    bandFilter === b.id
                      ? 'bg-[var(--mg-surface)] text-[var(--mg-ink)] shadow-xs'
                      : 'text-[var(--mg-ink-secondary)] hover:text-[var(--mg-ink)]',
                  )}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* Menu vertical des catégories (aucun scroll horizontal) */}
      {!showDeviceList ? (
        <>
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            <VerticalOptionRow
              icon={<Wifi className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Connectés"
              subtitle="Actifs sur le Wi-Fi en ce moment"
              meta={counts.connected}
              tone="ok"
              onClick={() => setSelectedTab('connected')}
            />
            <VerticalOptionRow
              icon={<ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Autorisés"
              subtitle="Enregistrés dans la liste blanche"
              meta={counts.authorized}
              tone="primary"
              onClick={() => setSelectedTab('authorized')}
            />
            <VerticalOptionRow
              icon={<Clock className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Expirés"
              subtitle="Forfaits temporaires arrivés à terme"
              meta={counts.expired}
              tone={counts.expired > 0 ? 'warn' : 'neutral'}
              onClick={() => setSelectedTab('expired')}
            />
            <VerticalOptionRow
              icon={<Ban className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Bloqués"
              subtitle="Accès refusé définitivement"
              meta={counts.blocked}
              tone={counts.blocked > 0 ? 'danger' : 'neutral'}
              onClick={() => setSelectedTab('blocked')}
            />
            <VerticalOptionRow
              icon={<UserMinus className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Retirés"
              subtitle="Conservés localement pour réautorisation"
              meta={counts.removed}
              onClick={() => setSelectedTab('removed')}
            />
          </Card>

          <section>
            <SectionHeader
              title="Occupation par réseau"
              subtitle="Plafond matériel de 8 entrées par SSID sur la box Celtis"
            />
            <Card className="divide-y divide-[var(--mg-border)]">
              {state.ssids.map((s) => (
                <SsidCapacityRow key={s.band} ssid={s} />
              ))}
            </Card>
          </section>
        </>
      ) : (
        <section className="animate-mg-fade">
          {searchResults.length === 0 ? (
            <EmptyState
              icon={<Smartphone className="h-5 w-5" />}
              title="Aucun appareil trouvé"
              description={
                query
                  ? 'Essayez un autre mot-clé ou changez le filtre de bande.'
                  : 'Aucun équipement ne correspond actuellement à cette catégorie.'
              }
              action={
                query ? (
                  <Button size="sm" variant="secondary" onClick={() => { setQuery(''); setBandFilter('all'); }}>
                    Réinitialiser la recherche
                  </Button>
                ) : (
                  <Button size="sm" variant="primary" onClick={() => onNavigate('connect')}>
                    Connecter un appareil
                  </Button>
                )
              }
            />
          ) : (
            <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
              {searchResults.map((d) => {
                const isInactive = d.status === 'removed' || d.status === 'expired' || d.status === 'blocked';
                return (
                  <div key={d.mac} className="px-4 sm:px-5 py-4 space-y-3 hover:bg-[var(--mg-surface-muted)]/50 transition-colors">
                    <button
                      type="button"
                      onClick={() => onSelectDevice(d)}
                      className="flex w-full items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
                      <div
                        className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]',
                          d.connected
                            ? 'bg-[var(--mg-primary-soft)] text-[var(--mg-primary-text)]'
                            : 'bg-[var(--mg-surface-muted)] text-[var(--mg-ink-muted)]',
                        )}
                      >
                        <DeviceIcon category={d.category} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="text-[14.5px] font-semibold text-[var(--mg-ink)] truncate">{d.name}</span>
                          {d.hotspotSuspect ? <StatusText tone="warn">Partage suspect</StatusText> : null}
                        </div>
                        <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)] truncate">
                          {d.owner} · <span className="font-mono">{d.mac}</span>
                        </div>
                        <div className="mt-0.5 text-[12px] text-[var(--mg-ink-muted)] tabular-nums">
                          <span className="font-mono">{d.ssidName}</span> ·{' '}
                          {d.expiresAt
                            ? `Fin : ${formatDurationRemaining(d.expiresAt)}`
                            : d.status === 'removed'
                              ? 'Retiré'
                              : d.status === 'blocked'
                                ? 'Bloqué'
                                : 'Permanent'}{' '}
                          · {d.ip ?? formatRelativeTime(d.lastSeen)}
                        </div>
                      </div>
                      <ChevronRight className="h-4.5 w-4.5 text-[var(--mg-ink-muted)] shrink-0" aria-hidden="true" />
                    </button>

                    <div className="flex flex-wrap items-center gap-2 pl-[52px]">
                      {isInactive ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => onAuthorize(d.mac, d.status === 'expired' ? '24h' : 'permanent', d.ssid)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Réautoriser
                        </Button>
                      ) : (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => onRemove(d.mac)}>
                            <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                            Retirer
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => onBlock(d.mac)}>
                            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            Bloquer
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </section>
      )}
    </div>
  );
}
