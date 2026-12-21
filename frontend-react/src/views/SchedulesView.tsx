import React, { useState } from 'react';
import { CalendarClock, Clock, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { AccessPlan, MacDevice, MacGuardState, ScheduleRule, SsidBand } from '../types/macguard';
import { formatDateTimeFr, formatDurationRemaining } from '../utils/format';
import {
  BackHeader,
  Button,
  Card,
  DeviceIcon,
  EmptyState,
  FieldLabel,
  Input,
  Modal,
  Select,
  StatusText,
  Switch,
  VerticalOptionRow,
  cn,
} from '../components/ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

type ScheduleSection = 'soon' | 'passes' | 'permanent' | 'rules';

interface SchedulesViewProps {
  state: MacGuardState;
  onSelectDevice: (device: MacDevice) => void;
  onAuthorize: (mac: string, plan: AccessPlan, ssid?: SsidBand) => void;
  onRemove: (mac: string) => void;
  onAddRule: (rule: Omit<ScheduleRule, 'id'>) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
}

const WEEK_DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export function SchedulesView({
  state,
  onSelectDevice,
  onAuthorize,
  onRemove,
  onAddRule,
  onToggleRule,
  onDeleteRule,
}: SchedulesViewProps) {
  const [section, setSection] = useState<ScheduleSection | null>(null);

  // Retour Android : revenir au menu des programmations.
  useBackHandler(section !== null, BACK_PRIORITY.subview, () => {
    setSection(null);
    return true;
  });
  const [ruleModalOpen, setRuleModalOpen] = useState(false);

  const [label, setLabel] = useState('');
  const [startTime, setStartTime] = useState('23:00');
  const [endTime, setEndTime] = useState('06:30');
  const [days, setDays] = useState<string[]>(['Lun', 'Mar', 'Mer', 'Jeu', 'Dim']);
  const [scope, setScope] = useState<ScheduleRule['scope']>('all_timed');

  const authorizedDevices = state.devices
    .filter((d) => d.whitelisted && d.status !== 'removed' && d.status !== 'blocked')
    .sort((a, b) => {
      if (a.expiresAt && b.expiresAt) return new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime();
      if (a.expiresAt) return -1;
      if (b.expiresAt) return 1;
      return a.name.localeCompare(b.name);
    });

  const soonDevices = authorizedDevices.filter((d) => {
    if (!d.expiresAt) return false;
    const diffHours = (new Date(d.expiresAt).getTime() - Date.now()) / 3600_000;
    return diffHours > 0 && diffHours <= 6;
  });
  const timedDevices = authorizedDevices.filter((d) => Boolean(d.expiresAt));
  const permanentDevices = authorizedDevices.filter((d) => !d.expiresAt);

  const toggleDay = (day: string) => {
    setDays((prev) => (prev.includes(day) ? prev.filter((x) => x !== day) : [...prev, day]));
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || days.length === 0) return;
    onAddRule({
      label: label.trim(),
      days,
      startTime,
      endTime,
      enabled: true,
      scope,
      targetMacs: [],
      action: scope === 'all_timed' ? 'block' : 'pause_wifi',
    });
    setLabel('');
    setRuleModalOpen(false);
  };

  const renderDeviceList = (list: MacDevice[], emptyTitle: string, emptyDesc: string) => {
    if (list.length === 0) {
      return <EmptyState icon={<Clock className="h-5 w-5" />} title={emptyTitle} description={emptyDesc} />;
    }

    return (
      <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
        {list.map((d) => {
          const diffHours = d.expiresAt ? (new Date(d.expiresAt).getTime() - Date.now()) / 3600_000 : null;
          const isSoon = diffHours !== null && diffHours <= 6;
          return (
            <div key={d.mac} className="p-4 space-y-3">
              <button
                type="button"
                onClick={() => onSelectDevice(d)}
                className="flex w-full items-start gap-3 min-w-0 text-left cursor-pointer"
              >
                <div
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]',
                    isSoon
                      ? 'bg-[var(--mg-warn-soft)] text-[var(--mg-warn)]'
                      : 'bg-[var(--mg-surface-muted)] text-[var(--mg-ink-secondary)]',
                  )}
                >
                  <DeviceIcon category={d.category} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2">
                    <span className="text-[14.5px] font-semibold text-[var(--mg-ink)] truncate">{d.name}</span>
                    <StatusText tone={isSoon ? 'warn' : d.expiresAt ? 'info' : 'neutral'}>
                      {d.expiresAt ? formatDurationRemaining(d.expiresAt) : 'Permanent'}
                    </StatusText>
                  </div>
                  <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)] tabular-nums">
                    {d.owner} · {d.ssidName}
                    {d.expiresAt ? ` · Fin le ${formatDateTimeFr(d.expiresAt)}` : ''}
                  </div>
                </div>
              </button>

              <div className="flex flex-wrap items-center gap-2 pl-[52px]">
                <Button size="sm" variant="secondary" onClick={() => onAuthorize(d.mac, '24h', d.ssid)}>
                  +24 h
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onAuthorize(d.mac, '48h', d.ssid)}>
                  +48 h
                </Button>
                {d.expiresAt ? (
                  <Button size="sm" variant="ghost" onClick={() => onAuthorize(d.mac, 'permanent', d.ssid)}>
                    Permanent
                  </Button>
                ) : null}
                <Button size="sm" variant="danger" onClick={() => onRemove(d.mac)}>
                  Couper
                </Button>
              </div>
            </div>
          );
        })}
      </Card>
    );
  };

  if (!section) {
    return (
      <div className="max-w-3xl space-y-6">
        <section>
          <div className="px-1 mb-2 text-[12.5px] font-medium text-[var(--mg-ink-muted)]">Échéances d’accès</div>
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            <VerticalOptionRow
              icon={<Clock className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Expirent bientôt (< 6 h)"
              subtitle="Forfaits à prolonger ou couper prochainement"
              meta={soonDevices.length}
              tone={soonDevices.length > 0 ? 'warn' : 'neutral'}
              onClick={() => setSection('soon')}
            />
            <VerticalOptionRow
              icon={<Clock className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Forfaits 24 h / 48 h"
              subtitle="Tous les accès temporaires actifs"
              meta={timedDevices.length}
              tone="primary"
              onClick={() => setSection('passes')}
            />
            <VerticalOptionRow
              icon={<ShieldCheck className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Accès permanents"
              subtitle="Appareils autorisés sans date de fin"
              meta={permanentDevices.length}
              onClick={() => setSection('permanent')}
            />
          </Card>
        </section>

        <section>
          <div className="px-1 mb-2 text-[12.5px] font-medium text-[var(--mg-ink-muted)]">Automatisation</div>
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            <VerticalOptionRow
              icon={<CalendarClock className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Plages de coupure automatiques"
              subtitle="Règles récurrentes (ex. coupure nocturne)"
              meta={state.scheduleRules.length}
              onClick={() => setSection('rules')}
            />
          </Card>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5 animate-mg-fade">
      {section === 'soon' ? (
        <>
          <BackHeader
            label="Programmations"
            title="Expirent bientôt (< 6 h)"
            subtitle="Appareils arrivant prochainement en fin de forfait"
            onBack={() => setSection(null)}
          />
          {renderDeviceList(soonDevices, 'Aucune expiration imminente', 'Aucun forfait ne se termine dans les 6 prochaines heures.')}
        </>
      ) : null}

      {section === 'passes' ? (
        <>
          <BackHeader
            label="Programmations"
            title="Forfaits 24 h / 48 h"
            subtitle="Gérez et prolongez les accès temporaires actifs"
            onBack={() => setSection(null)}
          />
          {renderDeviceList(timedDevices, 'Aucun forfait actif', 'Les appareils autorisés pour 24 h ou 48 h apparaîtront ici.')}
        </>
      ) : null}

      {section === 'permanent' ? (
        <>
          <BackHeader
            label="Programmations"
            title="Accès permanents"
            subtitle="Équipements autorisés sans limite de durée"
            onBack={() => setSection(null)}
          />
          {renderDeviceList(permanentDevices, 'Aucun accès permanent', 'Les appareils permanents apparaîtront ici.')}
        </>
      ) : null}

      {section === 'rules' ? (
        <>
          <BackHeader
            label="Programmations"
            title="Plages de coupure automatiques"
            subtitle="Règles récurrentes appliquées par MacGuard"
            onBack={() => setSection(null)}
            action={
              <Button size="sm" variant="primary" onClick={() => setRuleModalOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nouvelle règle
              </Button>
            }
          />
          {state.scheduleRules.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" />}
              title="Aucune règle de coupure"
              description="Créez une plage horaire pour suspendre automatiquement le Wi-Fi."
              action={
                <Button size="sm" variant="primary" onClick={() => setRuleModalOpen(true)}>
                  Créer une règle
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {state.scheduleRules.map((rule) => (
                <Card key={rule.id} className="space-y-3">
                  <Switch
                    checked={rule.enabled}
                    onChange={() => onToggleRule(rule.id)}
                    label={rule.label}
                    description={`${rule.startTime} → ${rule.endTime} · ${rule.days.join(', ')}`}
                  />
                  <div className="flex items-center justify-between pt-3 border-t border-[var(--mg-border)]">
                    <span className="text-[12.5px] text-[var(--mg-ink-muted)]">
                      {rule.scope === 'all_timed'
                        ? 'Tous les forfaits temporaires'
                        : `${rule.targetMacs.length || 1} appareil(s) ciblé(s)`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteRule(rule.id)}
                      aria-label={`Supprimer ${rule.label}`}
                      className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-danger-soft)] hover:text-[var(--mg-danger)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      ) : null}

      <Modal
        open={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title="Nouvelle règle programmée"
        subtitle="Définissez une plage de coupure récurrente"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setRuleModalOpen(false)}>
              Annuler
            </Button>
            <Button variant="primary" size="sm" onClick={handleCreateRule}>
              Ajouter la règle
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreateRule} className="space-y-4">
          <div>
            <FieldLabel htmlFor="rule-label">Intitulé de la règle</FieldLabel>
            <Input
              id="rule-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex. : Coupure nuit semaine"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="rule-start">Début</FieldLabel>
              <Input id="rule-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div>
              <FieldLabel htmlFor="rule-end">Fin</FieldLabel>
              <Input id="rule-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-[var(--mg-ink-secondary)]">Jours actifs</div>
            <div className="flex flex-wrap gap-1.5">
              {WEEK_DAYS.map((day) => {
                const active = days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={cn(
                      'h-9 px-3 rounded-[8px] text-[13px] font-medium border cursor-pointer transition-colors',
                      active
                        ? 'bg-[var(--mg-primary)] text-white border-transparent'
                        : 'bg-[var(--mg-surface)] text-[var(--mg-ink-secondary)] border-[var(--mg-border)] hover:bg-[var(--mg-surface-muted)]',
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <FieldLabel htmlFor="rule-scope">Portée</FieldLabel>
            <Select id="rule-scope" value={scope} onChange={(e) => setScope(e.target.value as ScheduleRule['scope'])}>
              <option value="all_timed">Tous les appareils sous forfait temporaire</option>
              <option value="selected">Appareils sélectionnés ultérieurement</option>
            </Select>
          </div>
        </form>
      </Modal>
    </div>
  );
}
