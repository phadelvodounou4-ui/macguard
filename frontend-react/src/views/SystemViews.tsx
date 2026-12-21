import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  KeyRound,
  Lock,
  LogOut,
  Power,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react';
import type { MacGuardState, TetheringSettings, ThemeMode } from '../types';
import { DEFAULT_TETHERING_SETTINGS, resolveTetheringSettings } from '../utils/tethering';
import { api, getApiBaseUrl, type RawCredentials } from '../api/macguard';
import { bandLabel, copyToClipboard, getDeviceStats } from '../utils/format';
import {
  Button,
  Card,
  InlineAlert,
  KeyValueGrid,
  KpiCard,
  SemanticText,
  ViewHead,
} from '../components/ui';
import type { ViewProps } from './OverviewViews';

/* ------------------------------------------------------------------ 10. Sécurité */
export function SecurityView({
  data,
  onLogout,
  fetchCredentials,
  notify,
}: ViewProps & {
  onLogout: () => void;
  fetchCredentials: () => Promise<RawCredentials>;
  notify: (msg: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [credentials, setCredentials] = useState<RawCredentials | null>(null);
  const [loadingCreds, setLoadingCreds] = useState(false);
  const [credsError, setCredsError] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [confirmReveal, setConfirmReveal] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);

  useEffect(() => {
    if (!revealed) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [revealed]);

  useEffect(() => {
    if (!revealed || secondsLeft > 0) return;
    setRevealed(false);
    setCredentials(null);
  }, [revealed, secondsLeft]);

  // Masquer les valeurs sensibles à la sortie de l'écran / de la page.
  useEffect(() => {
    const hide = () => {
      setRevealed(false);
      setCredentials(null);
      setSecondsLeft(0);
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') hide();
    };
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', onVisibility);
      hide();
    };
  }, []);

  const doReveal = async () => {
    if (loadingCreds || revealed) return;
    setLoadingCreds(true);
    setCredsError('');
    try {
      const creds = await fetchCredentials();
      setCredentials(creds);
      setSecondsLeft(30);
      setRevealed(true);
      notify('Identifiants affichés temporairement pendant 30 secondes.', 'warning');
    } catch (err) {
      const message =
        err instanceof Error && err.message ? err.message : 'Impossible de lire les identifiants.';
      setCredsError(message);
      notify(message, 'error');
    } finally {
      setLoadingCreds(false);
    }
  };

  const hideNow = () => {
    setRevealed(false);
    setCredentials(null);
    setSecondsLeft(0);
  };

  const copyValue = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify(`${label} copié.`, 'success');
    } catch {
      notify('Copie impossible sur cet appareil.', 'error');
    }
  };

  const webPassword = credentials
    ? credentials.web_password ||
      (credentials.web_password_hidden
        ? 'non divulgué depuis cet appareil (visible uniquement sur le PC)'
        : 'non défini dans .env')
    : '';
  const routerPassword = credentials
    ? credentials.router_password ||
      (credentials.router_password_hidden
        ? 'non divulgué depuis cet appareil (visible uniquement sur le PC)'
        : 'non défini dans .env')
    : '';
  const serverOrigin = getApiBaseUrl() || window.location.host || '127.0.0.1:8080';

  const credentialRows = [
    { label: 'Mot de passe MacGuard', value: webPassword },
    { label: 'Utilisateur de la box', value: credentials?.router_username || '—' },
    { label: 'Mot de passe de la box', value: routerPassword },
  ];

  return (
    <div className="space-y-4 pb-4 max-w-[760px] mx-auto" style={{ fontFamily: 'Manrope, sans-serif' }}>
      <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
        Vérifiez la posture de sécurité de MacGuard et gérez l'accès à la session d'administration.
      </p>

      {/* 1. Compte administrateur */}
      <section className="rounded-[20px] border border-[var(--mg-border)] bg-[var(--mg-surface)] shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Compte administrateur</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">Session locale protégée</p>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-12 h-12 rounded-full bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] flex items-center justify-center shrink-0">
              <User className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[16px] leading-tight font-extrabold text-[var(--mg-ink)]">Administrateur local</p>
              <div className="mt-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--mg-success-soft)] text-[var(--mg-success)] border border-[var(--mg-success-border)] text-[11px] font-extrabold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--mg-success)]" aria-hidden="true" />
                  Session protégée
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-[14px] border border-[var(--mg-border)] overflow-hidden">
            <button
              type="button"
              aria-expanded={detailsOpen}
              aria-controls="mg-security-details"
              onClick={() => setDetailsOpen((v) => !v)}
              className="w-full min-h-[44px] flex items-center justify-between gap-3 px-3.5 py-2.5 text-left cursor-pointer hover:bg-[var(--mg-surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mg-accent)]"
            >
              <span className="text-[14px] font-bold text-[var(--mg-ink)]">Détails techniques</span>
              <ChevronDown className={`w-4 h-4 text-[var(--mg-ink-secondary)] shrink-0 transition-transform ${detailsOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {detailsOpen && (
              <div id="mg-security-details" className="border-t border-[var(--mg-surface-subtle)] px-3.5">
                {[
                  { label: 'Profil', value: 'Administrateur local', mono: false },
                  { label: 'Authentification', value: 'Mot de passe défini dans .env', mono: false },
                  { label: 'Session', value: 'Cookie HttpOnly ou jeton Bearer', mono: false },
                  { label: 'Serveur', value: serverOrigin, mono: true },
                ].map((row, idx, arr) => (
                  <div
                    key={row.label}
                    className={`flex items-start justify-between gap-4 min-h-[44px] py-2.5 ${idx < arr.length - 1 ? 'border-b border-[var(--mg-surface-subtle)]' : ''}`}
                  >
                    <span className="text-[14px] text-[var(--mg-ink-secondary)] shrink-0">{row.label}</span>
                    <span className={`text-[14px] font-semibold text-[var(--mg-ink)] text-right break-words min-w-0 ${row.mono ? 'font-mono text-[12.5px]' : ''}`}>
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className="text-[12.5px] leading-snug text-[var(--mg-ink-secondary)] break-words">
            Modifiez <code className="px-1.5 py-0.5 rounded-[6px] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink)] font-mono text-[11.5px]">WEB_PASSWORD</code> dans{' '}
            <code className="px-1.5 py-0.5 rounded-[6px] bg-[var(--mg-surface-subtle)] text-[var(--mg-ink)] font-mono text-[11.5px]">.env</code> puis redémarrez MacGuard pour changer le mot de passe.
          </p>

          <button
            type="button"
            onClick={() => setConfirmLogout(true)}
            disabled={logoutBusy}
            className="inline-flex items-center justify-center gap-2 w-full min-h-[48px] rounded-[14px] border border-[var(--mg-danger-border)] bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] text-[14px] font-bold cursor-pointer transition-all duration-150 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-danger)] focus-visible:ring-offset-2"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Fermer ma session</span>
          </button>
        </div>
      </section>

      {/* 2. Posture de sécurité */}
      <section className="rounded-[20px] border border-[var(--mg-border)] bg-[var(--mg-surface)] shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Posture de sécurité</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">Contrôles actifs sur ce poste</p>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-[10px] bg-[var(--mg-success-soft)] text-[var(--mg-success)] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold text-[var(--mg-ink)]">Accès limité à ce poste</p>
              <p className="mt-0.5 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">Interface accessible sur le réseau local — utilisez un mot de passe robuste.</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-[10px] bg-[var(--mg-success-soft)] text-[var(--mg-success)] flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold text-[var(--mg-ink)]">Protection CSRF et cookies stricts</p>
              <p className="mt-0.5 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">Les requêtes POST vérifient l'origine et la session expire automatiquement après 12 h.</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-[10px] bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold text-[var(--mg-ink)]">Session unique sur la box</p>
              <p className="mt-0.5 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">Évitez d'ouvrir simultanément l'interface d'administration sur le PC et un téléphone.</p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Mots de passe configurés */}
      <section className="rounded-[20px] border border-[var(--mg-border)] bg-[var(--mg-surface)] shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)]">
          <h2 className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Mots de passe configurés</h2>
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)]">Affichage temporaire (30 s)</p>
        </div>
        <div className="p-4 sm:p-5 space-y-4">
          <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
            Réservé aux accès directs depuis ce PC. Les valeurs se masquent automatiquement à la fin du compte à rebours.
          </p>

          {!revealed ? (
            <button
              type="button"
              onClick={() => setConfirmReveal(true)}
              disabled={loadingCreds}
              className="inline-flex items-center justify-center gap-2 w-full min-h-[48px] rounded-[14px] border border-[var(--mg-warning-border)] bg-[var(--mg-warning-soft)] text-[var(--mg-warning)] text-[14px] font-bold cursor-pointer transition-all duration-150 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-warning)] focus-visible:ring-offset-2"
            >
              <KeyRound className="w-4 h-4" aria-hidden="true" />
              <span>{loadingCreds ? 'Lecture…' : 'Afficher les mots de passe'}</span>
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] font-semibold text-[var(--mg-warning)]">Masquage automatique dans {secondsLeft} s</p>
                <button
                  type="button"
                  onClick={hideNow}
                  className="text-[13px] font-bold text-[var(--mg-accent)] underline underline-offset-2 cursor-pointer"
                >
                  Masquer maintenant
                </button>
              </div>
              <div className="h-2 rounded-full bg-[var(--mg-border)] overflow-hidden" aria-hidden="true">
                <div className="h-full rounded-full bg-[var(--mg-warning)] transition-[width] duration-1000 linear" style={{ width: `${(secondsLeft / 30) * 100}%` }} />
              </div>

              <div className="space-y-3">
                {credentialRows.map((row) => (
                  <div key={row.label} className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-[var(--mg-ink-secondary)] mb-1.5">{row.label}</p>
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1 rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] px-3 py-2.5">
                        <p className="font-mono text-[12.5px] text-[var(--mg-ink)] break-words">{row.value}</p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Copier ${row.label.toLowerCase()}`}
                        onClick={() => { void copyValue(row.value, row.label); }}
                        className="w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-[12px] border border-[var(--mg-border)] bg-[var(--mg-surface)] text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-subtle)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2"
                      >
                        <Copy className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {credsError && !revealed && (
            <div className="flex items-start gap-2.5 rounded-[14px] border border-[var(--mg-warning-border)] bg-[var(--mg-warning-soft)] p-3.5 text-[var(--mg-warning)]" role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-[13px] leading-snug break-words">{credsError}</p>
            </div>
          )}
        </div>
      </section>

      {/* Confirmation affichage mots de passe */}
      {confirmReveal && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0B1120]/55 px-0 sm:px-4" onClick={() => setConfirmReveal(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mg-creds-title"
            aria-describedby="mg-creds-desc"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-5 shadow-2xl"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--mg-border-strong)]" aria-hidden="true" />
            <h3 id="mg-creds-title" className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Afficher les mots de passe ?</h3>
            <p id="mg-creds-desc" className="mt-2 text-[13.5px] leading-relaxed text-[var(--mg-ink-secondary)] break-words">
              Les mots de passe configurés vont s'afficher pendant 30 secondes sur cet écran. Assurez-vous que personne ne regarde votre écran.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" onClick={() => setConfirmReveal(false)} className="w-full" style={{ height: 48, borderRadius: 14 }}>Annuler</Button>
              <button
                type="button"
                onClick={() => { setConfirmReveal(false); void doReveal(); }}
                className="inline-flex items-center justify-center w-full h-12 rounded-[14px] bg-[var(--mg-warning-strong)] text-white text-[14px] font-bold cursor-pointer hover:bg-[var(--mg-warning-strong-hover)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-warning)] focus-visible:ring-offset-2"
              >
                Afficher
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation déconnexion */}
      {confirmLogout && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0B1120]/55 px-0 sm:px-4" onClick={() => setConfirmLogout(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mg-seclogout-title"
            aria-describedby="mg-seclogout-desc"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[var(--mg-border)] bg-[var(--mg-surface)] p-5 shadow-2xl"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--mg-border-strong)]" aria-hidden="true" />
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-[12px] bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 id="mg-seclogout-title" className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]">Fermer la session ?</h3>
                <p id="mg-seclogout-desc" className="mt-2 text-[13.5px] leading-relaxed text-[var(--mg-ink-secondary)] break-words">
                  Vous devrez vous reconnecter pour accéder à MacGuard.
                </p>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button variant="secondary" size="lg" onClick={() => setConfirmLogout(false)} className="w-full" style={{ height: 48, borderRadius: 14 }}>Annuler</Button>
              <button
                type="button"
                onClick={() => { setConfirmLogout(false); setLogoutBusy(true); void Promise.resolve(onLogout()).finally(() => setLogoutBusy(false)); }}
                className="inline-flex items-center justify-center w-full h-12 rounded-[14px] bg-[var(--mg-danger-solid)] text-white text-[14px] font-bold cursor-pointer hover:bg-[var(--mg-danger-solid-hover)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-danger)] focus-visible:ring-offset-2"
              >
                Fermer ma session
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 11. Paramètres */
type SettingsActionResult = { ok: boolean; error?: string };
type SettingsNotice = { tone: 'success' | 'error' | 'info'; text: string };

const SETTINGS_CARD_CLASS =
  'rounded-[20px] border border-[var(--mg-border)] dark:border-[var(--mg-border)] bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] shadow-[0_1px_3px_rgba(17,24,39,0.05)] overflow-hidden';

function parseSettingNumber(value: string): number {
  const text = value.trim().replace(',', '.');
  if (!text) return Number.NaN;
  return Number(text);
}

function formatRatioFr(value: number): string {
  return String(value).replace('.', ',');
}

function SettingsCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={SETTINGS_CARD_CLASS}>
      <div className="px-4 sm:px-5 py-4 border-b border-[var(--mg-border)] dark:border-[var(--mg-border)]">
        <h2 className="text-[16px] leading-tight font-extrabold text-[var(--mg-ink)]">{title}</h2>
        {subtitle ? (
          <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
            {subtitle}
          </p>
        ) : null}
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function SettingsCollapsibleCard({
  id,
  title,
  subtitle,
  summary,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const panelId = `mg-settings-panel-${id}`;
  return (
    <section className={SETTINGS_CARD_CLASS}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="w-full min-h-[64px] flex items-center gap-3 px-4 sm:px-5 py-3.5 text-left cursor-pointer transition-colors hover:bg-[var(--mg-surface-subtle)] dark:hover:bg-[var(--mg-surface-subtle)] active:bg-[var(--mg-surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--mg-accent)]"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] leading-tight font-extrabold text-[var(--mg-ink)]">
            {title}
          </span>
          <span className="block mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] break-words">
            {open ? subtitle : summary}
          </span>
        </span>
        <ChevronDown
          className={`w-5 h-5 shrink-0 text-[var(--mg-ink-secondary)] transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div
          id={panelId}
          className="px-4 sm:px-5 pb-4 sm:pb-5 pt-4 border-t border-[var(--mg-border)] dark:border-[var(--mg-border)] space-y-4"
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

function SettingsNoticeLine({ notice }: { notice: SettingsNotice | null }) {
  if (!notice) return null;
  const isError = notice.tone === 'error';
  const isSuccess = notice.tone === 'success';
  return (
    <p
      role={isError ? 'alert' : 'status'}
      className={`flex items-start gap-2 text-[13px] leading-snug font-semibold break-words ${
        isError
          ? 'text-[var(--mg-danger)]'
          : isSuccess
            ? 'text-[var(--mg-success)]'
            : 'text-[var(--mg-ink-secondary)]'
      }`}
    >
      {isError ? (
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      ) : isSuccess ? (
        <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      ) : null}
      <span className="min-w-0 break-words">{notice.text}</span>
    </p>
  );
}

function SettingsNumberField({
  id,
  label,
  value,
  onChange,
  unit,
  help,
  error,
  disabled = false,
  type = 'number',
  min,
  max,
  step,
  inputMode,
  reserveLabelSpace = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  unit: string;
  help?: string;
  error?: string;
  disabled?: boolean;
  type?: 'number' | 'text';
  min?: number;
  max?: number;
  step?: number | string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  reserveLabelSpace?: boolean;
}) {
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className={`block text-[14px] leading-[1.25] font-extrabold ${
          reserveLabelSpace ? 'min-h-[35px]' : ''
        } ${disabled ? 'text-[var(--mg-ink-muted)] dark:text-[var(--mg-ink-muted)]' : 'text-[var(--mg-ink)]'}`}
      >
        {label}
      </label>
      {help ? (
        <p
          id={helpId}
          className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] break-words"
        >
          {help}
        </p>
      ) : null}
      <div
        className={`mt-2 flex h-12 items-center gap-2 rounded-[14px] border px-3.5 transition-colors ${
          disabled
            ? 'bg-[var(--mg-surface-subtle)] dark:bg-[var(--mg-surface-subtle)] border-[var(--mg-border)] dark:border-[var(--mg-border)]'
            : error
              ? 'bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border-[var(--mg-danger)] focus-within:ring-2 focus-within:ring-[var(--mg-danger)]/15'
              : 'bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border-[var(--mg-border)] dark:border-[var(--mg-border)] focus-within:border-[var(--mg-accent)] focus-within:ring-2 focus-within:ring-[var(--mg-accent)]/15'
        }`}
      >
        <input
          id={id}
          type={type}
          min={type === 'number' ? min : undefined}
          max={type === 'number' ? max : undefined}
          step={type === 'number' ? step : undefined}
          inputMode={inputMode ?? (type === 'number' ? 'numeric' : 'decimal')}
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
          className={`w-full min-w-0 h-full bg-transparent border-0 outline-none px-0 text-[16px] font-bold mg-tabular ${
            disabled
              ? 'text-[var(--mg-ink-muted)] dark:text-[var(--mg-ink-muted)] cursor-not-allowed'
              : 'text-[var(--mg-ink)]'
          }`}
        />
        <span
          className={`shrink-0 rounded-[8px] px-2 py-1 text-[12px] font-bold ${
            disabled
              ? 'bg-[var(--mg-border)] text-[var(--mg-ink-muted)] dark:bg-[var(--mg-border)] dark:text-[var(--mg-ink-muted)]'
              : 'bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)] dark:bg-[var(--mg-surface-subtle)] dark:text-[var(--mg-ink-secondary)]'
          }`}
        >
          {unit}
        </span>
      </div>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 text-[12.5px] leading-snug font-semibold text-[var(--mg-danger)] break-words"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function SettingsView({
  data,
  theme,
  onThemeChange,
  onSaveLimit,
  onSaveThreshold,
  onSaveTetheringSettings,
  onRouterLogin,
  onRouterLogout,
  notify,
  onDirtyChange,
  navigate,
}: ViewProps & {
  theme: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  onSaveLimit: (limit: number) => Promise<SettingsActionResult>;
  onSaveThreshold: (thresholdMb: number) => Promise<SettingsActionResult>;
  onSaveTetheringSettings: (next: TetheringSettings) => Promise<SettingsActionResult>;
  onRouterLogin: () => Promise<SettingsActionResult>;
  onRouterLogout: () => void;
  notify: (message: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const savedTeth = resolveTetheringSettings(data.tethering_settings ?? DEFAULT_TETHERING_SETTINGS);

  const [limitVal, setLimitVal] = useState(String(data.limit.value));
  const [thresholdVal, setThresholdVal] = useState(String(data.heavy_usage_threshold_mb));
  const [limitsSaving, setLimitsSaving] = useState(false);
  const [limitsMsg, setLimitsMsg] = useState<SettingsNotice | null>(null);

  const [tethEnabled, setTethEnabled] = useState(savedTeth.enabled);
  const [tethMedium, setTethMedium] = useState(String(savedTeth.mediumThreshold));
  const [tethHigh, setTethHigh] = useState(String(savedTeth.highThreshold));
  const [tethHeavyMb, setTethHeavyMb] = useState(String(savedTeth.totalHeavyMb));
  const [tethRatio, setTethRatio] = useState(formatRatioFr(savedTeth.ratioMultiplier));
  const [tethRepeat, setTethRepeat] = useState(String(savedTeth.repeatCountThreshold));
  const [tethSaving, setTethSaving] = useState(false);
  const [tethMsg, setTethMsg] = useState<SettingsNotice | null>(null);
  const [tethOpen, setTethOpen] = useState(false);

  const [wifiOpen, setWifiOpen] = useState(false);
  const [wifiRadios, setWifiRadios] = useState<
    Array<{ internal: string; name: string; band: string; enabled: boolean }>
  >([]);
  const [wifiLoading, setWifiLoading] = useState(false);
  const [wifiSaving, setWifiSaving] = useState(false);
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [wifiPass2, setWifiPass2] = useState('');
  const [wifiShow, setWifiShow] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<SettingsNotice | null>(null);
  const [wifiConfirmOpen, setWifiConfirmOpen] = useState(false);

  const [routerBusy, setRouterBusy] = useState(false);
  const [routerMsg, setRouterMsg] = useState<SettingsNotice | null>(null);

  // Synchronise les champs avec les données réelles sans écraser une saisie en cours.
  const prevLimitRef = useRef(data.limit.value);
  const prevThresholdRef = useRef(data.heavy_usage_threshold_mb);
  const prevTethRef = useRef(savedTeth);

  useEffect(() => {
    if (prevLimitRef.current === data.limit.value) return;
    const prev = String(prevLimitRef.current);
    const next = String(data.limit.value);
    prevLimitRef.current = data.limit.value;
    setLimitVal((cur) => (cur.trim() === prev ? next : cur));
  }, [data.limit.value]);

  useEffect(() => {
    if (prevThresholdRef.current === data.heavy_usage_threshold_mb) return;
    const prev = String(prevThresholdRef.current);
    const next = String(data.heavy_usage_threshold_mb);
    prevThresholdRef.current = data.heavy_usage_threshold_mb;
    setThresholdVal((cur) => (cur.trim() === prev ? next : cur));
  }, [data.heavy_usage_threshold_mb]);

  useEffect(() => {
    const prev = prevTethRef.current;
    prevTethRef.current = savedTeth;
    if (prev.enabled !== savedTeth.enabled) {
      setTethEnabled((cur) => (cur === prev.enabled ? savedTeth.enabled : cur));
    }
    if (prev.mediumThreshold !== savedTeth.mediumThreshold) {
      setTethMedium((cur) =>
        parseSettingNumber(cur) === prev.mediumThreshold ? String(savedTeth.mediumThreshold) : cur,
      );
    }
    if (prev.highThreshold !== savedTeth.highThreshold) {
      setTethHigh((cur) =>
        parseSettingNumber(cur) === prev.highThreshold ? String(savedTeth.highThreshold) : cur,
      );
    }
    if (prev.totalHeavyMb !== savedTeth.totalHeavyMb) {
      setTethHeavyMb((cur) =>
        parseSettingNumber(cur) === prev.totalHeavyMb ? String(savedTeth.totalHeavyMb) : cur,
      );
    }
    if (prev.ratioMultiplier !== savedTeth.ratioMultiplier) {
      setTethRatio((cur) =>
        parseSettingNumber(cur) === prev.ratioMultiplier ? formatRatioFr(savedTeth.ratioMultiplier) : cur,
      );
    }
    if (prev.repeatCountThreshold !== savedTeth.repeatCountThreshold) {
      setTethRepeat((cur) =>
        parseSettingNumber(cur) === prev.repeatCountThreshold
          ? String(savedTeth.repeatCountThreshold)
          : cur,
      );
    }
  }, [
    savedTeth.enabled,
    savedTeth.mediumThreshold,
    savedTeth.highThreshold,
    savedTeth.totalHeavyMb,
    savedTeth.ratioMultiplier,
    savedTeth.repeatCountThreshold,
  ]);

  // Compteur : source unique getDeviceStats (même calculateur que l'accueil et le filtrage).
  const stats = getDeviceStats(data);
  const limitValue = Math.max(1, Number(data.limit.value) || 1);
  const used = Math.max(0, Number(stats.used) || 0);
  const overBy = Math.max(0, used - limitValue);
  const isOverLimit = used > limitValue;
  const pct = Math.min(100, Math.round((used / limitValue) * 100));
  const routerMaxPerSsid = Math.max(1, Number(data.limit.router_max_per_ssid) || 8);

  // Limites et alertes
  const limitNumber = parseSettingNumber(limitVal);
  const limitError =
    limitVal.trim() === '' || !Number.isInteger(limitNumber) || limitNumber < 1 || limitNumber > 64
      ? 'Saisissez un nombre entier compris entre 1 et 64.'
      : '';
  const thresholdNumber = parseSettingNumber(thresholdVal);
  const thresholdError =
    thresholdVal.trim() === '' ||
    !Number.isInteger(thresholdNumber) ||
    thresholdNumber < 1 ||
    thresholdNumber > 10000
      ? 'Saisissez un nombre entier compris entre 1 et 10 000 Mo.'
      : '';
  const limitChanged = limitNumber !== data.limit.value;
  const thresholdChanged = thresholdNumber !== data.heavy_usage_threshold_mb;
  const limitsDirty = limitChanged || thresholdChanged;
  const limitsValid = !limitError && !thresholdError;

  // Détection de partage
  const tethMediumNum = parseSettingNumber(tethMedium);
  const tethHighNum = parseSettingNumber(tethHigh);
  const tethHeavyNum = parseSettingNumber(tethHeavyMb);
  const tethRatioNum = parseSettingNumber(tethRatio);
  const tethRepeatNum = parseSettingNumber(tethRepeat);
  const tethErrors = {
    medium:
      Number.isFinite(tethMediumNum) && tethMediumNum >= 1 && tethMediumNum <= 99
        ? ''
        : 'Valeur entre 1 et 99.',
    high:
      Number.isFinite(tethHighNum) && tethHighNum >= 2 && tethHighNum <= 100
        ? ''
        : 'Valeur entre 2 et 100.',
    heavy:
      Number.isFinite(tethHeavyNum) && tethHeavyNum > 0 ? '' : 'Valeur positive requise.',
    ratio:
      Number.isFinite(tethRatioNum) && tethRatioNum > 0 ? '' : 'Valeur positive requise.',
    repeat:
      Number.isFinite(tethRepeatNum) && tethRepeatNum >= 1 ? '' : 'Minimum 1.',
  };
  const tethRangeError =
    Number.isFinite(tethMediumNum) &&
    Number.isFinite(tethHighNum) &&
    tethMediumNum >= tethHighNum
      ? 'Le seuil Moyen doit rester inférieur au seuil Fort.'
      : '';
  const tethValid = !Object.values(tethErrors).some(Boolean) && !tethRangeError;
  const tethDirty =
    tethEnabled !== savedTeth.enabled ||
    tethMediumNum !== savedTeth.mediumThreshold ||
    tethHighNum !== savedTeth.highThreshold ||
    tethHeavyNum !== savedTeth.totalHeavyMb ||
    Math.abs(tethRatioNum - savedTeth.ratioMultiplier) > 1e-9 ||
    tethRepeatNum !== savedTeth.repeatCountThreshold;

  // Mot de passe Wi-Fi
  const wifiPassError =
    wifiPass.length > 0 && (wifiPass.length < 8 || wifiPass.length > 63)
      ? 'Le mot de passe doit contenir entre 8 et 63 caractères.'
      : '';
  const wifiPass2Error =
    wifiPass2.length > 0 && wifiPass !== wifiPass2
      ? 'Les deux mots de passe ne correspondent pas.'
      : '';
  const wifiDirty = wifiPass.length > 0 || wifiPass2.length > 0;
  const wifiValid =
    Boolean(wifiSsid) &&
    wifiPass.length >= 8 &&
    wifiPass.length <= 63 &&
    wifiPass === wifiPass2;
  const activeWifiName =
    wifiRadios.find((radio) => radio.internal === wifiSsid)?.name || wifiSsid || 'ce réseau';

  const pageDirty = limitsDirty || tethDirty || wifiDirty;

  useEffect(() => {
    onDirtyChange?.(pageDirty);
  }, [pageDirty, onDirtyChange]);

  useEffect(
    () => () => {
      onDirtyChange?.(false);
    },
    [onDirtyChange],
  );

  useEffect(() => {
    if (!pageDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [pageDirty]);

  useEffect(() => {
    if (!wifiConfirmOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWifiConfirmOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wifiConfirmOpen]);

  const loadWifiRadios = async () => {
    setWifiLoading(true);
    setWifiMsg(null);
    try {
      const res = await api<{
        ok?: boolean;
        radios?: Array<{ internal: string; name: string; band: string; enabled: boolean }>;
      }>('/api/wifi', {});
      const radios = Array.isArray(res?.radios) ? res.radios : [];
      setWifiRadios(radios);
      setWifiSsid((prev) => {
        if (prev && radios.some((radio) => radio.internal === prev)) return prev;
        return radios[0]?.internal || '';
      });
      if (radios.length === 0) {
        const text = 'Aucun réseau Wi-Fi trouvé sur la box.';
        setWifiMsg({ tone: 'info', text });
        notify(text, 'info');
      } else {
        const text = `${radios.length} réseau${radios.length > 1 ? 'x' : ''} Wi-Fi chargé${radios.length > 1 ? 's' : ''}.`;
        setWifiMsg({ tone: 'success', text });
        notify(text, 'success');
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message ? err.message : 'Impossible de lire les réseaux Wi-Fi.';
      setWifiMsg({ tone: 'error', text: message });
      notify(message, 'error');
    } finally {
      setWifiLoading(false);
    }
  };

  const submitWifiPassword = async () => {
    const ssid = wifiSsid.trim();
    if (!ssid) {
      const message = 'Choisissez le réseau Wi-Fi à modifier.';
      setWifiMsg({ tone: 'error', text: message });
      notify(message, 'error');
      return;
    }
    if (wifiPass.length < 8 || wifiPass.length > 63) {
      const message = 'Le mot de passe Wi-Fi doit contenir entre 8 et 63 caractères.';
      setWifiMsg({ tone: 'error', text: message });
      notify(message, 'error');
      return;
    }
    if (wifiPass !== wifiPass2) {
      const message = 'Les deux mots de passe ne correspondent pas.';
      setWifiMsg({ tone: 'error', text: message });
      notify(message, 'error');
      return;
    }
    setWifiSaving(true);
    setWifiMsg(null);
    try {
      await api('/api/wifi/password', { ssid, password: wifiPass });
      setWifiPass('');
      setWifiPass2('');
      const message =
        'Mot de passe Wi-Fi modifié. Reconnectez vos appareils avec le nouveau mot de passe.';
      setWifiMsg({ tone: 'success', text: message });
      notify(message, 'success');
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Impossible de modifier le mot de passe Wi-Fi.';
      setWifiMsg({ tone: 'error', text: message });
      notify(message, 'error');
    } finally {
      setWifiSaving(false);
    }
  };

  const saveLimits = async () => {
    if (limitsSaving || !limitsDirty || !limitsValid) return;
    setLimitsSaving(true);
    setLimitsMsg(null);
    try {
      if (limitChanged) {
        const res = await onSaveLimit(limitNumber);
        if (!res.ok) {
          setLimitsMsg({
            tone: 'error',
            text: res.error || "Impossible d'enregistrer la limite.",
          });
          return;
        }
      }
      if (thresholdChanged) {
        const res = await onSaveThreshold(thresholdNumber);
        if (!res.ok) {
          setLimitsMsg({
            tone: 'error',
            text: res.error || "Impossible d'enregistrer le seuil d'alerte.",
          });
          return;
        }
      }
      setLimitsMsg({ tone: 'success', text: "Limites et seuil d'alerte enregistrés." });
    } finally {
      setLimitsSaving(false);
    }
  };

  const saveTethering = async () => {
    if (tethSaving || !tethDirty || !tethValid) return;
    setTethSaving(true);
    setTethMsg(null);
    try {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 250);
      });
      const res = await onSaveTetheringSettings({
        enabled: tethEnabled,
        lowThreshold: savedTeth.lowThreshold,
        mediumThreshold: Math.trunc(tethMediumNum),
        highThreshold: Math.trunc(tethHighNum),
        totalHeavyMb: Math.trunc(tethHeavyNum),
        ratioMultiplier: tethRatioNum,
        repeatWindowMinutes: savedTeth.repeatWindowMinutes,
        repeatCountThreshold: Math.trunc(tethRepeatNum),
      });
      if (res.ok) {
        setTethMsg({ tone: 'success', text: 'Seuils de détection enregistrés.' });
      } else {
        setTethMsg({ tone: 'error', text: res.error || 'Enregistrement impossible.' });
        if (res.error) notify(res.error, 'error');
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message ? err.message : 'Enregistrement impossible.';
      setTethMsg({ tone: 'error', text: message });
      notify(message, 'error');
    } finally {
      setTethSaving(false);
    }
  };

  const connectRouter = async () => {
    if (routerBusy || data.router.connected) return;
    setRouterBusy(true);
    setRouterMsg(null);
    try {
      const res = await onRouterLogin();
      if (res.ok) {
        setRouterMsg({ tone: 'success', text: "Session d'administration ouverte." });
      } else {
        setRouterMsg({
          tone: 'error',
          text: res.error || 'Connexion à la box impossible.',
        });
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message ? err.message : 'Connexion à la box impossible.';
      setRouterMsg({ tone: 'error', text: message });
      notify(message, 'error');
    } finally {
      setRouterBusy(false);
    }
  };

  const tethSummary = `${savedTeth.enabled ? 'Analyse activée' : 'Analyse désactivée'} · Moyen ${savedTeth.mediumThreshold}/100 · Fort ${savedTeth.highThreshold}/100${tethDirty ? ' · modifications non enregistrées' : ''}`;
  const wifiSummary = !wifiOpen
    ? wifiRadios.length > 0
      ? `${wifiRadios.length} réseau${wifiRadios.length > 1 ? 'x' : ''} chargé${wifiRadios.length > 1 ? 's' : ''}${wifiDirty ? ' · saisie non enregistrée' : ''}`
      : "Changer le mot de passe d'un réseau de la box"
    : '';

  return (
    <div
      className="space-y-4 pb-4 max-w-[760px] mx-auto"
      style={{ fontFamily: 'Manrope, sans-serif' }}
    >
      {/* 1. Résumé des limites */}
      <SettingsCard title="Résumé des limites" subtitle="Capacité actuelle et repère matériel">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[32px] leading-none font-extrabold tracking-[-0.02em] text-[var(--mg-ink)]">
              {limitValue}
            </div>
            <p className="mt-1.5 text-[13.5px] font-medium text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">
              appareils distincts autorisés
            </p>
          </div>
          {isOverLimit ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] border border-[var(--mg-danger-border)] text-[12px] font-extrabold shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              Limite dépassée
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--mg-success-soft)] text-[var(--mg-success)] border border-[var(--mg-success-border)] text-[12px] font-extrabold shrink-0">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Dans la limite
            </span>
          )}
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between gap-3 text-[13px] mb-2">
            <span className="font-medium text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">
              Occupés actuellement
            </span>
            <span
              className={`font-extrabold mg-tabular ${
                isOverLimit ? 'text-[var(--mg-danger)]' : 'text-[var(--mg-ink)]'
              }`}
            >
              {used} / {limitValue}
            </span>
          </div>
          <div
            className="h-2.5 w-full rounded-full bg-[var(--mg-border)] dark:bg-[var(--mg-border)] overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={limitValue}
            aria-valuenow={used}
            aria-label="Occupation de la limite d'appareils"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isOverLimit ? 'bg-[var(--mg-danger-solid)]' : 'bg-[var(--mg-primary)]'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-2 text-[12.5px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">
            {pct} % de la limite configurée
          </p>
          {isOverLimit ? (
            <p className="mt-1 text-[12.5px] font-semibold text-[var(--mg-danger)] break-words">
              La limite est dépassée de {overBy} appareil{overBy > 1 ? 's' : ''}.
            </p>
          ) : null}
        </div>

        {limitValue > routerMaxPerSsid ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-[14px] border border-[var(--mg-warning-border)] bg-[var(--mg-warning-soft)] p-3.5 text-[var(--mg-warning)] dark:border-[var(--mg-warning-border)] dark:bg-[var(--mg-warning-soft)] dark:text-[var(--mg-warning)]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-[13px] leading-snug break-words">
              La box Celtis accepte au maximum <strong className="font-extrabold">{routerMaxPerSsid}</strong>{' '}
              adresses MAC par bande Wi-Fi. Votre limite globale (
              <strong className="font-extrabold">{limitValue}</strong>) est supérieure : la limite
              réelle peut être atteinte plus tôt sur une bande.
            </p>
          </div>
        ) : null}

        {stats.byBand.length > 0 ? (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {stats.byBand.map(({ band, used: bandUsed }) => {
              const bandPct = Math.min(100, Math.round((bandUsed / routerMaxPerSsid) * 100));
              const bandOver = bandUsed > routerMaxPerSsid;
              return (
                <div
                  key={band}
                  className="rounded-[14px] border border-[var(--mg-border)] dark:border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] dark:bg-[var(--mg-surface-subtle)] p-3"
                >
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="font-semibold text-[var(--mg-ink-secondary)]">{band} :</span>
                    <span
                      className={`font-extrabold mg-tabular ${bandOver ? 'text-[var(--mg-danger)]' : 'text-[var(--mg-ink)]'}`}
                    >
                      {bandUsed} / {routerMaxPerSsid}
                    </span>
                  </div>
                  <div
                    className="mt-2 h-2 rounded-full bg-[var(--mg-border)] dark:bg-[var(--mg-border)] overflow-hidden"
                    aria-hidden="true"
                  >
                    <div
                      className={`h-full rounded-full ${bandOver ? 'bg-[var(--mg-danger-solid)]' : 'bg-[var(--mg-primary)]'}`}
                      style={{ width: `${bandPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </SettingsCard>

      {/* 2. Limites et alertes */}
      <SettingsCard title="Limites et alertes" subtitle="Contrôlez la capacité et le seuil d'alerte">
        <div className="space-y-5">
          <SettingsNumberField
            id="mg-limit"
            label="Limite d'appareils"
            help="Nombre maximal d'appareils distincts autorisés, entre 1 et 64"
            unit="appareils"
            value={limitVal}
            onChange={(value) => {
              setLimitVal(value);
              setLimitsMsg(null);
            }}
            min={1}
            max={64}
            step={1}
            error={limitError || undefined}
          />
          <SettingsNumberField
            id="mg-threshold"
            label="Seuil d'alerte de consommation"
            help="Alerte visuelle si un appareil dépasse ce volume sur un intervalle, sans coupure"
            unit="Mo"
            value={thresholdVal}
            onChange={(value) => {
              setThresholdVal(value);
              setLimitsMsg(null);
            }}
            min={1}
            max={10000}
            step={1}
            error={thresholdError || undefined}
          />
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
            <div className="min-w-0">
              <SettingsNoticeLine notice={limitsMsg} />
            </div>
            <Button
              variant="primary"
              size="lg"
              disabled={!limitsDirty || !limitsValid || limitsSaving}
              onClick={() => {
                void saveLimits();
              }}
              className="w-full sm:w-auto shrink-0"
              style={{ height: 48, borderRadius: 14 }}
            >
              {limitsSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{limitsSaving ? 'Enregistrement…' : 'Enregistrer'}</span>
            </Button>
          </div>
        </div>
      </SettingsCard>

      {/* 3. Détection de partage */}
      <SettingsCollapsibleCard
        id="tethering"
        title="Détection de partage"
        subtitle="Seuils du score comportemental local, sans lecture TTL"
        summary={tethSummary}
        open={tethOpen}
        onToggle={() => setTethOpen((open) => !open)}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-extrabold text-[var(--mg-ink)]">
              Analyse automatique dans l'app
            </h3>
            <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] break-words">
              Signale les appareils suspects selon le volume, l'écart à la médiane, le profil mobile
              et les répétitions.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`text-[13px] font-bold ${
                tethEnabled
                  ? 'text-[var(--mg-success)]'
                  : 'text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]'
              }`}
            >
              {tethEnabled ? 'Activée' : 'Désactivée'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={tethEnabled}
              aria-label="Analyse automatique dans l'app"
              onClick={() => {
                setTethEnabled((value) => !value);
                setTethMsg(null);
              }}
              className={`relative inline-flex h-11 w-[68px] shrink-0 items-center rounded-full border px-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2 ${
                tethEnabled
                  ? 'bg-[var(--mg-primary)] border-[var(--mg-accent)]'
                  : 'bg-[var(--mg-border-strong)] border-[var(--mg-ink-muted)] dark:bg-[var(--mg-border-strong)] dark:border-[var(--mg-border-strong)]'
              }`}
            >
              <span
                className={`block h-8 w-8 rounded-full bg-[var(--mg-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform duration-200 ${
                  tethEnabled ? 'translate-x-[26px]' : 'translate-x-0'
                }`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SettingsNumberField
            id="mg-teth-medium"
            label="Seuil risque Moyen"
            unit="/100"
            value={tethMedium}
            onChange={(value) => {
              setTethMedium(value);
              setTethMsg(null);
            }}
            min={20}
            max={85}
            step={1}
            disabled={!tethEnabled}
            error={tethErrors.medium || undefined}
            reserveLabelSpace
          />
          <SettingsNumberField
            id="mg-teth-high"
            label="Seuil risque Fort"
            unit="/100"
            value={tethHigh}
            onChange={(value) => {
              setTethHigh(value);
              setTethMsg(null);
            }}
            min={40}
            max={100}
            step={1}
            disabled={!tethEnabled}
            error={tethErrors.high || undefined}
            reserveLabelSpace
          />
          <SettingsNumberField
            id="mg-teth-heavy"
            label="Volume élevé"
            unit="Mo"
            value={tethHeavyMb}
            onChange={(value) => {
              setTethHeavyMb(value);
              setTethMsg(null);
            }}
            min={50}
            max={50000}
            step={1}
            disabled={!tethEnabled}
            error={tethErrors.heavy || undefined}
            reserveLabelSpace
          />
          <SettingsNumberField
            id="mg-teth-ratio"
            label="Écart vs médiane"
            unit="×"
            type="text"
            inputMode="decimal"
            value={tethRatio}
            onChange={(value) => {
              setTethRatio(value.replace(/[^0-9.,]/g, ''));
              setTethMsg(null);
            }}
            disabled={!tethEnabled}
            error={tethErrors.ratio || undefined}
            reserveLabelSpace
          />
          <SettingsNumberField
            id="mg-teth-repeat"
            label="Alertes répétées"
            unit="min."
            value={tethRepeat}
            onChange={(value) => {
              setTethRepeat(value);
              setTethMsg(null);
            }}
            min={1}
            max={20}
            step={1}
            disabled={!tethEnabled}
            error={tethErrors.repeat || undefined}
            reserveLabelSpace
          />
        </div>

        {tethRangeError ? (
          <p role="alert" className="text-[12.5px] leading-snug font-semibold text-[var(--mg-danger)] break-words">
            {tethRangeError}
          </p>
        ) : null}

        <p className="text-[13px] leading-snug text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] break-words">
          Aucune action automatique : vous confirmez toujours avant d'avertir, limiter ou bloquer.
        </p>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
          <div className="min-w-0">
            <SettingsNoticeLine notice={tethMsg} />
          </div>
          <Button
            variant="primary"
            size="lg"
            disabled={!tethDirty || !tethValid || tethSaving}
            onClick={() => {
              void saveTethering();
            }}
            className="w-full sm:w-auto shrink-0"
            style={{ height: 48, borderRadius: 14 }}
          >
            {tethSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{tethSaving ? 'Enregistrement…' : 'Enregistrer les seuils'}</span>
          </Button>
        </div>
      </SettingsCollapsibleCard>

      {/* 4. Mot de passe Wi-Fi */}
      <SettingsCollapsibleCard
        id="wifi"
        title="Mot de passe Wi-Fi"
        subtitle="Changer le mot de passe d'un réseau Wi-Fi de la box"
        summary={wifiSummary}
        open={wifiOpen}
        onToggle={() => setWifiOpen((open) => !open)}
      >
        <div className="flex items-start gap-2.5 rounded-[14px] border border-[var(--mg-warning-border)] bg-[var(--mg-warning-soft)] p-3.5 text-[var(--mg-warning)] dark:border-[var(--mg-warning-border)] dark:bg-[var(--mg-warning-soft)] dark:text-[var(--mg-warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-[13px] leading-snug break-words">
            <strong className="font-extrabold">Attention :</strong> modifier le mot de passe
            déconnectera les appareils reliés à ce Wi-Fi. Ils devront se reconnecter avec le nouveau
            mot de passe.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              void loadWifiRadios();
            }}
            disabled={wifiLoading || !data.router.connected}
            className="w-full sm:w-auto rounded-[14px] bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] border-[var(--mg-border)] dark:border-[var(--mg-border)] text-[var(--mg-ink)]"
            style={{ height: 48 }}
          >
            <RefreshCw
              className={`w-4 h-4 ${wifiLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{wifiLoading ? 'Chargement…' : 'Charger les réseaux Wi-Fi'}</span>
          </Button>
          {!data.router.connected ? (
            <span className="text-[13px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)]">
              Connectez la box d'abord.
            </span>
          ) : null}
        </div>

        {wifiRadios.length > 0 ? (
          <div className="space-y-4">
            <div className="min-w-0">
              <label
                htmlFor="mg-wifi-ssid"
                className="block text-[14px] font-extrabold text-[var(--mg-ink)]"
              >
                Réseau Wi-Fi
              </label>
              <select
                id="mg-wifi-ssid"
                value={wifiSsid}
                onChange={(event) => {
                  setWifiSsid(event.target.value);
                  setWifiPass('');
                  setWifiPass2('');
                  setWifiMsg(null);
                }}
                className="mt-2 w-full h-12 rounded-[14px] border border-[var(--mg-border)] dark:border-[var(--mg-border)] bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] px-3.5 text-[15px] font-semibold text-[var(--mg-ink)] outline-none focus:border-[var(--mg-accent)] focus:ring-2 focus:ring-[var(--mg-accent)]/15"
              >
                {wifiRadios.map((radio) => (
                  <option key={radio.internal} value={radio.internal}>
                    {radio.name || radio.internal} ({radio.internal}
                    {radio.band ? ` · ${bandLabel(radio.band)}` : ''})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="mg-wifi-pass"
                  className="block text-[14px] font-extrabold text-[var(--mg-ink)]"
                >
                  Nouveau mot de passe
                </label>
                <div
                  className={`mt-2 flex h-12 items-center rounded-[14px] border bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] ${
                    wifiPassError
                      ? 'border-[var(--mg-danger)]'
                      : 'border-[var(--mg-border)] dark:border-[var(--mg-border)] focus-within:border-[var(--mg-accent)] focus-within:ring-2 focus-within:ring-[var(--mg-accent)]/15'
                  }`}
                >
                  <input
                    id="mg-wifi-pass"
                    type={wifiShow ? 'text' : 'password'}
                    value={wifiPass}
                    onChange={(event) => {
                      setWifiPass(event.target.value);
                      setWifiMsg(null);
                    }}
                    placeholder="8 caractères minimum"
                    autoComplete="new-password"
                    aria-invalid={wifiPassError ? true : undefined}
                    aria-describedby={wifiPassError ? 'mg-wifi-pass-error' : undefined}
                    className="w-full min-w-0 h-full bg-transparent border-0 outline-none px-3.5 text-[15px] font-semibold text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => setWifiShow((value) => !value)}
                    aria-label={wifiShow ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={wifiShow}
                    className="shrink-0 w-11 h-11 mr-0.5 inline-flex items-center justify-center rounded-[10px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-subtle)] dark:hover:bg-[var(--mg-surface-subtle)] cursor-pointer"
                  >
                    {wifiShow ? (
                      <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                    ) : (
                      <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {wifiPassError ? (
                  <p
                    id="mg-wifi-pass-error"
                    role="alert"
                    className="mt-1.5 text-[12.5px] leading-snug font-semibold text-[var(--mg-danger)] break-words"
                  >
                    {wifiPassError}
                  </p>
                ) : null}
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="mg-wifi-pass2"
                  className="block text-[14px] font-extrabold text-[var(--mg-ink)]"
                >
                  Confirmer le mot de passe
                </label>
                <div
                  className={`mt-2 flex h-12 items-center rounded-[14px] border bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] ${
                    wifiPass2Error
                      ? 'border-[var(--mg-danger)]'
                      : 'border-[var(--mg-border)] dark:border-[var(--mg-border)] focus-within:border-[var(--mg-accent)] focus-within:ring-2 focus-within:ring-[var(--mg-accent)]/15'
                  }`}
                >
                  <input
                    id="mg-wifi-pass2"
                    type={wifiShow ? 'text' : 'password'}
                    value={wifiPass2}
                    onChange={(event) => {
                      setWifiPass2(event.target.value);
                      setWifiMsg(null);
                    }}
                    placeholder="Répétez le mot de passe"
                    autoComplete="new-password"
                    aria-invalid={wifiPass2Error ? true : undefined}
                    aria-describedby={wifiPass2Error ? 'mg-wifi-pass2-error' : undefined}
                    className="w-full min-w-0 h-full bg-transparent border-0 outline-none px-3.5 text-[15px] font-semibold text-[var(--mg-ink)] placeholder:text-[var(--mg-ink-muted)]"
                  />
                  <button
                    type="button"
                    onClick={() => setWifiShow((value) => !value)}
                    aria-label={
                      wifiShow
                        ? 'Masquer la confirmation du mot de passe'
                        : 'Afficher la confirmation du mot de passe'
                    }
                    aria-pressed={wifiShow}
                    className="shrink-0 w-11 h-11 mr-0.5 inline-flex items-center justify-center rounded-[10px] text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-subtle)] dark:hover:bg-[var(--mg-surface-subtle)] cursor-pointer"
                  >
                    {wifiShow ? (
                      <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                    ) : (
                      <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {wifiPass2Error ? (
                  <p
                    id="mg-wifi-pass2-error"
                    role="alert"
                    className="mt-1.5 text-[12.5px] leading-snug font-semibold text-[var(--mg-danger)] break-words"
                  >
                    {wifiPass2Error}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
              <div className="min-w-0">
                <SettingsNoticeLine notice={wifiMsg} />
              </div>
              <Button
                variant="primary"
                size="lg"
                disabled={
                  !wifiDirty || !wifiValid || wifiSaving || !data.router.connected
                }
                onClick={() => setWifiConfirmOpen(true)}
                className="w-full sm:w-auto shrink-0"
                style={{ height: 48, borderRadius: 14 }}
              >
                {wifiSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{wifiSaving ? 'Enregistrement…' : 'Enregistrer le mot de passe'}</span>
              </Button>
            </div>
          </div>
        ) : (
          <SettingsNoticeLine notice={wifiMsg} />
        )}
      </SettingsCollapsibleCard>

      {/* 5. Connexion à la box */}
      <SettingsCard title="Connexion à la box">
        <div className="flex flex-col gap-4">
          <div className="rounded-[16px] border border-[var(--mg-border)] dark:border-[var(--mg-border)] bg-[var(--mg-surface-subtle)] dark:bg-[var(--mg-surface-subtle)] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[15px] font-extrabold text-[var(--mg-ink)]">
                  Session d'administration
                </h3>
                <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] break-words">
                  {data.router.connected
                    ? 'Ouverte : MacGuard peut lire et mettre à jour la liste blanche.'
                    : 'Fermée : la surveillance automatique est actuellement en pause.'}
                </p>
              </div>
              <span
                className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-extrabold border ${
                  data.router.connected
                    ? 'bg-[var(--mg-success-soft)] text-[var(--mg-success)] border-[var(--mg-success-border)]'
                    : 'bg-[var(--mg-surface-subtle)] text-[var(--mg-ink-secondary)] border-[var(--mg-border)] dark:bg-[var(--mg-surface)] dark:text-[var(--mg-ink-secondary)] dark:border-[var(--mg-border)]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    data.router.connected ? 'bg-[var(--mg-success)]' : 'bg-[var(--mg-neutral-solid)]'
                  }`}
                  aria-hidden="true"
                />
                {data.router.connected ? 'Connectée' : 'Déconnectée'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="primary"
              size="lg"
              disabled={data.router.connected || routerBusy}
              onClick={() => {
                void connectRouter();
              }}
              className="w-full"
              style={{ height: 44, borderRadius: 12 }}
            >
              {routerBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Power className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{routerBusy ? 'Connexion…' : 'Connecter'}</span>
            </Button>
            <button
              type="button"
              disabled={!data.router.connected}
              onClick={onRouterLogout}
              className="inline-flex items-center justify-center gap-2 w-full h-11 rounded-[12px] border border-[var(--mg-danger-border)] bg-[var(--mg-danger-soft)] text-[var(--mg-danger)] text-[14px] font-bold cursor-pointer transition-all duration-150 active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-danger)] focus-visible:ring-offset-2"
              style={{ height: 44, borderRadius: 12 }}
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Déconnecter</span>
            </button>
          </div>
          <SettingsNoticeLine notice={routerMsg} />
        </div>
      </SettingsCard>

      {/* 6. Apparence */}
      <SettingsCard title="Apparence">
        <div className="space-y-3">
          <div className="min-w-0">
            <h3 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Thème visuel</h3>
            <p className="mt-1 text-[13px] leading-snug text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] break-words">
              Choisissez un thème clair, sombre ou synchronisé avec votre système.
            </p>
          </div>
          <div
            role="group"
            aria-label="Thème visuel"
            className="grid grid-cols-3 gap-1 rounded-[16px] bg-[var(--mg-surface-subtle)] dark:bg-[var(--mg-surface-subtle)] p-1"
          >
            {(
              [
                { value: 'light', label: 'Clair' },
                { value: 'dark', label: 'Sombre' },
                { value: 'auto', label: 'Auto' },
              ] as Array<{ value: ThemeMode; label: string }>
            ).map((option) => {
              const active = theme === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onThemeChange(option.value)}
                  className={`h-11 min-h-[44px] rounded-[12px] text-[13.5px] font-extrabold transition-all duration-150 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2 ${
                    active
                      ? 'bg-[var(--mg-primary)] text-white shadow-[0_2px_8px_rgba(67,56,202,0.25)]'
                      : 'bg-transparent text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-hover)] dark:hover:bg-[var(--mg-surface)]'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </SettingsCard>

      {/* 7. Plus d'options */}
      <SettingsCard title="Plus d'options" subtitle="Sécurité, aide et diagnostic">
        <div className="space-y-2">
          {[
            {
              id: 'securite' as const,
              label: 'Utilisateurs & sécurité',
              desc: 'Mots de passe et accès',
              Icon: Lock,
              tint: 'bg-[var(--mg-accent-soft)] text-[var(--mg-accent)]',
            },
            {
              id: 'diagnostic' as const,
              label: 'Diagnostic',
              desc: "Vérifier le fonctionnement de l'app",
              Icon: Stethoscope,
              tint: 'bg-[var(--mg-info-soft)] text-[var(--mg-info)]',
            },
            {
              id: 'guide' as const,
              label: "Guide d'utilisation",
              desc: 'Aide et explications',
              Icon: BookOpen,
              tint: 'bg-[var(--mg-accent-soft)] text-[var(--mg-accent)]',
            },
          ].map(({ id, label, desc, Icon, tint }) => (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              className="w-full min-h-[64px] flex items-center gap-3 p-3 rounded-[16px] border border-[var(--mg-border)] dark:border-[var(--mg-border)] bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] hover:bg-[var(--mg-surface-subtle)] dark:hover:bg-[var(--mg-surface-subtle)] hover:border-[var(--mg-accent-border)] text-left transition-all cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mg-accent)] focus-visible:ring-offset-2"
            >
              <span
                className={`w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 ${tint}`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] leading-tight font-extrabold text-[var(--mg-ink)] break-words">
                  {label}
                </span>
                <span className="block mt-0.5 text-[13px] leading-snug text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] break-words">
                  {desc}
                </span>
              </span>
              <ChevronRight
                className="w-5 h-5 shrink-0 text-[var(--mg-ink-muted)] dark:text-[var(--mg-ink-muted)]"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </SettingsCard>

      {/* Confirmation en bas d'écran : changement de mot de passe Wi-Fi */}
      {wifiConfirmOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0B1120]/55 px-0 sm:px-4"
          onClick={() => setWifiConfirmOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mg-wifi-confirm-title"
            aria-describedby="mg-wifi-confirm-desc"
            onClick={(event) => event.stopPropagation()}
            className="w-full sm:max-w-[520px] sm:mb-6 rounded-t-[24px] sm:rounded-[24px] border border-[var(--mg-border)] dark:border-[var(--mg-border)] bg-[var(--mg-surface)] dark:bg-[var(--mg-surface)] p-5 shadow-2xl"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-[var(--mg-border-strong)] dark:bg-[var(--mg-border-strong)]" aria-hidden="true" />
            <h3
              id="mg-wifi-confirm-title"
              className="text-[17px] leading-tight font-extrabold text-[var(--mg-ink)]"
            >
              Changer le mot de passe Wi-Fi ?
            </h3>
            <p
              id="mg-wifi-confirm-desc"
              className="mt-2 text-[13.5px] leading-relaxed text-[var(--mg-ink-secondary)] dark:text-[var(--mg-ink-secondary)] break-words"
            >
              Le mot de passe du réseau « {activeWifiName} » va être modifié. Les appareils reliés à
              ce Wi-Fi seront déconnectés et devront se reconnecter avec le nouveau mot de passe.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Button
                variant="secondary"
                size="lg"
                onClick={() => setWifiConfirmOpen(false)}
                className="w-full"
                style={{ height: 48, borderRadius: 14 }}
              >
                Annuler
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => {
                  setWifiConfirmOpen(false);
                  void submitWifiPassword();
                }}
                className="w-full"
                style={{ height: 48, borderRadius: 14 }}
              >
                Confirmer
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ 12. Diagnostic */
export function DiagnosticsView({
  data,
  notify,
}: ViewProps & {
  notify: (msg: string, variant?: 'success' | 'warning' | 'error' | 'info') => void;
}) {
  const issues: Array<{ tone: 'danger' | 'warning'; title: string; text: string }> = [];
  if (data.router.error) {
    issues.push({ tone: 'danger', title: 'Box injoignable', text: data.router.error });
  }
  if (data.monitor.last_error) {
    issues.push({
      tone: 'warning',
      title: 'Dernière erreur de surveillance',
      text: data.monitor.last_error,
    });
  }
  if (data.traffic_source === 'indisponible') {
    issues.push({
      tone: 'warning',
      title: 'Compteurs de trafic indisponibles',
      text: 'Aucune page de statistiques exploitable sur ce firmware.',
    });
  }
  if (!data.capture.running) {
    issues.push({
      tone: 'warning',
      title: 'Capture locale inactive',
      text: 'Nécessite les droits administrateur sur ce poste.',
    });
  }

  const handleCopyReport = async () => {
    const report = [
      'MacGuard — Rapport de diagnostic',
      `Date : ${new Date().toLocaleString('fr-FR')}`,
      `Box : ${data.router.connected ? 'connectée' : 'hors ligne'}`,
      `Filtrage : ${data.router.filter.enabled ? 'actif' : 'inactif'} (${data.router.filter.policy})`,
      `Appareils : ${data.devices.length}`,
      `Programmations : ${data.expirations.length}`,
      `Source trafic : ${data.traffic_source}`,
      `Capture : ${data.capture.running ? 'active' : 'inactive'} (${data.capture.packets} paquets)`,
    ].join('\n');

    const ok = await copyToClipboard(report);
    notify(
      ok ? 'Rapport de diagnostic copié dans le presse-papiers.' : 'Copie automatique impossible.',
      ok ? 'success' : 'error',
    );
  };

  return (
    <div className="space-y-6">
      <ViewHead
        title="Diagnostic"
        subtitle="Vérifiez la santé de MacGuard et exportez un rapport technique en un clic."
        actions={
          <Button variant="primary" onClick={handleCopyReport}>
            <Copy className="w-4 h-4" />
            <span>Copier le rapport</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard label="Interface MacGuard" value="En ligne" note="Polices locales actives" tone="success" />
        <KpiCard
          label="Box Celtis"
          value={data.router.connected ? 'Connectée' : 'Hors ligne'}
          note={`Session ${data.router.session}`}
          tone={data.router.connected ? 'info' : 'danger'}
        />
        <KpiCard
          label="Base locale"
          value="Prête"
          note={`${data.devices.length} appareils enregistrés`}
          tone="success"
        />
      </div>

      <Card title="Points à vérifier">
        {issues.length > 0 ? (
          <div className="space-y-3">
            {issues.map((issue) => (
              <InlineAlert key={issue.title} tone={issue.tone} title={issue.title}>
                {issue.text}
              </InlineAlert>
            ))}
          </div>
        ) : (
          <p className="mg-body">
            Tous les services répondent normalement. Aucune anomalie détectée.
          </p>
        )}
      </Card>
    </div>
  );
}
