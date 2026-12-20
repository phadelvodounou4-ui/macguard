import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Clock,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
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
  const closed = items.filter((d) => CLOSED_STATUSES.has(d.status));
  const upcoming = [...data.expirations]
    .filter((e) => !e.expired && !e.consumed)
    .sort((a, b) => a.expires_at.localeCompare(b.expires_at))
    .slice(0, 4);

  const maxLimit = Math.max(1, data.limit.value);
  const fillPct = Math.min(100, Math.round((stats.used / maxLimit) * 100));
  const over = stats.used > maxLimit;

  const featureCards: Array<{
    view: ViewId;
    title: string;
    desc: string;
    image: string;
    alt: string;
  }> = [
    {
      view: 'decouverte',
      title: 'Connecter un appareil',
      desc: 'Ouvrez le Wi-Fi temporairement pour appairer et valider un nouvel équipement.',
      image: '/src/assets/images/card_discovery_3d_1797724087232.jpg',
      alt: 'Smartphone et ordinateur portable connectés par ondes Wi-Fi en rendu 3D',
    },
    {
      view: 'filtrage',
      title: 'Filtrage MAC',
      desc: 'Contrôlez la liste blanche et l’occupation des deux bandes 2,4 GHz et 5 GHz.',
      image: '/src/assets/images/card_shield_3d_1797724086887.jpg',
      alt: 'Bouclier hexagonal de sécurité réseau en verre dépoli et aluminium brossé',
    },
    {
      view: 'programmations',
      title: 'Programmations',
      desc: 'Fixez une coupure automatique ou activez un forfait de 24 h valable 48 h.',
      image: '/src/assets/images/card_schedule_3d_1797724085644.jpg',
      alt: 'Cadran de programmation en aluminium brossé et indicateurs indigo en 3D',
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Hero 3D sculptural */}
      <section className="mg-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch border-[var(--mg-accent-border)]">
        <div className="lg:col-span-6 p-5 sm:p-8 flex flex-col justify-center gap-3 sm:gap-4 bg-[linear-gradient(180deg,rgba(238,242,255,0.75),rgba(255,255,255,0.95))]">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 w-fit px-2.5 py-1 rounded-full bg-[var(--mg-accent-soft)] border border-[var(--mg-accent-border)] text-[12px] font-bold text-[var(--mg-accent)]">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--mg-accent)]" aria-hidden="true" />
              Votre Wi-Fi, en toute simplicité
            </span>
            <h2 className="mg-display text-[1.6rem] sm:text-[1.875rem]">
              Votre réseau Wi-Fi sous contrôle
            </h2>
            <p className="text-[14px] sm:text-[14.5px] leading-[1.6] text-[var(--mg-ink-secondary)] max-w-lg">
              Pilotez les appareils autorisés sur votre box Celtis, suivez les connexions actives et planifiez des accès temporaires en toute simplicité.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button variant="primary" size="md" onClick={openAdd}>
              <Plus className="w-4 h-4" />
              <span>Ajouter un appareil</span>
            </Button>
            <Button variant="secondary" size="md" onClick={() => navigate('decouverte')}>
              <span>Connecter un appareil</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button variant="ghost" size="md" onClick={() => navigate('guide')}>
              <BookOpen className="w-4 h-4" />
              <span>Mode d’emploi</span>
            </Button>
          </div>
        </div>
        <div className="relative lg:col-span-6 min-h-[180px] sm:min-h-[220px] lg:min-h-[270px] bg-gradient-to-br from-[#EDF2FA] to-[#E2EAF6] overflow-hidden">
          <img
            src="/src/assets/images/hero_router_3d_1797724086972.jpg"
            alt="Routeur Wi-Fi blanc et aluminium brossé protégé par un bouclier en verre indigo"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center lg:h-full mg-studio-img"
          />
          <div
            aria-hidden="true"
            className="hidden lg:block absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-[var(--mg-surface)] to-transparent"
          />
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard
          label="Appareils autorisés"
          value={String(stats.used)}
          note={`sur ${data.limit.value} maximum`}
          tone="success"
          actionLabel="Gérer"
          onAction={() => navigate('autorises')}
        />
        <KpiCard
          label="Connectés maintenant"
          value={String(online.length)}
          note={online.length > 0 ? 'actifs sur le Wi-Fi' : 'aucun appareil actif'}
          tone="info"
          actionLabel="Voir"
          onAction={() => navigate('connectes')}
        />
        <KpiCard
          label="En attente"
          value={String(pending.length)}
          note={pending.length > 0 ? 'décision requise' : 'tout est à jour'}
          tone={pending.length > 0 ? 'warning' : 'neutral'}
          actionLabel={pending.length > 0 ? 'Examiner' : 'Connecter'}
          onAction={() => navigate('decouverte')}
        />
        <KpiCard
          label="Bloqués ou retirés"
          value={String(closed.length)}
          note="appareils écartés"
          tone={closed.length > 0 ? 'danger' : 'neutral'}
          actionLabel="Consulter"
          onAction={() => navigate('autorises')}
        />
      </div>

      {pending.length > 0 && (
        <InlineAlert
          tone="warning"
          title="Action recommandée :"
          action={
            <Button variant="primary" size="sm" onClick={() => navigate('decouverte')}>
              <span>Examiner</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          }
        >
          {pending.length} nouvel{pending.length > 1 ? 's' : ''} appareil{pending.length > 1 ? 's' : ''} attend
          {pending.length > 1 ? 'ent' : ''} votre accord pour accéder au Wi-Fi.
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-6 items-start">
        {/* Colonne principale : accès rapides et activité */}
        <div className="xl:col-span-2 space-y-6 min-w-0">
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="mg-heading-md">Accès rapides</h3>
              <span className="text-[13px] font-medium text-[var(--mg-ink-secondary)]">
                Outils de gestion fréquents
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
              {featureCards.map((card) => (
                <button
                  key={card.view}
                  type="button"
                  onClick={() => navigate(card.view)}
                  className="mg-card-3d group overflow-hidden text-left flex flex-col cursor-pointer"
                >
                  <div className="aspect-[4/3] w-full bg-[var(--mg-surface-subtle)] overflow-hidden border-b border-[var(--mg-border)]">
                    <img
                      src={card.image}
                      alt={card.alt}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03] mg-studio-img"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <span className="inline-flex mb-2 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] border border-[var(--mg-accent-border)]">Action</span>
                      <h4 className="mg-heading-md group-hover:text-[var(--mg-accent)] transition-colors">
                        {card.title}
                      </h4>
                      <p className="mg-body-secondary mt-1">{card.desc}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--mg-accent)] mt-1">
                      <span>Ouvrir</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <Card
            title="Activité récente"
            subtitle="Dernières décisions et détections enregistrées"
            actions={
              <Button variant="ghost" size="sm" onClick={() => navigate('historique')}>
                Tout voir
              </Button>
            }
          >
            {data.events.length > 0 ? (
              <div>
                {data.events.slice(0, 6).map((event) => (
                  <EventRow key={event.id} event={event} ssids={data.router.ssids} />
                ))}
              </div>
            ) : (
              <EmptyState
                title="Aucune activité"
                text="Les autorisations, refus et détections apparaîtront ici."
              />
            )}
          </Card>
        </div>

        {/* Colonne latérale : état & capacité réunis + prochaines fins d'accès */}
        <div className="space-y-6 min-w-0">
          <Card
            title="Box Celtis et capacité"
            subtitle="État de synchronisation et places utilisées"
            actions={
              <Button variant="ghost" size="sm" onClick={() => navigate('routeur')}>
                Détails
              </Button>
            }
          >
            <KeyValueGrid
              rows={[
                {
                  label: 'Session',
                  value: data.router.connected ? (
                    <SemanticText tone="success">Ouverte</SemanticText>
                  ) : (
                    <SemanticText tone="danger">Fermée</SemanticText>
                  ),
                },
                {
                  label: 'Filtrage MAC',
                  value: data.router.filter.enabled ? (
                    <SemanticText tone="success">Actif</SemanticText>
                  ) : (
                    <SemanticText tone="warning">Inactif</SemanticText>
                  ),
                },
                {
                  label: 'Politique',
                  value: data.router.filter.policy === 'whitelist' ? 'Liste blanche' : 'Liste noire',
                },
                {
                  label: 'Surveillance',
                  value: data.monitor.enabled ? `Toutes les ${data.monitor.interval} s` : 'Suspendue',
                },
              ]}
            />

            <div className="mt-5 pt-4 border-t border-[var(--mg-border)]">
              <div className="flex items-baseline justify-between gap-4 mb-2">
                <span className="text-[13px] font-semibold text-[var(--mg-ink-secondary)]">
                  Capacité utilisée
                </span>
                <span className="text-[14px] font-bold text-[var(--mg-ink)] mg-tabular">
                  {stats.used} / {data.limit.value}
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={maxLimit}
                aria-valuenow={stats.used}
                aria-label="Places autorisées utilisées"
                className="h-2.5 rounded-full bg-[var(--mg-surface-subtle)] overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    over ? 'bg-[var(--mg-danger)]' : 'bg-[var(--mg-accent)]'
                  }`}
                  style={{ width: `${fillPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 mt-2 text-[12.5px] font-medium text-[var(--mg-ink-secondary)]">
                <span>Max. {data.limit.router_max_per_ssid} / bande Wi-Fi</span>
                <span className="mg-tabular font-semibold">{fillPct} %</span>
              </div>
            </div>
          </Card>

          <Card
            title="Prochaines fins d'accès"
            subtitle="Coupures automatiques à venir"
            actions={
              <Button variant="ghost" size="sm" onClick={() => navigate('programmations')}>
                Gérer
              </Button>
            }
          >
            {upcoming.length > 0 ? (
              <ul className="divide-y divide-[var(--mg-border)]">
                {upcoming.map((exp) => (
                  <li key={`${exp.mac}-${exp.ssid}`} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                    <span className="inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-control)] bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] shrink-0 mt-0.5">
                      <Clock className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-semibold text-[var(--mg-ink)] truncate">
                        {exp.name || exp.mac}
                      </p>
                      <p className="text-[12.5px] text-[var(--mg-ink-secondary)] mt-0.5">
                        {ssidName(data.router.ssids, exp.ssid)} · {exp.forfait ? 'Forfait · ' : ''}
                        <span className="mg-tabular font-semibold">{remaining(exp.remaining_seconds)}</span>
                      </p>
                    </div>
                    <span className="text-[12px] font-medium text-[var(--mg-ink-muted)] whitespace-nowrap mg-tabular mt-0.5">
                      {formatDateTime(exp.expires_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mg-body-secondary">Aucune coupure programmée pour l'instant.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 2. Appareils connectés */
export function ConnectedView({ data, navigate, onCopyMac, deviceHandlers }: ViewProps) {
  const [query, setQuery] = useState('');
  const items = buildDeviceItems(data);
  const rows = filterItems(
    items,
    query,
    (item) => (item.status === 'allowed' || item.status === 'pending') && item.online,
  );
  const hasTraffic = Object.keys(data.traffic).length > 0;

  return (
    <div className="space-y-5">
      <ViewHead
        title="Appareils connectés"
        subtitle="Liste en temps réel des téléphones, ordinateurs et écrans actuellement actifs sur le Wi-Fi."
        actions={
          <Button variant="secondary" onClick={() => navigate('autorises')}>
            Tous les autorisés
          </Button>
        }
      />

      <FilterToolbar
        right={
          <span className="text-[13px] font-semibold text-[var(--mg-ink-secondary)] mg-tabular whitespace-nowrap">
            {rows.length} appareil{rows.length > 1 ? 's' : ''} en ligne
          </span>
        }
      >
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Rechercher parmi les appareils connectés…"
        />
      </FilterToolbar>

      <Card noPadding>
        {rows.length > 0 ? (
          <div className="mg-table-scroll overflow-x-auto">
            <table className="mg-table w-full border-collapse">
              <thead>
                <tr>
                  <th>Appareil</th>
                  <th>Réseau</th>
                  <th>Statut</th>
                  {hasTraffic && <th className="text-right">Trafic cumulé</th>}
                  <th className="text-right">Dernière activité</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const sample = data.traffic[item.mac];
                  return (
                    <tr key={item.key}>
                      <td>
                        <DeviceIdentity item={item} onCopyMac={onCopyMac} />
                      </td>
                      <td className="text-[var(--mg-ink-secondary)] whitespace-nowrap">{item.ssidText}</td>
                      <td>
                        <StatusLabel status={item.status} />
                      </td>
                      {hasTraffic && (
                        <td className="text-right mg-mono text-[var(--mg-ink)] whitespace-nowrap">
                          {sample ? formatBytes(sample.total_bytes) : '—'}
                        </td>
                      )}
                      <td className="text-right text-[13px] text-[var(--mg-ink-muted)] whitespace-nowrap mg-tabular">
                        {item.lastSeen ? ago(item.lastSeen) : '—'}
                      </td>
                      <td className="text-right">
                        <DeviceActionControls item={item} handlers={deviceHandlers} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={query ? 'Aucun résultat' : 'Aucune connexion active'}
            text={
              query
                ? 'Aucun appareil connecté ne correspond à votre recherche.'
                : "Aucun appareil autorisé n'est connecté en ce moment."
            }
            action={
              !query && (
                <Button variant="secondary" size="sm" onClick={() => navigate('autorises')}>
                  Voir les appareils autorisés
                </Button>
              )
            }
          />
        )}
      </Card>

      <p className="text-[12.5px] text-[var(--mg-ink-muted)]">
        Les appareils inconnus sont bloqués par le filtrage MAC avant d'apparaître ici. Utilisez l'onglet « Connecter un appareil » pour les détecter temporairement.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ 3. Appareils autorisés */
type AuthTab = 'active' | 'expired' | 'closed' | 'all';

export function AuthorizedView({ data, openAdd, onCopyMac, deviceHandlers, navigate }: ViewProps) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<AuthTab>('active');
  const items = buildDeviceItems(data);

  const allowedCount = items.filter((d) => d.status === 'allowed').length;
  const expiredCount = items.filter((d) => d.status === 'expired').length;
  const closedCount = items.filter((d) => CLOSED_STATUSES.has(d.status)).length;
  const totalNonPending = items.filter((d) => d.status !== 'pending').length;

  const visible = filterItems(items, query, (item) => {
    if (tab === 'active') return item.status === 'allowed' || item.status === 'expired';
    if (tab === 'expired') return item.status === 'expired';
    if (tab === 'closed') return CLOSED_STATUSES.has(item.status);
    return item.status !== 'pending';
  });

  return (
    <div className="space-y-5">
      <ViewHead
        title="Appareils autorisés"
        subtitle="Gérez la liste blanche de la box, programmez des coupures ou réautorisez un appareil retiré."
        actions={
          <Button variant="primary" onClick={openAdd}>
            <Plus className="w-4 h-4" />
            <span>Ajouter un appareil</span>
          </Button>
        }
      />

      <FilterToolbar
        right={
          <SegmentedControl<AuthTab>
            label="Filtrer par statut"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'active', label: `Autorisés (${allowedCount + expiredCount})` },
              { value: 'expired', label: `Expirés (${expiredCount})` },
              { value: 'closed', label: `Bloqués (${closedCount})` },
              { value: 'all', label: `Tous (${totalNonPending})` },
            ]}
          />
        }
      >
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Rechercher par nom, adresse MAC ou réseau…"
        />
      </FilterToolbar>

      <Card noPadding>
        {visible.length > 0 ? (
          <div className="mg-table-scroll overflow-x-auto">
            <table className="mg-table w-full border-collapse">
              <thead>
                <tr>
                  <th>Appareil</th>
                  <th>Statut</th>
                  <th>Réseau</th>
                  <th>Ajouté le</th>
                  <th>Fin d'accès</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => (
                  <tr key={item.key}>
                    <td>
                      <DeviceIdentity item={item} onCopyMac={onCopyMac} />
                    </td>
                    <td>
                      <StatusLabel status={item.status} />
                    </td>
                    <td>
                      <div className="text-[13px] text-[var(--mg-ink-secondary)] whitespace-nowrap">
                        {item.ssidText}
                      </div>
                      {item.isPrivateMac && (
                        <div className="text-[12px] text-[var(--mg-warning)] mt-0.5">
                          Adresse privée aléatoire
                        </div>
                      )}
                    </td>
                    <td className="text-[13px] text-[var(--mg-ink-muted)] whitespace-nowrap mg-tabular">
                      {item.firstSeen ? formatDate(item.firstSeen) : '—'}
                    </td>
                    <td>
                      <ExpirationSummary item={item} />
                    </td>
                    <td className="text-right">
                      <DeviceActionControls item={item} handlers={deviceHandlers} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={query ? 'Aucun résultat' : 'Liste vide'}
            text={
              query
                ? `Aucun appareil ne correspond à « ${query} ».`
                : 'Aucun appareil ne figure dans cette catégorie.'
            }
            action={
              !query &&
              tab === 'active' && (
                <Button variant="primary" size="sm" onClick={openAdd}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter un appareil</span>
                </Button>
              )
            }
          />
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card title="Limite configurée">
          <p className="mg-body-secondary">
            MacGuard autorise jusqu'à{' '}
            <strong className="font-semibold text-[var(--mg-ink)] mg-tabular">
              {data.limit.value}
            </strong>{' '}
            appareils distincts. La box limite chaque bande Wi-Fi à{' '}
            <strong className="font-semibold text-[var(--mg-ink)] mg-tabular">
              {data.limit.router_max_per_ssid}
            </strong>{' '}
            entrées.
          </p>
          <button
            type="button"
            onClick={() => navigate('parametres')}
            className="text-[13px] font-medium text-[var(--mg-accent)] hover:underline mt-2 cursor-pointer"
          >
            Modifier dans les paramètres
          </button>
        </Card>
        <Card title="Comprendre les actions">
          <p className="mg-body-secondary">
            L'option <strong className="font-semibold text-[var(--mg-ink)]">Fin d'accès</strong> retire un appareil à une date précise. Le{' '}
            <strong className="font-semibold text-[var(--mg-ink)]">Forfait 24 h / 48 h</strong> décompte uniquement le temps passé connecté sur une fenêtre de 48 h.
          </p>
        </Card>
      </div>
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
