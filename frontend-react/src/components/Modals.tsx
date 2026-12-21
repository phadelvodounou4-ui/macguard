import React, { useEffect, useState } from 'react';
import { Check, Info, Trash2 } from 'lucide-react';
import type { ConfirmOptions, DeviceItem, PromptOptions, SsidInfo } from '../types';
import {
  bandLabel,
  formatDateTime,
  formatMac,
  remaining,
  ssidLabel,
  toLocalInput,
  validateMac,
} from '../utils/format';
import { Button, Modal } from './ui';

/* ------------------------------------------------------------------ Fin d'accès */
export function ExpirationModal({
  item,
  ssids,
  onClose,
  onSave,
  onDelete,
}: {
  item: DeviceItem | null;
  ssids: SsidInfo[];
  onClose: () => void;
  onSave: (mac: string, ssid: string, isoDate: string) => void;
  onDelete: (mac: string, ssid: string, name: string) => void;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!item) return;
    setError('');
    if (item.expiration) {
      setValue(toLocalInput(new Date(item.expiration.expires_at)));
    } else {
      const d = new Date();
      d.setHours(d.getHours() + 1, 0, 0, 0);
      setValue(toLocalInput(d));
    }
  }, [item]);

  if (!item) return null;

  const applyPreset = (preset: '1' | '3' | '12' | '24' | 'tonight') => {
    const now = new Date();
    const target = new Date(now);
    if (preset === 'tonight') {
      target.setHours(22, 0, 0, 0);
      if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
    } else {
      target.setTime(now.getTime() + Number(preset) * 3_600_000);
    }
    setValue(toLocalInput(target));
    setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value) {
      setError("Renseignez la date et l'heure de fin.");
      return;
    }
    const moment = new Date(value);
    if (Number.isNaN(moment.getTime())) {
      setError('Date ou heure invalide.');
      return;
    }
    if (moment.getTime() <= Date.now()) {
      setError('La date de fin doit se situer dans le futur.');
      return;
    }
    onSave(item.mac, item.ssid, moment.toISOString());
    onClose();
  };

  const exp = item.expiration;

  return (
    <Modal
      open={Boolean(item)}
      onClose={onClose}
      title={exp ? "Modifier la fin d'accès" : "Programmer une fin d'accès"}
      subtitle={`${item.name || item.mac} · ${item.mac} · ${ssidLabel(ssids, item.ssid)}`}
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-5" noValidate>
        <div className="space-y-2">
          <label htmlFor="mg-exp-date" className="mg-label block">
            Date et heure de coupure automatique
          </label>
          <input
            id="mg-exp-date"
            type="datetime-local"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError('');
            }}
            className="mg-input mg-tabular"
            autoFocus
          />
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {(
              [
                ['1', '+1 h'],
                ['3', '+3 h'],
                ['12', '+12 h'],
                ['24', '+24 h'],
                ['tonight', 'Ce soir 22 h'],
              ] as const
            ).map(([key, label]) => (
              <Button key={key} variant="secondary" size="sm" onClick={() => applyPreset(key)}>
                {label}
              </Button>
            ))}
          </div>
          <p className="mg-meta">
            À l'heure choisie, MacGuard retire automatiquement l'appareil de la liste blanche.
          </p>
        </div>

        {exp && (
          <div className="p-3 rounded-[var(--radius-control)] bg-[var(--mg-surface-subtle)] border border-[var(--mg-border)] text-[12.5px] text-[var(--mg-ink-secondary)] mg-tabular">
            Échéance actuelle : <strong className="font-medium text-[var(--mg-ink)]">{formatDateTime(exp.expires_at)}</strong> (
            {exp.expired ? 'déjà atteinte' : `dans ${remaining(exp.remaining_seconds)}`}).
          </div>
        )}

        {error && (
          <p role="alert" className="text-[13px] font-medium text-[var(--mg-danger)]">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[var(--mg-border)]">
          <div>
            {exp && (
              <Button
                variant="danger-soft"
                onClick={() => {
                  onClose();
                  onDelete(item.mac, item.ssid, item.name);
                }}
              >
                <Trash2 className="w-4 h-4" />
                <span>Supprimer</span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" variant="primary">
              <Check className="w-4 h-4" />
              <span>Enregistrer</span>
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ Confirmation */
export function ConfirmModal({
  options,
  onClose,
}: {
  options: ConfirmOptions | null;
  onClose: () => void;
}) {
  if (!options) return null;

  const variant =
    options.tone === 'danger' ? 'danger' : options.tone === 'success' ? 'primary' : 'primary';

  return (
    <Modal open={Boolean(options)} onClose={onClose} title={options.title} size="sm">
      <div className="p-6 space-y-5">
        <p className="mg-body-secondary text-[13.5px] leading-relaxed">{options.message}</p>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--mg-border)]">
          <Button variant="secondary" onClick={onClose}>
            {options.cancelText || 'Annuler'}
          </Button>
          <Button
            variant={variant}
            onClick={() => {
              options.onConfirm();
              onClose();
            }}
          >
            {options.confirmText || 'Confirmer'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ Saisie (renommer) */
export function PromptModal({
  options,
  onClose,
}: {
  options: PromptOptions | null;
  onClose: () => void;
}) {
  const [value, setValue] = useState('');

  useEffect(() => {
    if (options) {
      setValue(options.value || '');
    }
  }, [options]);

  if (!options) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    options.onConfirm(value.trim());
    onClose();
  };

  return (
    <Modal
      open={Boolean(options)}
      onClose={onClose}
      title={options.title}
      subtitle={options.message}
      size="sm"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-5">
        <div className="space-y-1.5">
          <label htmlFor="mg-prompt-input" className="mg-label block">
            {options.label || "Nom de l'appareil"}
          </label>
          <input
            id="mg-prompt-input"
            type="text"
            maxLength={32}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={options.placeholder || 'Ex. Téléphone de Kofi'}
            className="mg-input"
            autoFocus
          />
        </div>
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--mg-border)]">
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" variant="primary">
            <Check className="w-4 h-4" />
            <span>{options.confirmText || 'Enregistrer'}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
