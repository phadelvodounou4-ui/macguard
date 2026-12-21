import React, { useEffect, useState } from 'react';
import { Ban, Check, Clock, RotateCcw, ShieldAlert, Trash2, UserMinus } from 'lucide-react';
import type { AccessPlan, DeviceCategory, MacDevice, SsidBand, SsidOccupation } from '../types/macguard';
import { formatBytes, formatDateTimeFr, formatDurationRemaining, formatRelativeTime } from '../utils/format';
import { Button, DeviceIcon, FieldLabel, Input, Modal, Select, StatusText } from './ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

interface DeviceDetailModalProps {
  device: MacDevice | null;
  ssids: SsidOccupation[];
  onClose: () => void;
  onUpdate: (mac: string, patch: Partial<Pick<MacDevice, 'name' | 'owner' | 'category' | 'notes' | 'ssid'>>) => void;
  onAuthorize: (mac: string, plan: AccessPlan, ssid: SsidBand, customExpiresAt?: string | null) => void;
  onRemove: (mac: string) => void;
  onBlock: (mac: string) => void;
  onDelete: (mac: string) => void;
  onDismissHotspot: (mac: string) => void;
}

const STATUS_META: Record<MacDevice['status'], { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' | 'info' }> = {
  connected: { label: 'Connecté', tone: 'ok' },
  authorized: { label: 'Autorisé (hors ligne)', tone: 'info' },
  pending: { label: 'En attente de validation', tone: 'warn' },
  expired: { label: 'Forfait expiré', tone: 'danger' },
  blocked: { label: 'Bloqué', tone: 'danger' },
  removed: { label: 'Retiré de la liste blanche', tone: 'neutral' },
};

export function DeviceDetailModal({
  device,
  ssids,
  onClose,
  onUpdate,
  onAuthorize,
  onRemove,
  onBlock,
  onDelete,
  onDismissHotspot,
}: DeviceDetailModalProps) {
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const [category, setCategory] = useState<DeviceCategory>('phone');
  const [ssid, setSsid] = useState<SsidBand>('5G');
  const [notes, setNotes] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [customExpiry, setCustomExpiry] = useState('');

  useEffect(() => {
    if (device) {
      setName(device.name);
      setOwner(device.owner);
      setCategory(device.category);
      setSsid(device.ssid);
      setNotes(device.notes);
      setConfirmDelete(false);
      if (device.expiresAt) {
        const dt = new Date(device.expiresAt);
        const pad = (n: number) => String(n).padStart(2, '0');
        setCustomExpiry(
          `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`,
        );
      } else {
        const dt = new Date(Date.now() + 12 * 3600_000);
        const pad = (n: number) => String(n).padStart(2, '0');
        setCustomExpiry(
          `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`,
        );
      }
    }
  }, [device]);

  // Retour Android : pendant la confirmation de suppression, annuler d'abord
  // la confirmation (la modale elle-même est gérée par le composant Modal).
  useBackHandler(confirmDelete, BACK_PRIORITY.confirm, () => {
    setConfirmDelete(false);
    return true;
  });

  if (!device) return null;

  const statusMeta = STATUS_META[device.status];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onUpdate(device.mac, {
      name: name.trim(),
      owner: owner.trim() || 'Non renseigné',
      category,
      ssid,
      notes: notes.trim(),
    });
    onClose();
  };

  return (
    <Modal
      open={Boolean(device)}
      onClose={onClose}
      title={device.name}
      subtitle={`${device.vendor} · ${device.mac}`}
      maxWidth="max-w-xl"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <Button variant="danger" size="sm" onClick={() => { onDelete(device.mac); onClose(); }}>
                Confirmer la suppression
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                Annuler
              </Button>
            </div>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} className="text-[var(--mg-ink-muted)] hover:text-[var(--mg-danger)]">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Supprimer
            </Button>
          )}
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Fermer
            </Button>
            <Button variant="primary" size="sm" onClick={handleSave}>
              <Check className="h-4 w-4" aria-hidden="true" />
              Enregistrer
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Identity & state summary */}
        <div className="flex items-center gap-3.5 pb-4 border-b border-[var(--mg-border)]">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] bg-[var(--mg-surface-muted)] text-[var(--mg-ink)]">
            <DeviceIcon category={device.category} className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <StatusText tone={statusMeta.tone}>{statusMeta.label}</StatusText>
              <span className="text-[var(--mg-ink-muted)]">·</span>
              <span className="font-mono text-[12.5px] text-[var(--mg-ink-muted)] tabular-nums">
                {device.ip ?? 'Aucune IP attribuée'}
              </span>
            </div>
            <div className="mt-1 text-[12.5px] text-[var(--mg-ink-muted)] tabular-nums">
              {device.ssidName} · Vu {formatRelativeTime(device.lastSeen)}
              {device.signalDbm ? ` · Signal ${device.signalDbm} dBm` : ''}
            </div>
          </div>
        </div>

        {/* Hotspot warning if flagged */}
        {device.hotspotSuspect ? (
          <div className="rounded-[10px] border border-[var(--mg-warn)]/35 bg-[var(--mg-warn-soft)] p-3.5">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="h-4.5 w-4.5 text-[var(--mg-warn)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold text-[var(--mg-ink)]">
                  Partage de connexion suspect
                </div>
                <p className="mt-0.5 text-[12.5px] text-[var(--mg-ink-secondary)]">
                  {device.hotspotReason}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => onDismissHotspot(device.mac)}>
                    Ignorer l’alerte
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => { onRemove(device.mac); onClose(); }}>
                    Retirer l’accès
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* Quick Access Actions */}
        <div className="space-y-3">
          <div className="text-[13px] font-medium text-[var(--mg-ink-secondary)]">Actions d’accès rapides</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Button size="sm" variant="secondary" onClick={() => onAuthorize(device.mac, '24h', ssid)}>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Forfait 24 h
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onAuthorize(device.mac, '48h', ssid)}>
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Forfait 48 h
            </Button>
            {device.status === 'removed' || device.status === 'blocked' || device.status === 'expired' || device.status === 'pending' ? (
              <Button size="sm" variant="primary" onClick={() => onAuthorize(device.mac, 'permanent', ssid)}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Autoriser
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => onRemove(device.mac)}>
                <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                Retirer
              </Button>
            )}
            <Button size="sm" variant="danger" onClick={() => onBlock(device.mac)}>
              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
              Bloquer
            </Button>
          </div>

          <div className="rounded-[10px] border border-[var(--mg-border)] bg-[var(--mg-surface-muted)]/60 p-3 space-y-2">
            <FieldLabel htmlFor="dev-custom-expiry">Définir une date et heure de fin précise</FieldLabel>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                id="dev-custom-expiry"
                type="datetime-local"
                value={customExpiry}
                onChange={(e) => setCustomExpiry(e.target.value)}
                className="font-mono text-[13px]"
              />
              <Button
                size="sm"
                variant="primary"
                className="sm:h-10"
                disabled={!customExpiry}
                onClick={() => {
                  const parsed = new Date(customExpiry);
                  if (Number.isNaN(parsed.getTime())) return;
                  onAuthorize(device.mac, 'custom', ssid, parsed.toISOString());
                }}
              >
                Appliquer l’heure
              </Button>
            </div>
          </div>
        </div>

        {/* Traffic & timing metrics */}
        <div className="grid grid-cols-3 gap-3 py-3 border-y border-[var(--mg-border)]">
          <div>
            <div className="text-[12px] text-[var(--mg-ink-muted)]">Téléchargé</div>
            <div className="mt-0.5 font-mono text-[14px] font-semibold text-[var(--mg-ink)] tabular-nums">
              {formatBytes(device.rxBytes)}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[var(--mg-ink-muted)]">Envoyé</div>
            <div className="mt-0.5 font-mono text-[14px] font-semibold text-[var(--mg-ink)] tabular-nums">
              {formatBytes(device.txBytes)}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-[var(--mg-ink-muted)]">Échéance</div>
            <div className="mt-0.5 text-[13.5px] font-semibold text-[var(--mg-ink)] tabular-nums">
              {device.expiresAt ? formatDurationRemaining(device.expiresAt) : 'Permanent'}
            </div>
          </div>
        </div>

        {device.expiresAt ? (
          <div className="text-[12.5px] text-[var(--mg-ink-muted)]">
            Fin d’accès programmée le <span className="font-mono text-[var(--mg-ink)]">{formatDateTimeFr(device.expiresAt)}</span>
          </div>
        ) : null}

        {/* Edit Form */}
        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <FieldLabel htmlFor="dev-name">Nom de l’appareil</FieldLabel>
              <Input id="dev-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <FieldLabel htmlFor="dev-owner">Propriétaire</FieldLabel>
              <Input id="dev-owner" value={owner} onChange={(e) => setOwner(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <FieldLabel htmlFor="dev-cat">Type d’équipement</FieldLabel>
              <Select id="dev-cat" value={category} onChange={(e) => setCategory(e.target.value as DeviceCategory)}>
                <option value="phone">Téléphone</option>
                <option value="laptop">Ordinateur portable</option>
                <option value="tablet">Tablette</option>
                <option value="tv">Téléviseur</option>
                <option value="console">Console de jeu</option>
                <option value="iot">Objet connecté</option>
                <option value="unknown">Autre / Inconnu</option>
              </Select>
            </div>
            <div>
              <FieldLabel htmlFor="dev-ssid">Réseau Wi-Fi (SSID)</FieldLabel>
              <Select id="dev-ssid" value={ssid} onChange={(e) => setSsid(e.target.value as SsidBand)}>
                {ssids.map((s) => (
                  <option key={s.band} value={s.band}>
                    {s.ssidName} ({s.used}/{s.max})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="dev-notes">Note interne</FieldLabel>
            <Input
              id="dev-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex. : invité week-end, appareil enfant..."
            />
          </div>
        </form>
      </div>
    </Modal>
  );
}
