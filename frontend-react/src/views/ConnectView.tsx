import React, { useEffect, useState } from 'react';
import { Check, Clock, Plus, Radar, ShieldOff, Smartphone, Wifi } from 'lucide-react';
import type { AccessPlan, DeviceCategory, MacGuardState, NavRoute, SsidBand } from '../types/macguard';
import { formatMac, isValidMac } from '../utils/format';
import {
  BackHeader,
  Button,
  Card,
  DeviceIcon,
  FieldLabel,
  Input,
  Select,
  StatusText,
  VerticalOptionRow,
} from '../components/ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

type ConnectMode = 'detect' | 'manual';

interface ConnectViewProps {
  state: MacGuardState;
  onOpenTemporaryWifi: (minutes: number) => void;
  onCloseTemporaryWifi: () => void;
  onSimulateDetected: () => void;
  onAuthorize: (mac: string, plan: AccessPlan, ssid?: SsidBand) => void;
  onBlock: (mac: string) => void;
  onAddManual: (input: {
    mac: string;
    name: string;
    owner: string;
    category: DeviceCategory;
    ssid: SsidBand;
    plan: AccessPlan;
    customExpiresAt?: string | null;
    notes?: string;
  }) => boolean | Promise<boolean>;
  onNavigate: (route: NavRoute) => void;
}

export function ConnectView({
  state,
  onOpenTemporaryWifi,
  onCloseTemporaryWifi,
  onSimulateDetected,
  onAuthorize,
  onBlock,
  onAddManual,
  onNavigate,
}: ConnectViewProps) {
  const [mode, setMode] = useState<ConnectMode | null>(null);

  // Retour Android : revenir au choix initial (même action que le bouton retour de l'en-tête).
  useBackHandler(mode !== null, BACK_PRIORITY.subview, () => {
    setMode(null);
    return true;
  });
  const [openDuration, setOpenDuration] = useState(10);
  const [nowMs, setNowMs] = useState(Date.now());

  const [mac, setMac] = useState('');
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const [category, setCategory] = useState<DeviceCategory>('phone');
  const [ssid, setSsid] = useState<SsidBand>('5G');
  const [plan, setPlan] = useState<AccessPlan>('24h');
  const [customExpiresAt, setCustomExpiresAt] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const openUntilMs = state.macFilter.temporaryOpenUntil
    ? new Date(state.macFilter.temporaryOpenUntil).getTime()
    : 0;
  const isOpen = openUntilMs > nowMs;
  const remainingSec = isOpen ? Math.max(0, Math.floor((openUntilMs - nowMs) / 1000)) : 0;

  useEffect(() => {
    if (!isOpen) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen]);

  const pendingDevices = state.devices.filter((d) => d.status === 'pending');
  const targetSsidObj = state.ssids.find((s) => s.band === ssid);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const formatted = formatMac(mac);
    if (!isValidMac(formatted)) {
      setFormError('Adresse MAC invalide. Format attendu : AA:BB:CC:DD:EE:FF');
      return;
    }
    if (!name.trim()) {
      setFormError('Indiquez un nom reconnaissable pour cet appareil.');
      return;
    }
    if (plan === 'custom' && !customExpiresAt) {
      setFormError('Choisissez la date et l’heure de fin d’accès.');
      return;
    }
    const ok = await onAddManual({
      mac: formatted,
      name: name.trim(),
      owner: owner.trim() || 'Non renseigné',
      category,
      ssid,
      plan,
      customExpiresAt: plan === 'custom' ? new Date(customExpiresAt).toISOString() : null,
      notes: notes.trim(),
    });
    if (ok) {
      setMac('');
      setName('');
      setOwner('');
      setNotes('');
      setCustomExpiresAt('');
      onNavigate('devices');
    }
  };

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;

  if (!mode) {
    return (
      <div className="max-w-3xl space-y-5">
        <p className="text-[14px] text-[var(--mg-ink-secondary)]">
          Choisissez comment ajouter un nouvel appareil à la liste blanche de la box {state.router.provider}.
        </p>

        <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
          <VerticalOptionRow
            icon={<Radar className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Détecter (ouvrir le Wi-Fi)"
            subtitle="Suspend brièvement le filtrage MAC pour repérer les appareils qui se connectent"
            meta={isOpen ? 'Ouvert' : pendingDevices.length > 0 ? `${pendingDevices.length} en attente` : undefined}
            tone={isOpen || pendingDevices.length > 0 ? 'warn' : 'primary'}
            onClick={() => setMode('detect')}
          />
          <VerticalOptionRow
            icon={<Plus className="h-4.5 w-4.5" aria-hidden="true" />}
            title="Ajouter par adresse MAC"
            subtitle="Saisissez manuellement l’adresse MAC, le réseau et la durée d’accès"
            meta={`${state.limit.authorizedCount}/${state.limit.globalMax}`}
            onClick={() => setMode('manual')}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5 animate-mg-fade">
      {mode === 'detect' ? (
        <>
          <BackHeader
            label="Connecter"
            title="Détecter (ouvrir le Wi-Fi)"
            subtitle="Ouverture temporaire pour valider un nouvel appareil"
            onBack={() => setMode(null)}
          />

          <Card className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[16px] font-semibold text-[var(--mg-ink)]">
                  {isOpen ? 'Wi-Fi ouvert pour détection' : 'Ouvrir temporairement le Wi-Fi'}
                </div>
                <p className="mt-1 text-[13.5px] text-[var(--mg-ink-muted)] leading-relaxed">
                  {isOpen
                    ? 'Faites connecter le nouvel appareil au réseau Celtis. Le filtrage MAC se réactivera automatiquement à la fin.'
                    : 'Suspend brièvement la liste blanche afin de détecter les équipements qui tentent de rejoindre la box.'}
                </p>
              </div>
              {isOpen ? (
                <div className="shrink-0 sm:text-right">
                  <div className="font-mono text-[28px] font-bold text-[var(--mg-warn)] tabular-nums leading-none">
                    {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                  </div>
                  <div className="mt-1 text-[12px] text-[var(--mg-ink-muted)]">restant</div>
                </div>
              ) : null}
            </div>

            {!isOpen ? (
              <div className="space-y-3 pt-3 border-t border-[var(--mg-border)]">
                <div>
                  <FieldLabel htmlFor="open-duration">Durée d’ouverture</FieldLabel>
                  <Select
                    id="open-duration"
                    value={openDuration}
                    onChange={(e) => setOpenDuration(Number(e.target.value))}
                  >
                    <option value={5}>5 minutes</option>
                    <option value={10}>10 minutes (recommandé)</option>
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                  </Select>
                </div>
                <Button variant="primary" onClick={() => { setNowMs(Date.now()); onOpenTemporaryWifi(openDuration); }}>
                  <Wifi className="h-4 w-4" aria-hidden="true" />
                  Ouvrir {openDuration} min
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[var(--mg-border)]">
                <Button variant="danger" size="sm" onClick={onCloseTemporaryWifi}>
                  <ShieldOff className="h-4 w-4" aria-hidden="true" />
                  Refermer maintenant
                </Button>
                <Button variant="secondary" size="sm" onClick={onSimulateDetected}>
                  <Radar className="h-4 w-4" aria-hidden="true" />
                  Scanner la box
                </Button>
              </div>
            )}
          </Card>

          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[15.5px] font-semibold text-[var(--mg-ink)]">Appareils détectés en attente</h3>
              <span className="font-mono text-[12.5px] text-[var(--mg-ink-muted)] tabular-nums">
                {pendingDevices.length}
              </span>
            </div>

            {pendingDevices.length === 0 ? (
              <Card muted className="text-center py-8">
                <Smartphone className="h-6 w-6 mx-auto text-[var(--mg-ink-muted)] mb-2" aria-hidden="true" />
                <div className="text-[14px] font-medium text-[var(--mg-ink)]">Aucun nouvel appareil détecté</div>
                <p className="mt-1 text-[13px] text-[var(--mg-ink-muted)]">
                  Ouvrez temporairement le Wi-Fi puis connectez l’équipement cible.
                </p>
              </Card>
            ) : (
              <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
                {pendingDevices.map((d) => (
                  <div key={d.mac} className="p-4 space-y-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--mg-warn-soft)] text-[var(--mg-warn)]">
                        <DeviceIcon category={d.category} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14.5px] font-semibold text-[var(--mg-ink)] truncate">{d.name}</span>
                          <StatusText tone="warn">{d.ssidName}</StatusText>
                        </div>
                        <div className="mt-0.5 font-mono text-[12.5px] text-[var(--mg-ink-muted)]">
                          {d.mac} · {d.vendor}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-[52px]">
                      <Button size="sm" variant="primary" onClick={() => onAuthorize(d.mac, '24h', d.ssid)}>
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        24 h
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => onAuthorize(d.mac, '48h', d.ssid)}>
                        48 h
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => onAuthorize(d.mac, 'permanent', d.ssid)}>
                        Permanent
                      </Button>
                      <Button size="sm" variant="danger" onClick={() => onBlock(d.mac)}>
                        Refuser
                      </Button>
                    </div>
                  </div>
                ))}
              </Card>
            )}
          </div>
        </>
      ) : (
        <>
          <BackHeader
            label="Connecter"
            title="Ajouter par adresse MAC"
            subtitle="Inscription directe dans la liste blanche de la box"
            onBack={() => setMode(null)}
          />
          <Card>
            <form onSubmit={handleManualSubmit} className="space-y-4">
              <div>
                <FieldLabel htmlFor="manual-mac">Adresse MAC</FieldLabel>
                <Input
                  id="manual-mac"
                  value={mac}
                  onChange={(e) => setMac(formatMac(e.target.value))}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  className="font-mono uppercase"
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="manual-name">Nom de l’appareil</FieldLabel>
                <Input
                  id="manual-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. : Téléphone invité"
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="manual-owner">Propriétaire</FieldLabel>
                <Input
                  id="manual-owner"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  placeholder="Ex. : Marc, Visiteur…"
                />
              </div>
              <div>
                <FieldLabel htmlFor="manual-cat">Type d’équipement</FieldLabel>
                <Select
                  id="manual-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as DeviceCategory)}
                >
                  <option value="phone">Téléphone</option>
                  <option value="laptop">Ordinateur portable</option>
                  <option value="tablet">Tablette</option>
                  <option value="tv">Téléviseur</option>
                  <option value="console">Console de jeu</option>
                  <option value="iot">Objet connecté</option>
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="manual-ssid">Bande Wi-Fi (max 8 entrées/SSID)</FieldLabel>
                <Select id="manual-ssid" value={ssid} onChange={(e) => setSsid(e.target.value as SsidBand)}>
                  {state.ssids.map((s) => (
                    <option key={s.band} value={s.band}>
                      {s.ssidName} ({s.used}/{s.max} occupées)
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="manual-plan">Durée d’autorisation</FieldLabel>
                <Select id="manual-plan" value={plan} onChange={(e) => setPlan(e.target.value as AccessPlan)}>
                  <option value="24h">Forfait 24 h</option>
                  <option value="48h">Forfait 48 h</option>
                  <option value="permanent">Permanent</option>
                  <option value="custom">Date et heure personnalisées</option>
                </Select>
              </div>
              {plan === 'custom' ? (
                <div>
                  <FieldLabel htmlFor="manual-custom-exp">Fin d’accès (date et heure)</FieldLabel>
                  <Input
                    id="manual-custom-exp"
                    type="datetime-local"
                    value={customExpiresAt}
                    onChange={(e) => setCustomExpiresAt(e.target.value)}
                    className="font-mono"
                    required
                  />
                </div>
              ) : null}
              <div>
                <FieldLabel htmlFor="manual-notes">Note (facultatif)</FieldLabel>
                <Input
                  id="manual-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Motif ou précision d’usage"
                />
              </div>

              {targetSsidObj && targetSsidObj.used >= targetSsidObj.max ? (
                <div className="rounded-[10px] border border-[var(--mg-danger)]/30 bg-[var(--mg-danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--mg-danger)]">
                  Le réseau {targetSsidObj.ssidName} a atteint le maximum de 8 entrées sur la box Huawei. Choisissez l’autre bande.
                </div>
              ) : null}

              {formError ? (
                <div className="rounded-[10px] border border-[var(--mg-danger)]/30 bg-[var(--mg-danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--mg-danger)]">
                  {formError}
                </div>
              ) : null}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[var(--mg-border)]">
                <div className="text-[12.5px] text-[var(--mg-ink-muted)] tabular-nums">
                  Capacité globale : {state.limit.authorizedCount}/{state.limit.globalMax}
                </div>
                <Button type="submit" variant="primary">
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Autoriser l’appareil
                </Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
