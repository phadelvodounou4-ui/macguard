import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Copy,
  Inbox,
  Info,
  Laptop,
  MoreHorizontal,
  RotateCcw,
  Search,
  Smartphone,
  Tv,
  Wifi,
  X,
  CheckCircle2,
  XCircle,
  Loader2,
} from 'lucide-react';
import type { DeviceItem, DeviceStatus, ToastMessage } from '../types';
import { copyToClipboard, norm } from '../utils/format';

/* ------------------------------------------------------------------ Boutons */
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft' | 'success-soft' | 'warning-soft';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  block = false,
  loading = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  const sizes = {
    sm: 'min-h-[36px] px-3.5 text-[13px] gap-1.5 rounded-[var(--radius-sm)]',
    md: 'min-h-[40px] px-4 text-[13.5px] gap-2 rounded-[var(--radius-control)]',
    lg: 'min-h-[48px] px-5 text-[14.5px] gap-2 rounded-[var(--radius-control)]',
  };

  const variants: Record<ButtonVariant, string> = {
    primary: 'mg-btn-3d-primary',
    secondary:
      'bg-[var(--mg-surface)] text-[var(--mg-ink)] border border-[var(--mg-border-strong)] hover:bg-[var(--mg-surface-hover)] hover:border-[var(--mg-ink-muted)]',
    ghost:
      'bg-transparent text-[var(--mg-ink-secondary)] border border-transparent hover:bg-[var(--mg-surface-subtle)] hover:text-[var(--mg-ink)]',
    danger:
      'bg-[var(--mg-danger-solid)] text-white border border-transparent hover:bg-[var(--mg-danger-solid-hover)]',
    'danger-soft':
      'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] border border-[var(--mg-danger-border)] hover:brightness-[0.97]',
    'success-soft':
      'bg-[var(--mg-success-soft)] text-[var(--mg-success)] border border-[var(--mg-success-border)] hover:brightness-[0.97]',
    'warning-soft':
      'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] border border-[var(--mg-warning-border)] hover:brightness-[0.97]',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center font-semibold tracking-[-0.01em] leading-none whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] disabled:opacity-45 disabled:cursor-not-allowed ${sizes[size]} ${variants[variant]} ${block ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ Cartes */
interface CardProps {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  noPadding?: boolean;
  className?: string;
}

export function Card({ title, subtitle, actions, children, noPadding = false, className = '' }: CardProps) {
  return (
    <section className={`mg-card overflow-visible ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-[var(--mg-border)]">
          <div className="min-w-0">
            {title && <h3 className="mg-heading-md">{title}</h3>}
            {subtitle && <p className="mg-body-secondary mt-0.5">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">{actions}</div>}
        </div>
      )}
      <div className={noPadding ? '' : 'p-5'}>{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ Entête de vue */
export function ViewHead({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4 mb-5 sm:mb-6">
      <div className="min-w-0 max-w-2xl">
        <h2 className="mg-heading-lg">{title}</h2>
        <p className="mg-body-secondary mt-1.5 max-w-xl">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">{actions}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ KPI sculptural 3D */
export function KpiCard({
  label,
  value,
  note,
  tone = 'neutral',
  actionLabel,
  onAction,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
  actionLabel?: string;
  onAction?: () => void;
}) {
  const toneColor: Record<string, string> = {
    neutral: 'text-[var(--mg-ink)]',
    success: 'text-[var(--mg-success)]',
    warning: 'text-[var(--mg-warning)]',
    danger: 'text-[var(--mg-danger)]',
    info: 'text-[var(--mg-info)]',
  };
  const toneBg: Record<string, string> = {
    neutral: 'border-[var(--mg-border)]',
    success: 'border-[var(--mg-border)]',
    warning: 'border-[var(--mg-border)]',
    danger: 'border-[var(--mg-danger-border)]',
    info: 'border-[var(--mg-border)]',
  };
  const dot: Record<string, string> = {
    neutral: 'bg-[var(--mg-ink-muted)]',
    success: 'bg-[var(--mg-success)]',
    warning: 'bg-[var(--mg-warning)]',
    danger: 'bg-[var(--mg-danger)]',
    info: 'bg-[var(--mg-info)]',
  };

  return (
    <article className={`mg-card p-5 flex flex-col justify-between gap-3 border ${toneBg[tone]}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[var(--mg-ink-secondary)] min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${dot[tone]}`} aria-hidden="true" />
          <span className="truncate">{label}</span>
        </span>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-[13px] font-semibold text-[var(--mg-accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            {actionLabel}
          </button>
        )}
      </div>
      <div>
        <div className="mg-kpi">{value}</div>
        {note && <p className="text-[13px] font-medium mt-1.5 text-[var(--mg-ink-secondary)]">{note}</p>}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ Statut typographique (zéro pill) */
const STATUS_CONFIG: Record<
  DeviceStatus,
  { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  allowed: { label: 'Autorisé', colorClass: 'text-[var(--mg-success)]', Icon: Check },
  pending: { label: 'En attente', colorClass: 'text-[var(--mg-warning)]', Icon: Clock },
  expired: { label: "Fin d'accès", colorClass: 'text-[var(--mg-warning)]', Icon: Clock },
  blocked: { label: 'Bloqué', colorClass: 'text-[var(--mg-danger)]', Icon: Ban },
  denied: { label: 'Refusé', colorClass: 'text-[var(--mg-danger)]', Icon: XCircle },
  removed: { label: 'Retiré', colorClass: 'text-[var(--mg-ink-muted)]', Icon: RotateCcw },
};

export function StatusLabel({ status }: { status: DeviceStatus }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.removed;
  const IconComp = cfg.Icon;
  const bg: Record<DeviceStatus, string> = {
    allowed: 'bg-[var(--mg-success-soft)] border-[var(--mg-success-border)]',
    pending: 'bg-[var(--mg-warning-soft)] border-[var(--mg-warning-border)]',
    expired: 'bg-[var(--mg-warning-soft)] border-[var(--mg-warning-border)]',
    blocked: 'bg-[var(--mg-danger-soft)] border-[var(--mg-danger-border)]',
    denied: 'bg-[var(--mg-danger-soft)] border-[var(--mg-danger-border)]',
    removed: 'bg-[var(--mg-surface-subtle)] border-[var(--mg-border)]',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11.5px] font-bold whitespace-nowrap px-2 py-1 rounded-[6px] border ${cfg.colorClass} ${bg[status] || bg.removed}`}>
      <IconComp className="w-3.5 h-3.5 shrink-0" />
      <span>{cfg.label}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ Indicateur inline sobre */
export function SemanticText({
  tone,
  children,
}: {
  tone: 'success' | 'warning' | 'danger' | 'info' | 'muted';
  children: React.ReactNode;
}) {
  const map = {
    success: 'text-[var(--mg-success)]',
    warning: 'text-[var(--mg-warning)]',
    danger: 'text-[var(--mg-danger)]',
    info: 'text-[var(--mg-info)]',
    muted: 'text-[var(--mg-ink-muted)]',
  };
  return <span className={`font-medium whitespace-nowrap ${map[tone]}`}>{children}</span>;
}

/* ------------------------------------------------------------------ Icône d'appareil */
export function DeviceAvatar({ item }: { item: Pick<DeviceItem, 'name' | 'vendor' | 'status'> }) {
  const n = norm(item.name);
  const hay = norm(`${item.name} ${item.vendor}`);
  let IconComp = Wifi;
  if (/television|tv|ecran|console|playstation|xbox|nintendo|chromecast|decodeur/.test(n)) {
    IconComp = Tv;
  } else if (/iphone|android|samsung|phone|mobile|telephone|tecno|xiaomi|huawei|oppo|pixel/.test(hay)) {
    IconComp = Smartphone;
  } else if (/\bpc\b|desktop|windows|ordinateur|laptop|macbook|lenovo|asus|dell|imac|\bhp\b/.test(hay)) {
    IconComp = Laptop;
  }

  const tint =
    IconComp === Smartphone
      ? 'bg-[var(--mg-info-soft)] text-[var(--mg-info)] border-[var(--mg-info-border)]'
      : IconComp === Tv
        ? 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] border-[var(--mg-warning-border)]'
        : IconComp === Laptop
          ? 'bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] border-[var(--mg-accent-border)]'
          : 'bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)] border-[var(--mg-border)]';
  return (
    <span className={`inline-flex items-center justify-center w-11 h-11 rounded-full border shrink-0 ${tint}`}>
      <IconComp className="w-5 h-5" />
    </span>
  );
}

/* ------------------------------------------------------------------ Copie MAC */
export function CopyMacButton({ mac, onCopied }: { mac: string; onCopied?: (mac: string) => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyToClipboard(mac);
    if (ok) {
      setCopied(true);
      onCopied?.(mac);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copier l'adresse MAC"
      aria-label={`Copier l'adresse MAC ${mac}`}
      className="inline-flex items-center justify-center w-5 h-5 rounded text-[var(--mg-ink-muted)] hover:text-[var(--mg-ink)] hover:bg-[var(--mg-surface-subtle)] transition-colors cursor-pointer align-middle ml-1"
    >
      {copied ? <Check className="w-3 h-3 text-[var(--mg-success)]" /> : <Copy className="w-3 h-3" />}
    </button>
  );
}

/* ------------------------------------------------------------------ Identité d'appareil */
export function DeviceIdentity({
  item,
  onCopyMac,
}: {
  item: DeviceItem;
  onCopyMac?: (mac: string) => void;
}) {
  const secondary = [item.vendor, item.ip].filter(Boolean);
  return (
    <div className="flex items-center gap-3 min-w-[220px]">
      <DeviceAvatar item={item} />
      <div className="min-w-0">
        <div className="text-[14px] font-semibold text-[var(--mg-ink)] leading-snug truncate">
          {item.name || 'Appareil sans nom'}
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-[var(--mg-ink-secondary)] mt-0.5 leading-snug">
          <span className="mg-mono text-[12px] text-[var(--mg-ink-secondary)]">{item.mac}</span>
          <CopyMacButton mac={item.mac} onCopied={onCopyMac} />
          {secondary.map((part) => (
            <React.Fragment key={part}>
              <span aria-hidden="true" className="text-[var(--mg-ink-muted)]">·</span>
              <span>{part}</span>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Clés / valeurs */
export function KeyValueGrid({ rows }: { rows: Array<{ label: string; value: React.ReactNode; mono?: boolean }> }) {
  return (
    <dl className="divide-y divide-[var(--mg-border)]">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0 text-[13.5px]">
          <dt className="text-[var(--mg-ink-secondary)] font-medium min-w-0 break-words">{row.label}</dt>
          <dd className={`text-right text-[var(--mg-ink)] font-semibold min-w-0 max-w-[65%] break-words ${row.mono ? 'mg-mono' : ''}`}>
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ Recherche */
export function SearchField({
  value,
  onChange,
  placeholder = 'Rechercher un appareil…',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative w-full min-w-0 flex-1 basis-full sm:min-w-[220px] sm:max-w-md">
      <Search className="w-4 h-4 text-[var(--mg-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="mg-input mg-input-search"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Effacer la recherche"
          className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 inline-flex items-center justify-center rounded-md text-[var(--mg-ink-muted)] hover:text-[var(--mg-ink)] hover:bg-[var(--mg-surface-subtle)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Barre d'outils regroupée */
export function FilterToolbar({
  children,
  right,
  className = '',
}: {
  children: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`mg-toolbar px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">{children}</div>
      {right && (
        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">{right}</div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Contrôle segmenté */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (val: T) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex flex-wrap items-center gap-1 p-1 max-w-full rounded-[10px] bg-[var(--mg-surface-subtle)] border border-[var(--mg-border)]"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`min-h-[38px] px-3.5 py-2 text-[13px] leading-none rounded-[8px] whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 border disabled:opacity-45 disabled:cursor-not-allowed ${
              active
                ? 'bg-[var(--mg-surface)] text-[var(--mg-ink)] font-bold border-[var(--mg-border-strong)] shadow-[0_1px_2px_rgba(20,24,29,0.08)]'
                : 'bg-transparent text-[var(--mg-ink-secondary)] font-semibold hover:text-[var(--mg-ink)] hover:bg-[var(--mg-surface-hover)] border-transparent'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ État vide */
export function EmptyState({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6">
      <span className="inline-flex items-center justify-center w-11 h-11 rounded-[10px] border border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-muted)] mb-3">
        <Inbox className="w-5 h-5" />
      </span>
      <h3 className="mg-heading-md">{title}</h3>
      <p className="mg-body-secondary mt-1 max-w-sm">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Alerte inline (sans bordure épaisse à gauche) */
export function InlineAlert({
  tone = 'warning',
  title,
  children,
  action,
}: {
  tone?: 'danger' | 'warning' | 'info';
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  const styles = {
    danger: 'bg-[var(--mg-danger-soft)] border-[var(--mg-danger-border)] text-[var(--mg-danger)]',
    warning: 'bg-[var(--mg-warning-soft)] border-[var(--mg-warning-border)] text-[var(--mg-warning)]',
    info: 'bg-[var(--mg-info-soft)] border-[var(--mg-info-border)] text-[var(--mg-info)]',
  };
  const IconComp = tone === 'info' ? Info : AlertTriangle;

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 rounded-[10px] border ${styles[tone]}`}>
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <IconComp className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="text-[13px] leading-snug text-[var(--mg-ink)]">
          {title && <span className="font-semibold mr-1.5">{title}</span>}
          <span className="text-[var(--mg-ink-secondary)]">{children}</span>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ Menu contextuel d'actions */
export interface ActionMenuItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  tone?: 'default' | 'warning' | 'danger';
  dividerBefore?: boolean;
}

export function ActionMenu({ label, items }: { label: string; items: ActionMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center justify-center w-10 h-10 rounded-full border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:opacity-45 disabled:cursor-not-allowed ${
          open
            ? 'bg-[var(--mg-surface-subtle)] border-[var(--mg-border-strong)] text-[var(--mg-ink)]'
            : 'bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-subtle)] hover:text-[var(--mg-ink)]'
        }`}
      >
        <MoreHorizontal className="w-5 h-5" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-50 min-w-[208px] max-w-[min(18rem,calc(100vw-2rem))] p-1.5 rounded-[12px] bg-[var(--mg-surface)] border border-[var(--mg-border)] mg-animate-modal"
          style={{ boxShadow: 'var(--mg-shadow-popover)' }}
        >
          {items.map((item) => {
            const IconComp = item.icon;
            const toneClass =
              item.tone === 'danger'
                ? 'text-[var(--mg-danger)] hover:bg-[var(--mg-danger-soft)]'
                : item.tone === 'warning'
                  ? 'text-[var(--mg-warning)] hover:bg-[var(--mg-warning-soft)]'
                  : 'text-[var(--mg-ink)] hover:bg-[var(--mg-surface-subtle)]';
            return (
              <React.Fragment key={item.label}>
                {item.dividerBefore && <hr className="my-1 border-[var(--mg-border)]" />}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`flex items-center gap-2.5 w-full px-2.5 py-2 text-[13px] font-medium rounded-[var(--radius-sm)] text-left cursor-pointer transition-colors ${toneClass}`}
                >
                  <IconComp className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Modale générique */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px] mg-animate-fade"
    >
      <div
        className={`w-full ${size === 'sm' ? 'max-w-[420px]' : 'max-w-[500px]'} max-h-[calc(100vh-2rem)] flex flex-col bg-[var(--mg-surface)] border border-[var(--mg-border)] rounded-[var(--radius-card)] overflow-hidden mg-animate-modal`}
        style={{ boxShadow: 'var(--mg-shadow-modal)' }}
      >
        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 py-4 sm:py-5 border-b border-[var(--mg-border)]">
          <div className="min-w-0">
            <h2 className="mg-heading-md text-[16px]">{title}</h2>
            {subtitle && <p className="mg-body-secondary mt-1">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="w-9 h-9 -mr-1 -mt-1 inline-flex items-center justify-center rounded-[8px] border border-transparent text-[var(--mg-ink-secondary)] hover:text-[var(--mg-ink)] hover:bg-[var(--mg-surface-subtle)] hover:border-[var(--mg-border)] cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto mg-scroll">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Notifications Toast */
export function ToastRegion({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (!toasts.length) return null;

  return (
    <div
      aria-live="polite"
      className="fixed right-5 bottom-5 z-50 flex flex-col gap-2 w-[min(360px,calc(100vw-2.5rem))]"
    >
      {toasts.map((t) => {
        const iconMap = {
          success: <CheckCircle2 className="w-4 h-4 text-[var(--mg-success)] shrink-0 mt-0.5" />,
          error: <XCircle className="w-4 h-4 text-[var(--mg-danger)] shrink-0 mt-0.5" />,
          warning: <AlertTriangle className="w-4 h-4 text-[var(--mg-warning)] shrink-0 mt-0.5" />,
          info: <Info className="w-4 h-4 text-[var(--mg-info)] shrink-0 mt-0.5" />,
        };
        return (
          <div
            key={t.id}
            role={t.variant === 'error' ? 'alert' : 'status'}
            className="flex items-start gap-2.5 px-3.5 py-3 rounded-[12px] bg-[var(--mg-surface)] border border-[var(--mg-border)] mg-animate-modal"
            style={{ boxShadow: 'var(--mg-shadow-popover)' }}
          >
            {iconMap[t.variant]}
            <span className="flex-1 text-[13px] leading-snug text-[var(--mg-ink)] font-medium">
              {t.message}
            </span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Fermer la notification"
              className="w-6 h-6 inline-flex items-center justify-center rounded text-[var(--mg-ink-muted)] hover:text-[var(--mg-ink)] hover:bg-[var(--mg-surface-subtle)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
