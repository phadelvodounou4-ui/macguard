import { useMemo, useState } from 'react';
import {
  Ban,
  Clock,
  Download,
  History,
  Router,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type { HistoryCategory, HistoryEvent, MacGuardState } from '../types/macguard';
import { dayGroupLabel, formatTimeShort } from '../utils/format';
import {
  BackHeader,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  StatusText,
  VerticalOptionRow,
} from '../components/ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

type FilterType = 'all' | HistoryCategory;

interface HistoryViewProps {
  state: MacGuardState;
  onClearHistory: () => void;
}

const CATEGORY_LABELS: Record<FilterType, string> = {
  all: 'Tous les événements',
  authorization: 'Autorisations',
  connection: 'Connexions',
  expiration: 'Expirations',
  block: 'Blocages',
  tethering: 'Partage de connexion',
  router: 'Box Celtis',
};

export function HistoryView({ state, onClearHistory }: HistoryViewProps) {
  const [selectedFilter, setSelectedFilter] = useState<FilterType | null>(null);

  // Retour Android : revenir au menu des catégories de l'historique.
  useBackHandler(selectedFilter !== null, BACK_PRIORITY.subview, () => {
    setSelectedFilter(null);
    return true;
  });
  const [query, setQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  const counts = useMemo(() => {
    const map: Record<FilterType, number> = {
      all: state.history.length,
      authorization: 0,
      connection: 0,
      expiration: 0,
      block: 0,
      tethering: 0,
      router: 0,
    };
    for (const evt of state.history) {
      map[evt.category] += 1;
    }
    return map;
  }, [state.history]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.history.filter((evt) => {
      if (selectedFilter && selectedFilter !== 'all' && evt.category !== selectedFilter) return false;
      if (!q) return Boolean(selectedFilter);
      return (
        evt.title.toLowerCase().includes(q) ||
        evt.detail.toLowerCase().includes(q) ||
        (evt.mac ?? '').toLowerCase().includes(q) ||
        (evt.deviceName ?? '').toLowerCase().includes(q)
      );
    });
  }, [state.history, selectedFilter, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, HistoryEvent[]>();
    for (const evt of filtered) {
      const label = dayGroupLabel(evt.timestamp);
      const list = map.get(label) ?? [];
      list.push(evt);
      map.set(label, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const handleExportCsv = () => {
    const source = filtered.length > 0 ? filtered : state.history;
    const header = 'Horodatage;Catégorie;Événement;Détail;Appareil;MAC;Origine\n';
    const rows = source
      .map((e) =>
        [
          new Date(e.timestamp).toLocaleString('fr-FR'),
          CATEGORY_LABELS[e.category],
          e.title,
          e.detail.replace(/;/g, ','),
          e.deviceName ?? '',
          e.mac ?? '',
          e.actor,
        ].join(';'),
      )
      .join('\n');
    const blob = new Blob([`\uFEFF${header}${rows}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `macguard-historique-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const showResults = Boolean(selectedFilter) || query.trim().length > 0;

  return (
    <div className="max-w-3xl space-y-5">
      {selectedFilter ? (
        <BackHeader
          label="Historique"
          title={CATEGORY_LABELS[selectedFilter]}
          subtitle={`${counts[selectedFilter]} événement${counts[selectedFilter] > 1 ? 's' : ''}`}
          onBack={() => setSelectedFilter(null)}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={handleExportCsv} disabled={filtered.length === 0}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Exporter CSV
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmClear(true)} disabled={state.history.length === 0}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Vider
              </Button>
            </div>
          }
        />
      ) : null}

      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--mg-ink-muted)]"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher dans le journal (appareil, MAC, action)…"
          className="pl-9 pr-9"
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

      {!showResults ? (
        <>
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            <VerticalOptionRow
              icon={<History className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Tous les événements"
              subtitle="Journal complet de la box et des actions locales"
              meta={counts.all}
              tone="primary"
              onClick={() => setSelectedFilter('all')}
            />
            <VerticalOptionRow
              icon={<ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Autorisations"
              subtitle="Ajouts et forfaits 24 h / 48 h accordés"
              meta={counts.authorization}
              tone="ok"
              onClick={() => setSelectedFilter('authorization')}
            />
            <VerticalOptionRow
              icon={<Wifi className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Connexions"
              subtitle="Détections de nouveaux appareils"
              meta={counts.connection}
              onClick={() => setSelectedFilter('connection')}
            />
            <VerticalOptionRow
              icon={<Clock className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Expirations"
              subtitle="Retraits automatiques en fin de forfait"
              meta={counts.expiration}
              tone={counts.expiration > 0 ? 'warn' : 'neutral'}
              onClick={() => setSelectedFilter('expiration')}
            />
            <VerticalOptionRow
              icon={<Ban className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Blocages"
              subtitle="Refus définitifs appliqués"
              meta={counts.block}
              tone={counts.block > 0 ? 'danger' : 'neutral'}
              onClick={() => setSelectedFilter('block')}
            />
            <VerticalOptionRow
              icon={<ShieldAlert className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Partage de connexion"
              subtitle="Alertes TTL et acquittements"
              meta={counts.tethering}
              onClick={() => setSelectedFilter('tethering')}
            />
            <VerticalOptionRow
              icon={<Router className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Box Celtis"
              subtitle="Synchronisations et actions sur le routeur"
              meta={counts.router}
              onClick={() => setSelectedFilter('router')}
            />
          </Card>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" variant="secondary" onClick={handleExportCsv} disabled={state.history.length === 0}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Exporter tout en CSV
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmClear(true)} disabled={state.history.length === 0}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Vider le journal
            </Button>
          </div>
        </>
      ) : grouped.length === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="Aucun événement trouvé"
          description="Modifiez votre recherche ou revenez à la liste des catégories."
        />
      ) : (
        <div className="space-y-6 animate-mg-fade">
          {grouped.map(([day, events]) => (
            <section key={day}>
              <h3 className="text-[13.5px] font-semibold text-[var(--mg-ink-secondary)] mb-2.5 px-1">{day}</h3>
              <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
                {events.map((evt) => {
                  const tone =
                    evt.severity === 'ok'
                      ? 'ok'
                      : evt.severity === 'warn'
                        ? 'warn'
                        : evt.severity === 'danger'
                          ? 'danger'
                          : 'info';

                  return (
                    <div key={evt.id} className="px-4 sm:px-5 py-3.5 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                          <span className="text-[14px] font-semibold text-[var(--mg-ink)]">{evt.title}</span>
                          <StatusText tone={tone}>{CATEGORY_LABELS[evt.category]}</StatusText>
                        </div>
                        <span className="font-mono text-[12.5px] text-[var(--mg-ink-muted)] tabular-nums shrink-0">
                          {formatTimeShort(evt.timestamp)}
                        </span>
                      </div>
                      <p className="text-[13px] text-[var(--mg-ink-secondary)] leading-snug">{evt.detail}</p>
                      <div className="text-[12px] text-[var(--mg-ink-muted)]">
                        Origine : {evt.actor}
                        {evt.mac ? (
                          <>
                            <span className="mx-1.5">·</span>
                            <span className="font-mono">{evt.mac}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </Card>
            </section>
          ))}
        </div>
      )}

      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Effacer l’historique"
        subtitle="Cette action supprime les entrées actuelles du journal local."
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setConfirmClear(false)}>
              Annuler
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onClearHistory();
                setConfirmClear(false);
              }}
            >
              Vider le journal
            </Button>
          </>
        }
      >
        <p className="text-[14px] text-[var(--mg-ink-secondary)] leading-relaxed">
          Les appareils autorisés, bloqués ou retirés ne seront pas modifiés. Seul le journal des événements sera réinitialisé.
        </p>
      </Modal>
    </div>
  );
}
