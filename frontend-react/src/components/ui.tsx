import React, { useEffect } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Gamepad2,
  HelpCircle,
  Info,
  Laptop,
  Loader2,
  Smartphone,
  Tablet,
  Tv,
  AlertTriangle,
  X,
  XCircle,
} from 'lucide-react';
import type { DeviceCategory, SsidOccupation } from '../types/macguard';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'hero';
  size?: 'sm' | 'md' | 'icon';
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--mg-primary)]';

  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-[var(--mg-primary)] text-[var(--mg-primary-ink)] hover:bg-[var(--mg-primary-hover)] border border-transparent',
    secondary:
      'bg-[var(--mg-surface)] text-[var(--mg-ink)] border border-[var(--mg-border)] hover:bg-[var(--mg-surface-muted)] hover:border-[var(--mg-border-strong)]',
    ghost:
      'bg-transparent text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-muted)] hover:text-[var(--mg-ink)] border border-transparent',
    danger:
      'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] border border-transparent hover:brightness-95',
    hero:
      'bg-[#2563eb] text-white hover:bg-[#3b82f6] border border-transparent',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'h-9 px-3 text-[13px] rounded-[8px]',
    md: 'min-h-[42px] px-4 py-2 text-[14px] rounded-[10px]',
    icon: 'h-10 w-10 sm:h-9 sm:w-9 rounded-[10px]',
  };

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(base, variants[variant], sizes[size], className)}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
  muted?: boolean;
}

export function Card({ padded = true, muted = false, className, children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-[12px] border border-[var(--mg-border)]',
        muted ? 'bg-[var(--mg-surface-muted)]' : 'bg-[var(--mg-surface)]',
        padded && 'p-4 sm:p-5',
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, label, description, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'group flex w-full items-center justify-between gap-4 text-left disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed min-h-[44px]',
      )}
    >
      <div className="min-w-0">
        <div className="text-[14px] font-medium text-[var(--mg-ink)]">{label}</div>
        {description ? (
          <div className="mt-0.5 text-[13px] text-[var(--mg-ink-muted)] leading-snug">{description}</div>
        ) : null}
      </div>
      <span
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150',
          checked ? 'bg-[var(--mg-primary)]' : 'bg-[var(--mg-border-strong)]',
        )}
      >
        <span
          className={cn(
            'inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150',
            checked ? 'translate-x-[22px]' : 'translate-x-[3px]',
          )}
        />
      </span>
    </button>
  );
}

export function DeviceIcon({ category, className = 'h-4.5 w-4.5' }: { category: DeviceCategory; className?: string }) {
  switch (category) {
    case 'phone':
      return <Smartphone className={className} aria-hidden="true" />;
    case 'laptop':
      return <Laptop className={className} aria-hidden="true" />;
    case 'tablet':
      return <Tablet className={className} aria-hidden="true" />;
    case 'tv':
      return <Tv className={className} aria-hidden="true" />;
    case 'console':
      return <Gamepad2 className={className} aria-hidden="true" />;
    case 'iot':
      return <Cpu className={className} aria-hidden="true" />;
    default:
      return <HelpCircle className={className} aria-hidden="true" />;
  }
}

export function StatusText({
  tone,
  children,
}: {
  tone: 'ok' | 'warn' | 'danger' | 'neutral' | 'info';
  children: React.ReactNode;
}) {
  const colors = {
    ok: 'text-[var(--mg-ok)]',
    warn: 'text-[var(--mg-warn)]',
    danger: 'text-[var(--mg-danger)]',
    info: 'text-[var(--mg-info)]',
    neutral: 'text-[var(--mg-ink-muted)]',
  };
  return <span className={cn('text-[12.5px] font-medium whitespace-nowrap', colors[tone])}>{children}</span>;
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4 mb-3">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold tracking-tight text-[var(--mg-ink)]">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[13px] text-[var(--mg-ink-muted)]">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function SsidCapacityRow({
  ssid,
  onClick,
}: {
  ssid: SsidOccupation;
  onClick?: () => void;
}) {
  const ratio = Math.min(1, ssid.used / Math.max(1, ssid.max));
  const isFull = ssid.used >= ssid.max;
  const isNear = ssid.used >= ssid.max - 1;
  const segments = Array.from({ length: ssid.max }, (_, idx) => idx < ssid.used);

  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'w-full text-left py-3 first:pt-0 last:pb-0 transition-colors',
        onClick && 'cursor-pointer hover:opacity-85',
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <span className="font-mono text-[13.5px] font-semibold text-[var(--mg-ink)]">{ssid.ssidName}</span>
          <span className="mx-2 text-[var(--mg-ink-muted)]">·</span>
          <span className="text-[12.5px] text-[var(--mg-ink-muted)]">
            {ssid.band === '5G' ? '5 GHz' : '2,4 GHz'}
            {ssid.channel > 0 ? ` · Canal ${ssid.channel}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={cn(
              'font-mono text-[13px] font-semibold tabular-nums',
              isFull ? 'text-[var(--mg-danger)]' : isNear ? 'text-[var(--mg-warn)]' : 'text-[var(--mg-ink)]',
            )}
          >
            {ssid.used}/{ssid.max}
          </span>
          {onClick ? <ChevronRight className="h-4 w-4 text-[var(--mg-ink-muted)]" aria-hidden="true" /> : null}
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-8 gap-1.5" role="meter" aria-valuenow={ssid.used} aria-valuemin={0} aria-valuemax={ssid.max}>
        {segments.map((filled, i) => (
          <div
            key={i}
            className={cn(
              'h-2 rounded-[3px] transition-colors duration-200',
              filled
                ? isFull
                  ? 'bg-[var(--mg-danger)]'
                  : isNear
                    ? 'bg-[var(--mg-warn)]'
                    : 'bg-[var(--mg-primary)]'
                : 'bg-[var(--mg-surface-muted)] border border-[var(--mg-border)]',
            )}
          />
        ))}
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[12px] text-[var(--mg-ink-muted)]">
        <span className="tabular-nums">
          {ssid.connectedCount} connecté{ssid.connectedCount > 1 ? 's' : ''} actuellement
        </span>
        <span className="tabular-nums">
          {ratio >= 1 ? 'Plafond box atteint' : `${ssid.max - ssid.used} place${ssid.max - ssid.used > 1 ? 's' : ''} libre${ssid.max - ssid.used > 1 ? 's' : ''}`}
        </span>
      </div>
    </Wrapper>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Retour Android : une modale ouverte se ferme avant toute autre navigation.
  useBackHandler(open, BACK_PRIORITY.modal, () => {
    onClose();
    return true;
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
      <div
        className={cn(
          'relative z-10 flex w-full flex-col max-h-[90dvh] rounded-t-[20px] sm:rounded-[16px] border border-[var(--mg-border)] bg-[var(--mg-surface)] shadow-xl animate-mg-sheet',
          maxWidth,
        )}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <span className="h-1 w-10 rounded-full bg-[var(--mg-border-strong)]" aria-hidden="true" />
        </div>
        <div className="flex items-start justify-between gap-4 border-b border-[var(--mg-border)] px-5 py-4">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-[var(--mg-ink)]">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-[13px] text-[var(--mg-ink-muted)] truncate">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-muted)] hover:text-[var(--mg-ink)] cursor-pointer"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--mg-border)] px-5 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--mg-border-strong)] px-6 py-10 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-[12px] bg-[var(--mg-surface-muted)] text-[var(--mg-ink-muted)]">
        {icon}
      </div>
      <h3 className="text-[15px] font-semibold text-[var(--mg-ink)]">{title}</h3>
      <p className="mt-1 max-w-sm text-[13.5px] text-[var(--mg-ink-muted)] leading-relaxed">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'ok' | 'warn' | 'danger' | 'info';
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:bottom-5 z-50 flex flex-col gap-2 sm:w-full sm:max-w-sm pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon =
          t.tone === 'ok'
            ? CheckCircle2
            : t.tone === 'warn'
              ? AlertTriangle
              : t.tone === 'danger'
                ? XCircle
                : Info;
        const color =
          t.tone === 'ok'
            ? 'text-[var(--mg-ok)]'
            : t.tone === 'warn'
              ? 'text-[var(--mg-warn)]'
              : t.tone === 'danger'
                ? 'text-[var(--mg-danger)]'
                : 'text-[var(--mg-info)]';

        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-center gap-3 rounded-[12px] border border-[var(--mg-border-strong)] bg-[var(--mg-surface)] px-4 py-3 shadow-lg animate-mg-sheet"
          >
            <Icon className={cn('h-4.5 w-4.5 shrink-0', color)} aria-hidden="true" />
            <span className="flex-1 text-[13.5px] font-medium text-[var(--mg-ink)] leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Fermer la notification"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-muted)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-10 w-full rounded-[10px] border border-[var(--mg-border)] bg-[var(--mg-surface)] px-3 text-[14px] text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)] transition-colors focus:border-[var(--mg-primary)] focus:outline-none',
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'h-10 w-full rounded-[10px] border border-[var(--mg-border)] bg-[var(--mg-surface)] px-3 text-[14px] text-[var(--mg-ink)] transition-colors focus:border-[var(--mg-primary)] focus:outline-none cursor-pointer',
        className,
      )}
      {...props}
    />
  );
}

export function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-[var(--mg-ink-secondary)]">
      {children}
    </label>
  );
}

export function VerticalOptionRow({
  icon,
  title,
  subtitle,
  meta,
  tone = 'neutral',
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  meta?: string | number;
  tone?: 'neutral' | 'primary' | 'ok' | 'warn' | 'danger';
  onClick: () => void;
}) {
  const iconStyles = {
    neutral: 'bg-[var(--mg-surface-muted)] text-[var(--mg-ink-secondary)]',
    primary: 'bg-[var(--mg-primary-soft)] text-[var(--mg-primary-text)]',
    ok: 'bg-[var(--mg-ok-soft)] text-[var(--mg-ok)]',
    warn: 'bg-[var(--mg-warn-soft)] text-[var(--mg-warn)]',
    danger: 'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)]',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3.5 px-4 sm:px-5 py-4 min-h-[64px] text-left transition-colors duration-150 hover:bg-[var(--mg-surface-muted)]/70 active:bg-[var(--mg-surface-hover)] cursor-pointer"
    >
      <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]', iconStyles[tone])}>
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[14.5px] font-semibold text-[var(--mg-ink)] leading-snug">{title}</div>
        {subtitle ? (
          <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)] leading-snug">{subtitle}</div>
        ) : null}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {meta !== undefined ? (
          <span
            className={cn(
              'font-mono text-[13px] font-semibold tabular-nums',
              tone === 'warn'
                ? 'text-[var(--mg-warn)]'
                : tone === 'danger'
                  ? 'text-[var(--mg-danger)]'
                  : 'text-[var(--mg-ink-secondary)]',
            )}
          >
            {meta}
          </span>
        ) : null}
        <ChevronRight className="h-4.5 w-4.5 text-[var(--mg-ink-muted)]" aria-hidden="true" />
      </div>
    </button>
  );
}

export function BackHeader({
  label,
  title,
  subtitle,
  onBack,
  action,
}: {
  label: string;
  title: string;
  subtitle?: string;
  onBack: () => void;
  action?: React.ReactNode;
}) {
  return (
    <div className="space-y-3 pb-1">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 -ml-1.5 px-2 py-1.5 min-h-[40px] rounded-[8px] text-[13.5px] font-medium text-[var(--mg-primary-text)] hover:bg-[var(--mg-primary-soft)] transition-colors cursor-pointer"
      >
        <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </button>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[19px] sm:text-[21px] font-bold tracking-tight text-[var(--mg-ink)]">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-[13.5px] text-[var(--mg-ink-muted)]">{subtitle}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    </div>
  );
}
