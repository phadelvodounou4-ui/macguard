import React from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Info,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { DeviceItem, EventAction, EventEntry, SsidInfo } from '../types';
import { ago, formatDate, formatDateTime, remaining, ssidName } from '../utils/format';
import { ActionMenu, Button } from './ui';

export const EVENT_META: Record<
  EventAction,
  { label: string; colorClass: string; bgClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  detected: {
    label: 'Appareil détecté',
    colorClass: 'text-[var(--mg-warning)]',
    bgClass: 'bg-[var(--mg-warning-soft)]',
    Icon: Search,
  },
  allowed: {
    label: 'Appareil autorisé',
    colorClass: 'text-[var(--mg-success)]',
    bgClass: 'bg-[var(--mg-success-soft)]',
    Icon: Check,
  },
  denied: {
    label: 'Appareil refusé',
    colorClass: 'text-[var(--mg-danger)]',
    bgClass: 'bg-[var(--mg-danger-soft)]',
    Icon: X,
  },
  removed: {
    label: 'Appareil retiré',
    colorClass: 'text-[var(--mg-danger)]',
    bgClass: 'bg-[var(--mg-danger-soft)]',
    Icon: Trash2,
  },
  blocked: {
    label: 'Appareil bloqué',
    colorClass: 'text-[var(--mg-danger)]',
    bgClass: 'bg-[var(--mg-danger-soft)]',
    Icon: Ban,
  },
  expired: {
    label: "Fin d'accès atteinte",
    colorClass: 'text-[var(--mg-warning)]',
    bgClass: 'bg-[var(--mg-warning-soft)]',
    Icon: Clock,
  },
  limit_reached: {
    label: 'Limite atteinte',
    colorClass: 'text-[var(--mg-warning)]',
    bgClass: 'bg-[var(--mg-warning-soft)]',
    Icon: AlertTriangle,
  },
  error: {
    label: 'Erreur',
    colorClass: 'text-[var(--mg-danger)]',
    bgClass: 'bg-[var(--mg-danger-soft)]',
    Icon: AlertTriangle,
  },
  info: {
    label: 'Information',
    colorClass: 'text-[var(--mg-info)]',
    bgClass: 'bg-[var(--mg-info-soft)]',
    Icon: Info,
  },
  tethering: {
    label: 'Consommation élevée',
    colorClass: 'text-[var(--mg-warning)]',
    bgClass: 'bg-[var(--mg-warning-soft)]',
    Icon: Zap,
  },
};

export function EventRow({
  event,
  ssids,
  showFullDate = false,
}: {
  event: EventEntry;
  ssids: SsidInfo[];
  showFullDate?: boolean;
}) {
  const meta = EVENT_META[event.action] || EVENT_META.info;
  const IconComp = meta.Icon;
  const details = [event.name, event.mac, event.ssid ? ssidName(ssids, event.ssid) : ''].filter(
    (part): part is string => Boolean(part),
  );

  return (
    <div className="flex items-start gap-3 py-3 first:pt-0 last:pb-0 border-b border-[var(--mg-border)] last:border-b-0">
      <span
        className={`inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-control)] shrink-0 mt-0.5 ${meta.bgClass} ${meta.colorClass}`}
      >
        <IconComp className="w-4 h-4" />
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[14px] font-semibold text-[var(--mg-ink)] leading-snug">
            {meta.label}
          </p>
          <time
            dateTime={event.ts}
            title={formatDateTime(event.ts)}
            className="text-[12.5px] font-medium text-[var(--mg-ink-secondary)] whitespace-nowrap shrink-0 mg-tabular"
          >
            {showFullDate ? formatDate(event.ts) : ago(event.ts)}
          </time>
        </div>
        {event.detail && (
          <p className="text-[13.5px] text-[var(--mg-ink-secondary)] leading-snug mt-0.5">
            {event.detail}
          </p>
        )}
        {details.length > 0 && (
          <p className="text-[12.5px] font-medium text-[var(--mg-ink-muted)] mt-1 leading-snug break-words">
            {details.map((part, idx) => (
              <React.Fragment key={`${part}-${idx}`}>
                {idx > 0 && <span aria-hidden="true" className="mx-1.5">·</span>}
                <span className={/^[0-9A-F:]{17}$/i.test(part) ? 'mg-mono text-[12px]' : ''}>
                  {part}
                </span>
              </React.Fragment>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

export function ExpirationSummary({ item }: { item: DeviceItem }) {
  const exp = item.expiration;
  if (!exp) {
    return <span className="text-[13px] font-medium text-[var(--mg-ink-secondary)]">Permanent</span>;
  }
  const isForfait = Boolean(exp.forfait);
  const ended = Boolean(exp.expired || exp.consumed);
  const when = formatDateTime(exp.expires_at);

  return (
    <div className="leading-snug">
      <div
        className={`text-[13.5px] font-semibold mg-tabular ${
          ended ? 'text-[var(--mg-warning)]' : 'text-[var(--mg-ink)]'
        }`}
      >
        {ended
          ? 'Expirée'
          : isForfait
            ? `Reste ${remaining(exp.remaining_seconds)}`
            : `Dans ${remaining(exp.remaining_seconds)}`}
      </div>
      <div className="text-[12.5px] font-medium text-[var(--mg-ink-secondary)] mt-0.5 mg-tabular">
        {isForfait ? `Forfait ${Math.round((exp.budget_seconds || 0) / 3600)} h · ` : ''}
        {when}
      </div>
    </div>
  );
}

export interface DeviceActionHandlers {
  onAllow: (item: DeviceItem) => void;
  onDeny: (item: DeviceItem) => void;
  onBlock: (item: DeviceItem) => void;
  onRemove: (item: DeviceItem) => void;
  onRestore: (item: DeviceItem) => void;
  onRename: (item: DeviceItem) => void;
  onExpiration: (item: DeviceItem) => void;
  onForfait: (item: DeviceItem) => void;
}

export function DeviceActionControls({
  item,
  handlers,
}: {
  item: DeviceItem;
  handlers: DeviceActionHandlers;
}) {
  if (item.status === 'pending') {
    return (
      <div className="flex items-center justify-end gap-2">
        <Button variant="success-soft" size="sm" onClick={() => handlers.onAllow(item)}>
          <Check className="w-3.5 h-3.5" />
          <span>Autoriser</span>
        </Button>
        <Button variant="danger-soft" size="sm" onClick={() => handlers.onDeny(item)}>
          <X className="w-3.5 h-3.5" />
          <span>Refuser</span>
        </Button>
      </div>
    );
  }

  if (item.status === 'allowed') {
    return (
      <div className="flex items-center justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => handlers.onExpiration(item)}>
          <Clock className="w-3.5 h-3.5" />
          <span>Fin d'accès</span>
        </Button>
        <ActionMenu
          label={`Plus d'actions pour ${item.name || item.mac}`}
          items={[
            { label: 'Forfait 24 h / 48 h', icon: Clock, onClick: () => handlers.onForfait(item) },
            { label: 'Renommer', icon: Pencil, onClick: () => handlers.onRename(item) },
            {
              label: 'Bloquer cet appareil',
              icon: Ban,
              tone: 'warning',
              dividerBefore: true,
              onClick: () => handlers.onBlock(item),
            },
            {
              label: 'Retirer de la liste',
              icon: Trash2,
              tone: 'danger',
              onClick: () => handlers.onRemove(item),
            },
          ]}
        />
      </div>
    );
  }

  if (item.status === 'expired') {
    return (
      <div className="flex items-center justify-end gap-1.5">
        <Button variant="success-soft" size="sm" onClick={() => handlers.onRestore(item)}>
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Réautoriser</span>
        </Button>
        <ActionMenu
          label={`Plus d'actions pour ${item.name || item.mac}`}
          items={[
            { label: "Modifier la fin d'accès", icon: Clock, onClick: () => handlers.onExpiration(item) },
            { label: 'Nouveau forfait 24 h / 48 h', icon: Clock, onClick: () => handlers.onForfait(item) },
            {
              label: 'Bloquer cet appareil',
              icon: Ban,
              tone: 'danger',
              dividerBefore: true,
              onClick: () => handlers.onBlock(item),
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center justify-end">
      <Button variant="ghost" size="sm" onClick={() => handlers.onRestore(item)}>
        <RotateCcw className="w-3.5 h-3.5" />
        <span>Réautoriser</span>
      </Button>
    </div>
  );
}
