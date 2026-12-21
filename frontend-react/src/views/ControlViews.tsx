import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  EyeOff,
  Inbox,
  Info,
  Loader2,
  LogOut,
  Minus,
  Pencil,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type { DeviceItem, EventAction, MacGuardState, TetheringSuspicion } from '../types';
import { RISK_META, SUSPICION_STATUS_META, getActiveSuspicions } from '../utils/tethering';
import {
  ago,
  buildDeviceItems,
  filterItems,
  formatBytes,
  formatDateTime,
  formatTime,
  norm,
  remaining,
  ssidLabel,
} from '../utils/format';
import {
  ActionMenu,
  Button,
  Card,
  DeviceIdentity,
  EmptyState,
  FilterToolbar,
  InlineAlert,
  KeyValueGrid,
  SearchField,
  SegmentedControl,
  SemanticText,
  ViewHead,
} from '../components/ui';
import {
  DeviceActionControls,
  EVENT_META,
  EventRow,
} from '../components/ActionHelpers';
import type { ViewProps } from './OverviewViews';

export interface SuspicionHandlers {
  onScan: () => void;
  onWarn: (s: TetheringSuspicion) => void;
  onLimit: (s: TetheringSuspicion) => void;
  onQuarantine: (s: TetheringSuspicion) => void;
  onBlock: (s: TetheringSuspicion) => void;
  onDismiss: (s: TetheringSuspicion) => void;
  onReopen: (s: TetheringSuspicion) => void;
}

/* ------------------------------------------------------------------ 5. Connecter un appareil */
export function DiscoveryView({
  data,
  onCopyMac,
  deviceHandlers,
  onStartDiscovery,
  onStopDiscovery,
  onAdd,
}: ViewProps & {
  onStartDiscovery: (duration: number) => void;
  onStopDiscovery: () => void;
  onAdd: (payload: { name: string; mac: string; ssid: string }) => Promise<{ ok: boolean; error?: string }> | void;
}) {
  const [mode, setMode] = useState<'detecter' | 'manuel'>('detecter');
  const [duration, setDuration] = useState<number>(Math.max(10, Math.min(600, Number(data.discovery.duration || 90))));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<'open' | 'close' | null>(null);
  const [manualName, setManualName] = useState('');
  const [manualMac, setManualMac] = useState('');
  const [manualSsid, setManualSsid] = useState(data.router.ssids[0]?.internal || '');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualMsg, setManualMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const active = data.discovery.active;
  const remainingSec = Math.max(0, Number(data.discovery.remaining || 0));
  const totalSec = Math.max(10, Math.min(600, Number(data.discovery.duration || duration || 90)));

  const items = buildDeviceItems(data);
  const pending = items.filter((d) => d.status === 'pending').filter((d) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${d.name || ''} ${d.mac || ''} ${d.ip || ''}`.toLowerCase().includes(q);
  });

  const fmt = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  };

  const isPrivateMacUI = (mac: string) => {
    const h = (mac || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    if (h.length < 2) return false;
    return ['2', '6', 'A', 'E'].includes(h[1]);
  };

  const handleStart = async () => {
    const parsed = Math.max(10, Math.min(600, Math.round(duration || 90)));
    setDuration(parsed);
    setBusy('open');
    try {
      await Promise.resolve(onStartDiscovery(parsed));
    } finally {
      setBusy(null);
    }
  };

  const handleClose = async () => {
    setBusy('close');
    try {
      await Promise.resolve(onStopDiscovery());
    } finally {
      setBusy(null);
    }
  };

  const progressPct = active && totalSec > 0 ? Math.max(0, Math.min(100, (remainingSec / totalSec) * 100)) : 0;

  const submitManual = async () => {
    const mac = manualMac.trim();
    if (!mac) { setManualMsg({ tone: 'err', text: "Indiquez l'adresse MAC de l'appareil." }); return; }
    setManualBusy(true);
    setManualMsg(null);
    try {
      const res = await Promise.resolve(onAdd({ name: manualName.trim(), mac, ssid: manualSsid || data.router.ssids[0]?.internal || '' }));
      if (res && (res as any).ok === false) {
        setManualMsg({ tone: 'err', text: (res as any).error || "Impossible d'ajouter l'appareil." });
      } else {
        setManualMsg({ tone: 'ok', text: 'Appareil ajouté.' });
        setManualName('');
        setManualMac('');
      }
    } catch (e: any) {
      setManualMsg({ tone: 'err', text: e?.message || "Impossible d'ajouter l'appareil." });
    } finally {
      setManualBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button type="button" onClick={() => setMode('detecter')} className={`w-full min-h-[44px] px-3 rounded-full border text-[13px] font-extrabold cursor-pointer ${mode === 'detecter' ? 'bg-[var(--mg-primary)] text-white border-[var(--mg-accent)]' : 'bg-[var(--mg-surface)] border-[var(--mg-border)] text-[var(--mg-ink)]'}`} aria-pressed={mode === 'detecter'}>Détecter (ouvrir le Wi-Fi)</button>
        <button type="button" onClick={() => setMode('manuel')} className={`w-full min-h-[44px] px-3 rounded-full border text-[13px] font-extrabold cursor-pointer ${mode === 'manuel' ? 'bg-[var(--mg-primary)] text-white border-[var(--mg-accent)]' : 'bg-[var(--mg-surface)] border-[var(--mg-border)] text-[var(--mg-ink)]'}`} aria-pressed={mode === 'manuel'}>Ajouter par adresse MAC</button>
      </div>

      {mode === 'manuel' && (
        <section className="bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] rounded-[20px] p-5 border border-[var(--mg-border)] dark:border-[var(--mg-border)] space-y-4" >
          <p className="text-[14px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">Saisissez l'adresse MAC et le nom de l'appareil.</p>
          <div className="space-y-1.5">
            <label htmlFor="manual-name" className="block text-[13px] font-bold text-[var(--mg-ink)]">Nom de l'appareil (optionnel)</label>
            <input id="manual-name" value={manualName} onChange={(e) => setManualName(e.target.value)} className="w-full h-[52px] rounded-[14px] border border-[var(--mg-border)] bg-[var(--mg-surface)] px-3.5 text-[14px] text-[var(--mg-ink)] outline-none focus:border-[var(--mg-accent)] focus:ring-2 focus:ring-[var(--mg-focus-ring)]" placeholder="Ex. Téléphone de Paul" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="manual-mac" className="block text-[13px] font-bold text-[var(--mg-ink)]">Adresse MAC</label>
            <input id="manual-mac" value={manualMac} onChange={(e) => setManualMac(e.target.value)} className="w-full h-[52px] rounded-[14px] border border-[var(--mg-border)] bg-[var(--mg-surface)] px-3.5 text-[14px] font-mono text-[var(--mg-ink)] outline-none focus:border-[var(--mg-accent)] focus:ring-2 focus:ring-[var(--mg-focus-ring)]" placeholder="AA:BB:CC:DD:EE:FF" autoCapitalize="characters" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="manual-ssid" className="block text-[13px] font-bold text-[var(--mg-ink)]">Réseau Wi-Fi</label>
            <select id="manual-ssid" value={manualSsid} onChange={(e) => setManualSsid(e.target.value)} className="w-full h-[52px] rounded-[14px] border border-[var(--mg-border)] bg-[var(--mg-surface)] px-3.5 text-[14px] text-[var(--mg-ink)] outline-none focus:border-[var(--mg-accent)] focus:ring-2 focus:ring-[var(--mg-focus-ring)]">
              {data.router.ssids.map((s) => (
                <option key={s.internal} value={s.internal}>{s.name || s.internal}</option>
              ))}
            </select>
          </div>
          {manualMsg && <p className={`text-[13px] font-medium ${manualMsg.tone === 'ok' ? 'text-[var(--mg-success)]' : 'text-[var(--mg-danger)]'}`}>{manualMsg.text}</p>}
          <button type="button" onClick={() => { void submitManual(); }} disabled={manualBusy} aria-busy={manualBusy || undefined} className="w-full min-h-[52px] rounded-[14px] bg-[var(--mg-primary)] hover:bg-[var(--mg-primary-hover)] text-white text-[15px] font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer">
            {manualBusy && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />}
            {manualBusy ? 'Ajout en cours…' : 'Ajouter cet appareil'}
          </button>
        </section>
      )}

      {mode === 'detecter' && (<>
      {/* Carte principale */}
      <section
        className={`bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] rounded-[20px] p-5 border ${active ? 'border-[var(--mg-warning-border)]' : 'border-[var(--mg-border)] dark:border-[var(--mg-border)]'}`}
        
      >
        <div className="flex flex-col gap-3">
          {!active ? (
            <>
              <span className="inline-flex items-center gap-2 w-fit px-3 py-1.5 rounded-full bg-[var(--mg-success-soft)] border border-[var(--mg-success-border)] text-[var(--mg-success)] text-[12px] font-extrabold">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                Wi-Fi protégé par la liste blanche
              </span>
              <div className="relative mx-auto my-3 w-[124px] h-[124px]" aria-hidden="true">
                <span className="absolute inset-0 rounded-full border border-[var(--mg-accent-border)]" />
                <span className="absolute inset-4 rounded-full border border-[var(--mg-accent-border)]" />
                <span className="absolute inset-8 rounded-full border border-[var(--mg-accent-border)]" />
                <span className="absolute top-1/2 left-1/2 inline-flex w-14 h-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] border border-[var(--mg-accent-border)]">
                  <Wifi className="w-7 h-7" />
                </span>
              </div>
              <h2 className="text-[22px] font-extrabold tracking-tight text-center text-[var(--mg-ink)] dark:text-[var(--mg-ink)]">Connecter un appareil</h2>
              <p className="text-[14px] leading-[1.5] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">
                En fonctionnement normal, la box bloque tout appareil inconnu. Ouvrez temporairement le Wi-Fi pour repérer le nouvel équipement et l'autoriser en un clic.
              </p>

              <div className="flex items-center justify-between gap-3 mt-1">
                <span className="text-[14px] font-bold text-[var(--mg-ink)] dark:text-[var(--mg-ink)]">Durée d'ouverture</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Diminuer la durée"
                    onClick={() => setDuration((d) => Math.max(10, (Math.round(d / 10) * 10) - 10))}
                    className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[var(--mg-ink)] dark:text-[var(--mg-ink)] hover:bg-[var(--mg-surface-hover)] hover:border-[var(--mg-border-strong)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Minus className="w-5 h-5" />
                  </button>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={10}
                      max={600}
                      step={10}
                      value={duration}
                      onChange={(e) => setDuration(Math.max(10, Math.min(600, Number(e.target.value) || 90)))}
                      aria-label="Durée d'ouverture en secondes"
                      className="w-[72px] h-11 text-center text-[22px] font-extrabold text-[var(--mg-ink)] dark:text-[var(--mg-ink)] bg-transparent border-b border-[var(--mg-border)] dark:border-[var(--mg-border)] outline-none"
                    />
                    <span className="text-[14px] font-bold text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">s</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Augmenter la durée"
                    onClick={() => setDuration((d) => Math.min(600, (Math.round(d / 10) * 10) + 10))}
                    className="w-11 h-11 inline-flex items-center justify-center rounded-full bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[var(--mg-ink)] dark:text-[var(--mg-ink)] hover:bg-[var(--mg-surface-hover)] hover:border-[var(--mg-border-strong)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => { void handleStart(); }}
                disabled={busy === 'open' || !data.router.connected}
                aria-busy={busy === 'open' || undefined}
                className="mt-1 w-full min-h-[52px] rounded-full bg-[var(--mg-primary)] hover:bg-[var(--mg-primary-hover)] text-white text-[16px] font-extrabold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {busy === 'open' ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <Wifi className="w-5 h-5" aria-hidden="true" />}
                <span>{busy === 'open' ? 'Ouverture…' : 'Ouvrir le Wi-Fi'}</span>
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-2 w-fit px-3 py-1.5 rounded-full bg-[var(--mg-warning-soft)] border border-[var(--mg-warning-border)] text-[var(--mg-warning)] text-[12px] font-extrabold">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                Wi-Fi ouvert : filtrage suspendu
              </span>

              <div className="flex items-end gap-3">
                <div className="text-[56px] leading-none font-extrabold text-[var(--mg-warning)] tabular-nums">{fmt(remainingSec)}</div>
                <div className="pb-1 text-[14px] font-semibold text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">sur {fmt(totalSec)}</div>
              </div>

              <div className="h-[10px] w-full rounded-full bg-[var(--mg-surface-subtle)] overflow-hidden" aria-hidden="true">
                <div className="h-full rounded-full bg-[var(--mg-warning)] transition-[width] duration-300" style={{ width: `${progressPct}%` }} />
              </div>

              <p className="text-[13px] leading-[1.5] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">
                Le filtrage reprend automatiquement à la fin du compte à rebours. Connectez maintenant l'appareil à autoriser.
              </p>

              <button
                type="button"
                onClick={() => { void handleClose(); }}
                disabled={busy === 'close'}
                aria-busy={busy === 'close' || undefined}
                className="w-full min-h-[52px] rounded-full bg-[var(--mg-danger-soft)] border border-[var(--mg-danger-border)] text-[var(--mg-danger)] text-[16px] font-extrabold inline-flex items-center justify-center gap-2 transition-colors hover:brightness-[0.97] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {busy === 'close' ? <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" /> : <X className="w-5 h-5" aria-hidden="true" />}
                <span>{busy === 'close' ? 'Fermeture…' : 'Fermer le Wi-Fi maintenant'}</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* Appareils en attente */}
      <section className="bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] rounded-[20px] p-4 sm:p-5 border border-[var(--mg-border)] dark:border-[var(--mg-border)]" >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-extrabold text-[var(--mg-ink)] dark:text-[var(--mg-ink)]">Appareils en attente</h3>
            <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">Validez ou refusez chaque demande détectée pendant l'ouverture du Wi-Fi.</p>
          </div>
          <span className={`inline-flex items-center justify-center min-w-[32px] h-8 px-2 rounded-full text-[13px] font-extrabold ${pending.length > 0 ? 'bg-[var(--mg-accent-soft)] text-[var(--mg-accent)]' : 'bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-muted)]'}`}>
            {items.filter((d) => d.status === 'pending').length}
          </span>
        </div>

        {items.filter((d) => d.status === 'pending').length === 0 ? (
          <div className="mt-4 border-[1.5px] border-dashed border-[var(--mg-border-strong)] rounded-[12px] p-6 text-center">
            <div className="mx-auto w-12 h-12 rounded-[12px] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-muted)] flex items-center justify-center">
              <Inbox className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="mt-3 text-[15px] font-extrabold text-[var(--mg-ink)] dark:text-[var(--mg-ink)]">Aucun nouvel appareil</p>
            <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">Ouvrez le Wi-Fi ci-dessus puis connectez l'appareil que vous souhaitez autoriser.</p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--mg-ink-muted)]" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher par nom, MAC ou IP"
                aria-label="Rechercher un appareil en attente"
                className="w-full h-12 pl-11 pr-4 rounded-[10px] bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[14px] text-[var(--mg-ink)] dark:text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)] outline-none focus:border-[var(--mg-accent)] focus:ring-2 focus:ring-[var(--mg-focus-ring)]"
              />
            </div>

            {pending.length === 0 ? (
              <p className="text-[13px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] py-2">Aucun appareil trouvé.</p>
            ) : pending.map((item) => (
              <article key={item.key} className="bg-[var(--mg-surface-subtle)] dark:bg-[var(--mg-surface-subtle)] border-[1.5px] border-[var(--mg-accent-border)] dark:border-[var(--mg-accent-border)] rounded-[12px] p-[14px]">
                <div className="flex flex-col gap-[10px]">
                  <div className="flex items-start gap-3">
                    <span className="w-11 h-11 rounded-[12px] bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] flex items-center justify-center shrink-0">
                      <Wifi className="w-[22px] h-[22px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-extrabold text-[var(--mg-ink)] dark:text-[var(--mg-ink)] truncate">{item.name || 'Appareil sans nom'}</p>
                      <p className="text-[12px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] truncate mt-0.5">{(item.vendor || 'Inconnu')}{item.ip ? ` · ${item.ip}` : ''}</p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--mg-success)] shrink-0">
                      <span className="w-2 h-2 rounded-full bg-[var(--mg-success)]" aria-hidden="true" />
                      En ligne
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onCopyMac(item.mac)}
                      className="min-h-[44px] inline-flex items-center gap-2 text-left min-w-0"
                      aria-label={`Copier l'adresse MAC ${item.mac}`}
                      title="Copier la MAC"
                    >
                      <span className="font-mono text-[13px] font-semibold text-[var(--mg-ink)] dark:text-[var(--mg-ink)] truncate">{item.mac}</span>
                      <Copy className="w-4 h-4 text-[var(--mg-ink-muted)] shrink-0" aria-hidden="true" />
                    </button>
                    <span className="text-[12px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] shrink-0">{ago(item.lastSeen) || "détecté à l'instant"}</span>
                  </div>

                  {isPrivateMacUI(item.mac) && (
                    <span className="inline-flex items-center gap-2 w-fit px-2.5 py-1.5 rounded-[10px] bg-[var(--mg-info-soft)] border border-[var(--mg-info-border)] text-[var(--mg-info)] text-[12px] font-semibold">
                      <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      MAC privée probable : vérifiez le nom
                    </span>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => deviceHandlers.onAllow(item)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-[12px] bg-[var(--mg-primary)] text-white text-[14px] font-extrabold"
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Autoriser</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deviceHandlers.onDeny(item)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-[12px] bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[var(--mg-ink)] dark:text-[var(--mg-ink)] text-[14px] font-extrabold"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                      <span>Refuser</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      </>)}
    </div>
  );
}

/* ------------------------------------------------------------------ 6. Programmations */
export function SchedulesView({
  data,
  navigate,
  onCopyMac,
  deviceHandlers,
  onDeleteExpiration,
}: ViewProps & {
  onDeleteExpiration: (item: { mac: string; ssid: string; name: string }) => void;
}) {
  const [query, setQuery] = useState('');
  const items = buildDeviceItems(data);

  const scheduledRows = filterItems(
    [...data.expirations]
      .sort((a, b) => a.expires_at.localeCompare(b.expires_at))
      .map((exp) => ({
        ...exp,
        ssidText: ssidLabel(data.router.ssids, exp.ssid),
      })),
    query,
  );

  const unscheduled = filterItems(items, query, (d) => d.status === 'allowed' && !d.expiration);

  return (
    <div className="space-y-6">
      <section className="mg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 max-w-xl">
            <h2 className="mg-heading-lg">Programmations</h2>
            <p className="mg-body-secondary mt-1.5">
              Planifiez l'heure exacte de coupure automatique d'un appareil ou activez un forfait de 24 h de connexion réelle valable sur une fenêtre de 48 h.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={() => navigate('autorises')}>
            Voir les appareils autorisés
          </Button>
        </div>
      </section>

      <FilterToolbar
        right={
          <span className="text-[13px] font-semibold text-[var(--mg-ink-secondary)] mg-tabular whitespace-nowrap">
            {scheduledRows.length} programmé{scheduledRows.length > 1 ? 's' : ''} · {unscheduled.length} sans limite
          </span>
        }
      >
        <SearchField value={query} onChange={setQuery} placeholder="Rechercher un appareil programmé…" />
      </FilterToolbar>

      <Card title={`Accès programmés (${scheduledRows.length})`} noPadding>
        {scheduledRows.length > 0 ? (
          <div className="mg-table-scroll overflow-x-auto">
            <table className="mg-table w-full border-collapse">
              <thead>
                <tr>
                  <th>Appareil</th>
                  <th>Type</th>
                  <th>Réseau</th>
                  <th>Fin prévue</th>
                  <th className="text-right">Temps restant</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {scheduledRows.map((exp) => {
                  const ended = Boolean(exp.expired || exp.consumed);
                  const isForfait = Boolean(exp.forfait);
                  const budgetH = Math.round((exp.budget_seconds || 0) / 3600);
                  const itemRef: DeviceItem = items.find(
                    (d) => d.mac === exp.mac && d.ssid === exp.ssid,
                  ) || {
                    key: `${exp.mac}|${exp.ssid}`,
                    mac: exp.mac,
                    ssid: exp.ssid,
                    name: exp.name,
                    vendor: exp.vendor || '',
                    ip: '',
                    status: ended ? 'expired' : 'allowed',
                    online: false,
                    firstSeen: '',
                    lastSeen: '',
                    isPrivateMac: false,
                    isRoaming: false,
                    authorizedBands: [],
                    ssidText: exp.ssidText,
                    expiration: exp,
                  };

                  return (
                    <tr key={`${exp.mac}-${exp.ssid}`}>
                      <td>
                        <div className="min-w-[180px]">
                          <div className="text-[13.5px] font-semibold text-[var(--mg-ink)]">
                            {exp.name || exp.mac}
                          </div>
                          <div className="mg-mono text-[11.5px] text-[var(--mg-ink-muted)] mt-0.5">
                            {exp.mac}
                          </div>
                        </div>
                      </td>
                      <td className="text-[13px] whitespace-nowrap">
                        {isForfait ? (
                          <SemanticText tone="info">Forfait {budgetH} h / 48 h</SemanticText>
                        ) : (
                          <span className="text-[var(--mg-ink-secondary)]">Date fixe</span>
                        )}
                      </td>
                      <td className="text-[13px] text-[var(--mg-ink-secondary)] whitespace-nowrap">
                        {exp.ssidText}
                      </td>
                      <td className="text-[13px] text-[var(--mg-ink)] whitespace-nowrap mg-tabular">
                        {formatDateTime(exp.expires_at)}
                      </td>
                      <td className="text-right text-[13px] whitespace-nowrap mg-tabular">
                        {ended ? (
                          <SemanticText tone="muted">Atteinte</SemanticText>
                        ) : (
                          <SemanticText tone="warning">{remaining(exp.remaining_seconds)}</SemanticText>
                        )}
                      </td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deviceHandlers.onExpiration(itemRef)}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Modifier</span>
                          </Button>
                          <ActionMenu
                            label={`Plus d'actions pour ${exp.name || exp.mac}`}
                            items={[
                              ...(isForfait
                                ? [
                                    {
                                      label: 'Réinitialiser le forfait',
                                      icon: RotateCcw,
                                      onClick: () => deviceHandlers.onForfait(itemRef),
                                    },
                                  ]
                                : []),
                              {
                                label: 'Supprimer la programmation',
                                icon: Trash2,
                                tone: 'danger',
                                dividerBefore: isForfait,
                                onClick: () =>
                                  onDeleteExpiration({
                                    mac: exp.mac,
                                    ssid: exp.ssid,
                                    name: exp.name,
                                  }),
                              },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Aucune programmation"
            text="Choisissez un appareil sans limite ci-dessous pour planifier une fin d'accès."
          />
        )}
      </Card>

      <Card
        title={`Appareils sans limite (${unscheduled.length})`}
        subtitle="Ces appareils restent autorisés tant que vous ne définissez pas d'échéance"
        noPadding
      >
        {unscheduled.length > 0 ? (
          <div className="mg-table-scroll overflow-x-auto">
            <table className="mg-table w-full border-collapse">
              <thead>
                <tr>
                  <th>Appareil</th>
                  <th>Réseau</th>
                  <th className="text-right">Programmer</th>
                </tr>
              </thead>
              <tbody>
                {unscheduled.map((item) => (
                  <tr key={item.key}>
                    <td>
                      <DeviceIdentity item={item} onCopyMac={onCopyMac} />
                    </td>
                    <td className="text-[13px] text-[var(--mg-ink-secondary)] whitespace-nowrap">
                      {item.ssidText}
                    </td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => deviceHandlers.onExpiration(item)}
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>Fin d'accès</span>
                        </Button>
                        <Button
                          variant="success-soft"
                          size="sm"
                          onClick={() => deviceHandlers.onForfait(item)}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Forfait 24 h / 48 h</span>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-5 mg-body-secondary">
            Tous les appareils autorisés disposent déjà d'une programmation.
          </p>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ 7. Surveillance */
export function MonitoringView({
  data,
  navigate,
  suspicionHandlers,
}: ViewProps & {
  suspicionHandlers: SuspicionHandlers;
}) {
  const [suspFilter, setSuspFilter] = useState<'active' | 'handled' | 'all'>('active');
  const [showTtlInfo, setShowTtlInfo] = useState(false);

  const allSuspicions = data.tethering_suspicions || [];
  const activeSuspicions = getActiveSuspicions(allSuspicions);
  const handledSuspicions = allSuspicions.filter(
    (s) => s.status === 'quarantined' || s.status === 'blocked' || s.status === 'dismissed',
  );
  const visibleSuspicions =
    suspFilter === 'active'
      ? activeSuspicions
      : suspFilter === 'handled'
        ? handledSuspicions
        : allSuspicions;
  const detectionEnabled = data.tethering_settings?.enabled ?? true;
  const nameByMac = new Map<string, string>();
  for (const d of data.devices) {
    if (d.name) nameByMac.set(d.mac, d.name);
  }

  const rows = Object.values(data.traffic).sort((a, b) => b.total_bytes - a.total_bytes);
  const maxTotal = Math.max(1, ...rows.map((r) => r.total_bytes));
  const trafficAvailable = data.traffic_source === 'capture' || data.traffic_source === 'routeur';
  const trafficSourceLabel =
    data.traffic_source === 'capture'
      ? 'Capture locale'
      : data.traffic_source === 'routeur'
        ? 'Compteurs de la box'
        : 'Indisponible';
  const alertCount = data.tethering.active ? 1 : 0;


  return (
    <div className="space-y-4 pb-4 max-w-[760px] mx-auto">
      {/* 1. Vue d'ensemble */}
      <div className="grid grid-cols-2 gap-[10px]">
        <div className="rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-[8px] bg-[var(--mg-success-soft)] text-[var(--mg-success)] flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="text-[12px] font-medium text-[var(--mg-ink-secondary)] truncate">Moteur</span>
          </div>
          <div className="mt-2 flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${data.monitor.enabled ? 'bg-[var(--mg-success)]' : 'bg-[var(--mg-neutral-solid)]'}`} aria-hidden="true" />
            <span className={`text-[16px] font-extrabold truncate ${data.monitor.enabled ? 'text-[var(--mg-success)]' : 'text-[var(--mg-ink-secondary)]'}`}>
              {data.monitor.enabled ? 'Active' : 'Suspendue'}
            </span>
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${data.router.connected ? 'bg-[var(--mg-success-soft)] text-[var(--mg-success)]' : 'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)]'}`}>
              <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="text-[12px] font-medium text-[var(--mg-ink-secondary)] truncate">Session box</span>
          </div>
          <div className="mt-2 flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${data.router.connected ? 'bg-[var(--mg-success)]' : 'bg-[var(--mg-danger)]'}`} aria-hidden="true" />
            <span className={`text-[16px] font-extrabold truncate ${data.router.connected ? 'text-[var(--mg-success)]' : 'text-[var(--mg-danger)]'}`}>
              {data.router.connected ? 'Ouverte' : 'Fermée'}
            </span>
          </div>
        </div>

        <div className={`rounded-[12px] border bg-[var(--mg-surface)] p-3 min-w-0 ${trafficAvailable ? 'border-[var(--mg-border)]' : 'border-[var(--mg-warning-border)]'}`}>
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${trafficAvailable ? 'bg-[var(--mg-success-soft)] text-[var(--mg-success)]' : 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)]'}`}>
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="text-[12px] font-medium text-[var(--mg-ink-secondary)] truncate">Source du trafic</span>
          </div>
          <div className="mt-2 flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${trafficAvailable ? 'bg-[var(--mg-success)]' : 'bg-[var(--mg-warning)]'}`} aria-hidden="true" />
            <span className={`text-[16px] font-extrabold truncate ${trafficAvailable ? 'text-[var(--mg-success)]' : 'text-[var(--mg-warning)]'}`}>
              {trafficAvailable ? 'Disponible' : 'Indisponible'}
            </span>
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 ${alertCount > 0 ? 'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)]' : 'bg-[var(--mg-success-soft)] text-[var(--mg-success)]'}`}>
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="text-[12px] font-medium text-[var(--mg-ink-secondary)] truncate">Alertes conso.</span>
          </div>
          <div className="mt-2 flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${alertCount > 0 ? 'bg-[var(--mg-danger)]' : 'bg-[var(--mg-success)]'}`} aria-hidden="true" />
            <span className={`text-[16px] font-extrabold truncate ${alertCount > 0 ? 'text-[var(--mg-danger)]' : 'text-[var(--mg-success)]'}`}>
              {alertCount > 0 ? String(alertCount) : 'Aucune'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Partage de connexion suspect */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Partage de connexion suspect</h2>
              <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
                Analyse comportementale 100 % locale dans l'application, sans lecture TTL ni matériel supplémentaire.
              </p>
            </div>
            <span className="shrink-0 inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-full bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] border border-[var(--mg-accent-border)] text-[12px] font-extrabold">
              {activeSuspicions.length}
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {([
              { key: 'active' as const, label: 'Actifs', count: activeSuspicions.length },
              { key: 'handled' as const, label: 'Traités', count: handledSuspicions.length },
              { key: 'all' as const, label: 'Tous', count: allSuspicions.length },
            ]).map((tab) => {
              const active = suspFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSuspFilter(tab.key)}
                  className={`min-h-[56px] rounded-[10px] border px-2 py-2 flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2 ${
                    active
                      ? 'bg-[var(--mg-primary)] border-[var(--mg-primary)] text-white'
                      : 'bg-[var(--mg-surface)] border-[var(--mg-border)] text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-subtle)]'
                  }`}
                >
                  <span className={`text-[18px] leading-none font-extrabold mg-tabular ${active ? 'text-white' : 'text-[var(--mg-ink)]'}`}>{tab.count}</span>
                  <span className={`text-[11px] font-semibold ${active ? 'text-white/80' : 'text-[var(--mg-ink-secondary)]'}`}>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <Button
            variant="primary"
            size="lg"
            block
            onClick={suspicionHandlers.onScan}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Analyser</span>
          </Button>

          <div className="rounded-[10px] border border-[var(--mg-info-border)] bg-[var(--mg-info-soft)] overflow-hidden">
            <button
              type="button"
              aria-expanded={showTtlInfo}
              onClick={() => setShowTtlInfo((v) => !v)}
              className="w-full flex items-center gap-2.5 px-3.5 py-3 text-left cursor-pointer"
            >
              <Info className="w-4 h-4 text-[var(--mg-info)] shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0 text-[13px] font-bold text-[var(--mg-info)]">Estimation sans TTL</span>
              <ChevronDown className={`w-4 h-4 text-[var(--mg-info)] shrink-0 transition-transform ${showTtlInfo ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {showTtlInfo && (
              <div className="px-3.5 pb-3.5 pl-10">
                <p className="text-[13px] leading-snug text-[var(--mg-info)] break-words">
                  Sur un téléphone seul avec une box Huawei, les paquets TTL ne sont pas accessibles. Ce score combine volume, écart à la médiane, profil mobile, ratio d'envoi et répétitions. Aucune coupure n'est appliquée sans votre confirmation.
                </p>
              </div>
            )}
          </div>

          {!detectionEnabled ? (
            <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)]">
              La détection de partage est actuellement désactivée dans les paramètres.
            </p>
          ) : !trafficAvailable ? (
            <div className="rounded-[12px] border border-dashed border-[var(--mg-border-strong)] bg-[var(--mg-surface-subtle)] p-5 text-center">
              <p className="text-[14px] font-extrabold text-[var(--mg-ink)]">Analyse indisponible</p>
              <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">
                Aucune source de trafic : impossible de détecter un partage pour le moment.
              </p>
            </div>
          ) : visibleSuspicions.length > 0 ? (
            <div className="space-y-3">
              {visibleSuspicions.map((s) => {
                const risk = RISK_META[s.level];
                const st = SUSPICION_STATUS_META[s.status];
                const sample = (data.traffic as any)[s.mac] || (data.traffic as any)[s.mac.toUpperCase()];
                const isHandled = s.status === 'quarantined' || s.status === 'blocked' || s.status === 'dismissed';
                const riskBadgeClass =
                  s.level === 'high'
                    ? 'bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] border-[var(--mg-danger-border)]'
                    : s.level === 'medium'
                      ? 'bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] border-[var(--mg-warning-border)]'
                      : 'bg-[var(--mg-info-soft)] text-[var(--mg-info)] border-[var(--mg-info-border)]';
                return (
                  <article key={s.id} className="rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] p-4 space-y-3 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-extrabold text-[var(--mg-ink)] break-words">{s.name}</span>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-extrabold ${riskBadgeClass}`}>
                            {risk.label} · {s.score}/100
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full border border-[var(--mg-border)] bg-[var(--mg-surface)] text-[11px] font-bold text-[var(--mg-ink-secondary)]">
                            {st.label}
                          </span>
                        </div>
                        <p className="mt-1 text-[12px] font-mono text-[var(--mg-ink-secondary)] break-all">{s.mac}{s.ip ? ` · ${s.ip}` : ''}</p>
                        <p className="mt-1 text-[12.5px] text-[var(--mg-ink-secondary)] mg-tabular">
                          Total {formatBytes(s.totalBytes)}
                          {sample ? ` (↓ ${formatBytes(sample.rx_bytes)} / ↑ ${formatBytes(sample.tx_bytes)})` : ''}
                          {' · '}Vu {ago(s.lastDetectedAt)}
                        </p>
                      </div>
                      <div className="w-28 shrink-0 pt-1">
                        <div className="h-2 rounded-full bg-[var(--mg-border)] overflow-hidden">
                          <div className={`h-full rounded-full transition-all duration-300 ${risk.barClass}`} style={{ width: `${Math.min(100, s.score)}%` }} />
                        </div>
                      </div>
                    </div>

                    {s.signals.length > 0 && (
                      <ul className="grid grid-cols-1 gap-2">
                        {s.signals.map((sig) => (
                          <li key={`${s.id}-${sig.code}`} className="px-3 py-2 rounded-[12px] bg-[var(--mg-surface)] border border-[var(--mg-border)] text-[12.5px] leading-snug">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-semibold text-[var(--mg-ink)]">{sig.label}</span>
                              <span className="text-[11.5px] font-semibold text-[var(--mg-accent)]">+{sig.weight} pts</span>
                            </div>
                            <p className="text-[var(--mg-ink-secondary)] mt-0.5 break-words">{sig.detail}</p>
                          </li>
                        ))}
                      </ul>
                    )}

                    {s.note && <p className="text-[12.5px] italic text-[var(--mg-ink-muted)]">Note : {s.note}</p>}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!isHandled ? (
                        <>
                          <Button variant="secondary" size="sm" onClick={() => suspicionHandlers.onWarn(s)}>
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Avertir</span>
                          </Button>
                          <Button variant="warning-soft" size="sm" onClick={() => suspicionHandlers.onLimit(s)}>
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Limiter 1 h</span>
                          </Button>
                          <Button variant="danger-soft" size="sm" onClick={() => suspicionHandlers.onQuarantine(s)}>
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Quarantaine</span>
                          </Button>
                          <Button variant="danger" size="sm" onClick={() => suspicionHandlers.onBlock(s)}>
                            <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Bloquer</span>
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => suspicionHandlers.onDismiss(s)}>
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ignorer</span>
                          </Button>
                        </>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => suspicionHandlers.onReopen(s)}>
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Rouvrir le suivi</span>
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-[12px] border border-dashed border-[var(--mg-border-strong)] bg-[var(--mg-surface-subtle)] p-5 text-center">
              <p className="text-[14px] font-extrabold text-[var(--mg-ink)]">Aucun partage suspect détecté</p>
              <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">
                {suspFilter === 'active'
                  ? 'Aucun appareil actif ne dépasse les seuils comportementaux configurés.'
                  : 'Aucun élément dans cette catégorie.'}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 3. Consommation par appareil */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Consommation par appareil</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">Source : {trafficSourceLabel.toLowerCase()}</p>
        </div>
        <div className="p-4 sm:p-5">
          {rows.length > 0 ? (
            <div className="space-y-3">
              {rows.map((row) => {
                const pct = Math.max(2, Math.round((row.total_bytes / maxTotal) * 100));
                const label = nameByMac.get(row.mac) || row.mac;
                return (
                  <div key={row.mac} className="space-y-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-[var(--mg-ink)] truncate">{label}</p>
                        <p className="text-[11.5px] font-mono text-[var(--mg-ink-muted)] break-all">{row.mac}</p>
                      </div>
                      <div className="shrink-0 text-right text-[12px] text-[var(--mg-ink-secondary)] mg-tabular">
                        <p className="font-extrabold text-[var(--mg-ink)]">{formatBytes(row.total_bytes)}</p>
                        <p>↓ {formatBytes(row.rx_bytes)} · ↑ {formatBytes(row.tx_bytes)}</p>
                      </div>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--mg-border)] overflow-hidden">
                      <div className="h-full rounded-full bg-[var(--mg-primary)]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-[10px] border border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] p-4">
              <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)]">Aucun compteur de trafic disponible pour le moment.</p>
            </div>
          )}
        </div>
      </section>


      {/* 4. Alerte de consommation élevée */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Alerte de consommation élevée</h2>
        </div>
        <div className="p-4 sm:p-5 space-y-3">
          {data.tethering.active ? (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[var(--mg-danger-border)] bg-[var(--mg-danger-soft)] p-3.5 text-[var(--mg-danger)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[14px] font-extrabold text-[var(--mg-danger)] break-words">{data.tethering.name || data.tethering.mac}</p>
                <p className="mt-1 text-[13px] leading-snug break-words">{data.tethering.detail}</p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[var(--mg-success-border)] bg-[var(--mg-success-soft)] p-3.5 text-[var(--mg-success)]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-[13px] leading-snug font-semibold">Aucune alerte de consommation en cours.</p>
            </div>
          )}
          <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
            Seuil configuré : <span className="font-extrabold text-[var(--mg-ink)] mg-tabular">{data.heavy_usage_threshold_mb} Mo</span> par intervalle de surveillance (notification uniquement, sans coupure).{' '}
            <button
              type="button"
              onClick={() => navigate('parametres')}
              className="font-bold text-[var(--mg-accent)] underline underline-offset-2 cursor-pointer"
            >
              Modifier le seuil
            </button>
          </p>
        </div>
      </section>

      {/* 5. Moteur de surveillance */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Moteur de surveillance</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">Vérification périodique automatique</p>
        </div>
        <div className="px-4 sm:px-5">
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2 border-b border-[var(--mg-surface-subtle)]">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Dernier passage</span>
            <span className="text-[14px] font-extrabold text-[var(--mg-ink)] text-right break-words">
              {data.monitor.last_run ? `${ago(data.monitor.last_run)} (${formatTime(data.monitor.last_run)})` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2 border-b border-[var(--mg-surface-subtle)]">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Intervalle</span>
            <span className="text-[14px] font-extrabold text-[var(--mg-ink)] text-right">{data.monitor.interval} secondes</span>
          </div>
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Dernière erreur</span>
            <span className={`text-[14px] font-extrabold text-right break-words ${data.monitor.last_error ? 'text-[var(--mg-danger)]' : 'text-[var(--mg-ink)]'}`}>
              {data.monitor.last_error || 'Aucune'}
            </span>
          </div>
        </div>
      </section>

      {/* 6. Session avec la box */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Session avec la box</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">Communication locale d'administration</p>
        </div>
        <div className="px-4 sm:px-5">
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2 border-b border-[var(--mg-surface-subtle)]">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Filtrage</span>
            <span className="text-[14px] font-extrabold text-[var(--mg-ink)]">{data.router.filter.enabled ? 'Actif' : 'Inactif'}</span>
          </div>
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Réseaux lus</span>
            <span className="text-[14px] font-extrabold text-[var(--mg-ink)] mg-tabular">{data.router.ssids.length}</span>
          </div>
        </div>
        <div className="px-4 sm:px-5 pb-4 sm:pb-5 pt-1">
          <p className="text-[12.5px] text-[var(--mg-ink-secondary)]">La connexion et la déconnexion se font dans <button type="button" onClick={() => navigate('parametres')} className="font-bold text-[var(--mg-accent)] underline underline-offset-2 cursor-pointer">Paramètres</button>.</p>
        </div>
      </section>

      {/* 7. Source du trafic */}
      <section className="rounded-[18px] border border-[var(--mg-border)] bg-[var(--mg-surface)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Source du trafic</h2>
          {!trafficAvailable && (
            <p className="mt-2 text-[13px] text-[var(--mg-warning)]">
              Source du trafic indisponible : <button type="button" onClick={() => navigate('diagnostic')} className="font-bold text-[var(--mg-accent)] underline underline-offset-2 cursor-pointer">voir le diagnostic</button>.
            </p>
          )}
        </div>
        <div className="px-4 sm:px-5">
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2 border-b border-[var(--mg-surface-subtle)]">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Appareils mesurés</span>
            <span className="text-[14px] font-extrabold text-[var(--mg-ink)] mg-tabular">{rows.length}</span>
          </div>
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2 border-b border-[var(--mg-surface-subtle)]">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Paquets analysés</span>
            <span className="text-[14px] font-extrabold text-[var(--mg-ink)] mg-tabular">{data.capture.packets.toLocaleString('fr-FR')}</span>
          </div>
          <div className="flex items-center justify-between gap-4 min-h-[44px] py-2">
            <span className="text-[14px] text-[var(--mg-ink-secondary)]">Capture locale</span>
            <span className={`text-[14px] font-extrabold ${data.capture.running ? 'text-[var(--mg-success)]' : 'text-[var(--mg-ink-muted)]'}`}>
              {data.capture.running ? 'Active' : 'Inactive'}
            </span>
          </div>
        </div>
        {!trafficAvailable && (
          <div className="px-4 sm:px-5 pb-4 sm:pb-5">
            <div className="mt-1 flex items-start gap-2.5 rounded-[10px] border border-[var(--mg-warning-border)] bg-[var(--mg-warning-soft)] p-3.5 text-[var(--mg-warning)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-[13px] leading-snug break-words">
                Aucune source de trafic : la consommation par appareil et la détection de partage ne peuvent pas être mesurées pour le moment.
              </p>
            </div>
          </div>
        )}
      </section>

    </div>
  );
}

/* ------------------------------------------------------------------ 8. Historique */
const HISTORY_FILTERS: Array<{ value: 'all' | EventAction; label: string }> = [
  { value: 'all', label: 'Tout' },
  { value: 'allowed', label: 'Autorisés' },
  { value: 'denied', label: 'Refusés' },
  { value: 'blocked', label: 'Bloqués' },
  { value: 'removed', label: 'Retirés' },
  { value: 'expired', label: 'Expirés' },
  { value: 'tethering', label: 'Alertes' },
];

export function HistoryView({ data }: ViewProps) {
  const [query, setQuery] = useState('');
  const [action, setAction] = useState<'all' | EventAction>('all');

  const needle = norm(query);
  const filtered = data.events.filter((ev) => {
    if (action !== 'all' && ev.action !== action) return false;
    if (!needle) return true;
    const label = EVENT_META[ev.action]?.label || ev.action;
    return norm(`${label} ${ev.detail ?? ''} ${ev.name ?? ''} ${ev.mac ?? ''} ${ev.ssid ?? ''}`).includes(needle);
  });

  const eventGroups: Array<{ key: string; label: string; events: typeof filtered }> = [];
  for (const ev of filtered) {
    const date = ev.ts ? new Date(ev.ts) : null;
    const valid = Boolean(date && !Number.isNaN(date.getTime()));
    const key = valid && date ? `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` : 'sans-date';
    let group = eventGroups.find((g) => g.key === key);
    if (!group) {
      const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const now = new Date();
      const yesterday = new Date(now);
      yesterday.setDate(now.getDate() - 1);
      const rawLabel = !valid || !date
        ? 'Sans date'
        : startOf(date) === startOf(now)
          ? "Aujourd'hui"
          : startOf(date) === startOf(yesterday)
            ? 'Hier'
            : new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(date);
      group = { key, label: rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1), events: [] };
      eventGroups.push(group);
    }
    group.events.push(ev);
  }

  return (
    <div className="space-y-5">
      <ViewHead
        title="Historique"
        subtitle={`Journal chronologique des ${data.events.length} dernières actions effectuées sur votre Wi-Fi.`}
      />

      <FilterToolbar
        right={
          <SegmentedControl<'all' | EventAction>
            label="Filtrer par type d'événement"
            value={action}
            onChange={setAction}
            options={HISTORY_FILTERS}
          />
        }
      >
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Rechercher un événement, un nom ou une MAC…"
        />
      </FilterToolbar>

      <Card>
        {filtered.length > 0 ? (
          <div className="space-y-6">
            {eventGroups.map((group) => (
              <div key={group.key}>
                <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--mg-ink-muted)]">{group.label}</h3>
                <div className="mt-1">
                  {group.events.map((ev) => (
                    <EventRow key={ev.id} event={ev} ssids={data.router.ssids} showFullDate />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="Aucun résultat"
            text="Aucun événement ne correspond à votre recherche ou au filtre sélectionné."
          />
        )}
      </Card>
    </div>
  );
}
