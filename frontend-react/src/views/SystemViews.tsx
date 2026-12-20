import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Power,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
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
  SegmentedControl,
  SemanticText,
  ViewHead,
} from '../components/ui';
import type { ViewProps } from './OverviewViews';

/* ------------------------------------------------------------------ 9. Infos routeur */
export function RouterInfoView({ data, onRefresh }: ViewProps & { onRefresh: () => void }) {
  const { router, limit } = data;

  return (
    <div className="space-y-6">
      <div className="mg-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-center">
          <h2 className="mg-heading-lg">Informations routeur</h2>
          <p className="mg-body-secondary mt-1.5 max-w-xl">
            Réseaux Wi-Fi (SSID) et état du filtrage lus directement sur votre box Celtis.
          </p>
          <div className="mt-4">
            <Button variant="secondary" size="sm" onClick={onRefresh}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Relire la box</span>
            </Button>
          </div>
        </div>
        <div className="lg:col-span-5 h-44 lg:h-auto bg-[var(--mg-surface-subtle)] overflow-hidden">
          <img
            src="/src/assets/images/hero_router_3d_1797724086972.jpg"
            alt="Routeur Wi-Fi blanc et aluminium brossé en rendu 3D"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center mg-studio-img"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card title="Connexion">
          <KeyValueGrid
            rows={[
              {
                label: 'État',
                value: router.connected ? (
                  <SemanticText tone="success">Connectée</SemanticText>
                ) : (
                  <SemanticText tone="danger">Fermée</SemanticText>
                ),
              },
              { label: 'Session', value: router.session },
              { label: 'Dernière erreur', value: router.error || 'Aucune' },
            ]}
          />
        </Card>

        <Card title="Filtrage">
          <KeyValueGrid
            rows={[
              {
                label: 'Filtrage MAC',
                value: router.filter.enabled ? (
                  <SemanticText tone="success">Actif</SemanticText>
                ) : (
                  <SemanticText tone="warning">Inactif</SemanticText>
                ),
              },
              {
                label: 'Politique',
                value: router.filter.policy === 'whitelist' ? 'Liste blanche' : 'Liste noire',
              },
              { label: 'Entrées max par SSID', value: String(limit.router_max_per_ssid), mono: true },
            ]}
          />
        </Card>
      </div>

      <Card
        title="Réseaux Wi-Fi détectés"
        subtitle={`${router.ssids.length} réseau${router.ssids.length > 1 ? 'x' : ''} actif${router.ssids.length > 1 ? 's' : ''}`}
        noPadding
      >
        <div className="mg-table-scroll overflow-x-auto">
          <table className="mg-table w-full border-collapse">
            <thead>
              <tr>
                <th>Nom du réseau</th>
                <th>Identifiant technique</th>
                <th>Bande</th>
                <th className="text-right">État</th>
              </tr>
            </thead>
            <tbody>
              {router.ssids.map((ssid) => (
                <tr key={ssid.internal}>
                  <td className="font-semibold text-[var(--mg-ink)]">{ssid.name}</td>
                  <td className="mg-mono text-[var(--mg-ink-muted)]">{ssid.internal}</td>
                  <td className="text-[var(--mg-ink-secondary)]">{bandLabel(ssid.band)}</td>
                  <td className="text-right">
                    {ssid.enabled ? (
                      <SemanticText tone="success">Actif</SemanticText>
                    ) : (
                      <SemanticText tone="muted">Désactivé</SemanticText>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <InlineAlert tone="info" title="Modèle et firmware :">
        Ces informations détaillées ne sont pas exposées par l'interface locale de la box. MacGuard n'affiche aucune donnée estimée ou fictive.
      </InlineAlert>
    </div>
  );
}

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

  const toggleReveal = async () => {
    if (revealed) {
      setRevealed(false);
      setCredentials(null);
      return;
    }
    if (loadingCreds) return;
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

  return (
    <div className="space-y-6">
      <ViewHead
        title="Utilisateurs & sécurité"
        subtitle="Vérifiez la posture de sécurité de MacGuard et gérez l'accès à la session d'administration."
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-6">
          <Card title="Compte administrateur" subtitle="Session locale protégée">
            <KeyValueGrid
              rows={[
                { label: 'Profil', value: 'Administrateur local' },
                { label: 'Authentification', value: 'Mot de passe défini dans .env' },
                { label: 'Session', value: 'Cookie HttpOnly ou jeton Bearer' },
                { label: 'Serveur', value: serverOrigin, mono: true },
              ]}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 mt-5 pt-4 border-t border-[var(--mg-border)]">
              <p className="text-[12.5px] text-[var(--mg-ink-muted)]">
                Modifiez <code className="mg-mono text-[var(--mg-ink-secondary)]">WEB_PASSWORD</code> dans{' '}
                <code className="mg-mono text-[var(--mg-ink-secondary)]">.env</code> puis redémarrez MacGuard pour changer le mot de passe.
              </p>
              <Button variant="danger-soft" size="sm" onClick={onLogout}>
                <LogOut className="w-3.5 h-3.5" />
                <span>Fermer ma session</span>
              </Button>
            </div>
          </Card>

          <Card title="Posture de sécurité" subtitle="Contrôles actifs sur ce poste">
            <ul className="divide-y divide-[var(--mg-border)]">
              <li className="py-3 first:pt-0 flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-[var(--mg-success)] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13.5px] font-medium text-[var(--mg-ink)]">Accès limité à ce poste</div>
                  <p className="text-[12.5px] text-[var(--mg-ink-secondary)] mt-0.5">
                    {data.loopback_only
                      ? 'Le serveur écoute uniquement sur la boucle locale (127.0.0.1).'
                      : 'Interface accessible sur le réseau local — utilisez un mot de passe robuste.'}
                  </p>
                </div>
              </li>
              <li className="py-3 flex items-start gap-3">
                <Lock className="w-4 h-4 text-[var(--mg-success)] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13.5px] font-medium text-[var(--mg-ink)]">Protection CSRF et cookies stricts</div>
                  <p className="text-[12.5px] text-[var(--mg-ink-secondary)] mt-0.5">
                    Les requêtes POST vérifient l'origine et la session expire automatiquement après 12 h.
                  </p>
                </div>
              </li>
              <li className="py-3 last:pb-0 flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-[var(--mg-warning)] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13.5px] font-medium text-[var(--mg-ink)]">Session unique sur la box</div>
                  <p className="text-[12.5px] text-[var(--mg-ink-secondary)] mt-0.5">
                    Évitez d'ouvrir simultanément l'interface d'administration sur le PC et un téléphone.
                  </p>
                </div>
              </li>
            </ul>
          </Card>
        </div>

        <Card title="Mots de passe configurés" subtitle="Affichage temporaire (30 s)">
          <p className="mg-body-secondary">
            Réservé aux accès directs depuis ce PC. Les valeurs se masquent automatiquement à la fin du compte à rebours.
          </p>
          <div className="mt-4">
            <Button
              variant="warning-soft"
              size="sm"
              disabled={loadingCreds}
              onClick={() => {
                void toggleReveal();
              }}
            >
              {revealed ? (
                <>
                  <EyeOff className="w-3.5 h-4" />
                  <span>Masquer ({secondsLeft} s)</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-3.5 h-4" />
                  <span>{loadingCreds ? 'Lecture…' : 'Afficher les mots de passe'}</span>
                </>
              )}
            </Button>
          </div>
          {revealed && credentials && (
            <pre className="mt-4 p-3.5 rounded-[var(--radius-control)] bg-[var(--mg-surface-subtle)] border border-[var(--mg-border)] mg-mono text-[12px] text-[var(--mg-ink)] leading-relaxed whitespace-pre-wrap break-words">
              {[
                `Mot de passe MacGuard : ${webPassword}`,
                `Utilisateur de la box : ${credentials.router_username || '—'}`,
                `Mot de passe de la box : ${routerPassword}`,
              ].join('\n')}
            </pre>
          )}
          {credsError && (
            <p role="alert" className="mt-3 text-[12.5px] font-medium text-[var(--mg-danger)]">
              {credsError}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}


/* ------------------------------------------------------------------ 11. Paramètres */
export function SettingsView({
  data,
  theme,
  onThemeChange,
  onSaveLimit,
  onSaveThreshold,
  onSaveTetheringSettings,
  onRouterLogin,
  onRouterLogout,
  navigate,
}: ViewProps & {
  theme: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  onSaveLimit: (limit: number) => void;
  onSaveThreshold: (thresholdMb: number) => void;
  onSaveTetheringSettings: (next: TetheringSettings) => void;
  onRouterLogin: () => void;
  onRouterLogout: () => void;
}) {
  const [limitVal, setLimitVal] = useState(String(data.limit.value));
  const [thresholdVal, setThresholdVal] = useState(String(data.heavy_usage_threshold_mb));
  const currentTeth = resolveTetheringSettings(data.tethering_settings ?? DEFAULT_TETHERING_SETTINGS);
  const [tethEnabled, setTethEnabled] = useState(currentTeth.enabled);
  const [tethMedium, setTethMedium] = useState(String(currentTeth.mediumThreshold));
  const [tethHigh, setTethHigh] = useState(String(currentTeth.highThreshold));
  const [tethHeavyMb, setTethHeavyMb] = useState(String(currentTeth.totalHeavyMb));
  const [tethRatio, setTethRatio] = useState(String(currentTeth.ratioMultiplier));
  const [tethRepeat, setTethRepeat] = useState(String(currentTeth.repeatCountThreshold));
  const [wifiRadios, setWifiRadios] = useState<Array<{ internal: string; name: string; band: string; enabled: boolean }>>([]);
  const [wifiLoading, setWifiLoading] = useState(false);
  const [wifiSaving, setWifiSaving] = useState(false);
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPass, setWifiPass] = useState('');
  const [wifiPass2, setWifiPass2] = useState('');
  const [wifiShow, setWifiShow] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);
  useEffect(() => { setLimitVal(String(data.limit.value)); }, [data.limit.value]);
  useEffect(() => { setThresholdVal(String(data.heavy_usage_threshold_mb)); }, [data.heavy_usage_threshold_mb]);
  useEffect(() => {
    const next = resolveTetheringSettings(data.tethering_settings ?? DEFAULT_TETHERING_SETTINGS);
    setTethEnabled(next.enabled); setTethMedium(String(next.mediumThreshold)); setTethHigh(String(next.highThreshold));
    setTethHeavyMb(String(next.totalHeavyMb)); setTethRatio(String(next.ratioMultiplier)); setTethRepeat(String(next.repeatCountThreshold));
  }, [data.tethering_settings]);

  const stats = getDeviceStats(data);
  const limitValue = Math.max(1, Number(data.limit.value) || 1);
  const used = Math.max(0, Number(stats.used) || 0);
  const overBy = Math.max(0, used - limitValue);
  const isOverLimit = used > limitValue;
  // Correctif 1 : barre clampée à 100% + état dépassement explicite.
  const pct = Math.min(100, Math.round((used / limitValue) * 100));
  const routerMaxPerSsid = Math.max(1, Number(data.limit.router_max_per_ssid) || 8);

  const loadWifiRadios = async () => {
    setWifiLoading(true); setWifiMsg(null);
    try {
      const res = await api<{ ok?: boolean; radios?: Array<{ internal: string; name: string; band: string; enabled: boolean }> }>('/api/wifi', {});
      const radios = Array.isArray(res?.radios) ? res.radios : [];
      setWifiRadios(radios);
      if (radios.length > 0) setWifiSsid((prev) => prev && radios.some((r) => r.internal === prev) ? prev : radios[0].internal);
      if (radios.length === 0) setWifiMsg({ tone: 'info', text: 'Aucun réseau Wi-Fi trouvé sur la box.' });
    } catch (err) {
      setWifiMsg({ tone: 'danger', text: err instanceof Error && err.message ? err.message : 'Impossible de lire les réseaux Wi-Fi.' });
    } finally { setWifiLoading(false); }
  };

  const submitWifiPassword = async () => {
    const ssid = wifiSsid.trim();
    const pass = wifiPass;
    if (!ssid) { setWifiMsg({ tone: 'danger', text: 'Choisissez le réseau Wi-Fi à modifier.' }); return; }
    if (pass.length < 8 || pass.length > 63) { setWifiMsg({ tone: 'danger', text: 'Le mot de passe Wi-Fi doit contenir entre 8 et 63 caractères.' }); return; }
    if (pass !== wifiPass2) { setWifiMsg({ tone: 'danger', text: 'Les deux mots de passe ne correspondent pas.' }); return; }
    const confirmed = window.confirm(`Changer le mot de passe du Wi-Fi "${wifiRadios.find(r => r.internal === ssid)?.name || ssid}" ?\n\nLes appareils connectés à ce Wi-Fi seront déconnectés et devront se reconnecter avec le nouveau mot de passe.`);
    if (!confirmed) return;
    setWifiSaving(true); setWifiMsg(null);
    try {
      await api('/api/wifi/password', { ssid, password: pass });
      setWifiPass(''); setWifiPass2('');
      setWifiMsg({ tone: 'success', text: 'Mot de passe Wi-Fi modifié. Reconnectez vos appareils avec le nouveau mot de passe.' });
    } catch (err) {
      setWifiMsg({ tone: 'danger', text: err instanceof Error && err.message ? err.message : 'Impossible de modifier le mot de passe Wi-Fi.' });
    } finally { setWifiSaving(false); }
  };

  // Correctif 3 : champ numérique avec unité intégrée (lisible sur mobile).
  const NumberWithUnit = ({ id, label, value, onChange, min, max, step, unit }: { id: string; label: string; value: string; onChange: (v: string) => void; min?: number; max?: number; step?: number; unit?: string; }) => (
    <div className="space-y-1.5 min-w-0">
      <label htmlFor={id} className="block text-[13px] font-bold text-[var(--mg-ink)]">{label}</label>
      <div className="flex items-center gap-2 rounded-[16px] border border-[#d7def2] dark:border-[var(--mg-border)] bg-[linear-gradient(180deg,#ffffff_0%,#fbfcff_100%)] dark:bg-[var(--mg-surface)] px-3.5 min-h-[52px] shadow-[0_2px_8px_rgba(17,24,39,.04)] focus-within:border-[#6366f1] focus-within:ring-4 focus-within:ring-[#6366f1]/10">
        <input id={id} type="number" min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.target.value)} className="w-full min-w-0 bg-transparent border-0 outline-none text-[16px] font-semibold text-[var(--mg-ink)] mg-tabular py-2" />
        {unit ? <span className="shrink-0 rounded-[8px] bg-[#f4f5fb] dark:bg-[var(--mg-surface-subtle)] px-2 py-1 text-[12px] font-bold text-[#4f5b76] dark:text-[var(--mg-ink-muted)]">{unit}</span> : null}
      </div>
    </div>
  );

  const SectionBadge = ({ icon, tint, text }: { icon: React.ReactNode; tint: string; text: string }) => (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold ${tint}`}>{icon}{text}</span>
  );

  return (
    <div className="space-y-6 pb-24 lg:pb-8">{/* Correctif 2 : marge basse pour ne pas passer sous la barre de nav mobile */}
      <div className="relative overflow-hidden rounded-[26px] border border-[#cfd7ff] dark:border-[var(--mg-border)] bg-[linear-gradient(135deg,#312e81_0%,#4338ca_45%,#6366f1_100%)] p-5 sm:p-7 shadow-[0_18px_40px_rgba(67,56,202,.28)]">
        <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-8 left-10 w-32 h-32 rounded-full bg-indigo-200/20 blur-2xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-indigo-100/90">Système</p>
            <h2 className="mt-1 text-[30px] sm:text-[36px] font-extrabold tracking-[-0.03em] text-white">Paramètres</h2>
            <p className="mt-2 text-[14px] sm:text-[15px] text-indigo-100/90 max-w-2xl leading-relaxed">Configurez les limites d'appareils, les alertes de consommation, la connexion box et l'apparence.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <SectionBadge icon={<ShieldCheck className="w-3.5 h-3.5" />} tint="bg-white/14 text-white border border-white/20 backdrop-blur-sm" text="Réglages locaux" />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-6">
          <Card title="Limites et alertes" subtitle="Contrôlez la capacité et le seuil d’alerte">
            <div className="divide-y divide-[var(--mg-border)]">
              {/* Correctif 3 : libellé au-dessus, contrôles en dessous sur mobile */}
              <div className="flex flex-col gap-4 pb-5">
                <div className="min-w-0">
                  <h4 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Limite d'appareils</h4>
                  <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] break-words">Nombre maximal d'appareils distincts autorisés (entre 1 et 64).</p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="w-full sm:max-w-[240px]"><NumberWithUnit id="mg-limit" label="Valeur" value={limitVal} onChange={setLimitVal} min={1} max={64} unit="appareils" /></div>
                  <Button variant="primary" size="sm" onClick={() => onSaveLimit(Number.parseInt(limitVal, 10))} className="w-full sm:w-auto min-h-[46px]"><Check className="w-4 h-4" /><span>Enregistrer</span></Button>
                </div>
              </div>

              <div className="flex flex-col gap-4 pt-5">
                <div className="min-w-0">
                  <h4 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Seuil d'alerte de consommation</h4>
                  <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] break-words">Alerte visuelle si un appareil dépasse ce volume sur un intervalle (sans coupure).</p>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="w-full sm:max-w-[240px]"><NumberWithUnit id="mg-threshold" label="Seuil" value={thresholdVal} onChange={setThresholdVal} min={1} max={10000} unit="Mo" /></div>
                  <Button variant="primary" size="sm" onClick={() => onSaveThreshold(Number.parseInt(thresholdVal, 10))} className="w-full sm:w-auto min-h-[46px]"><Check className="w-4 h-4" /><span>Enregistrer</span></Button>
                </div>
              </div>
            </div>
          </Card>

          <Card title="Détection de partage (100 % téléphone)" subtitle="Seuils du score comportemental local — sans lecture TTL">
            <div className="space-y-5">
              <div className="flex flex-col gap-3 pb-5 border-b border-[var(--mg-border)]">
                <div className="min-w-0">
                  <h4 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Analyse automatique dans l’app</h4>
                  <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] break-words">Signale les appareils suspects selon le volume, l’écart à la médiane, le profil mobile et les répétitions.</p>
                </div>
                {/* Correctif 4 : segmented control accessible (aria-pressed géré dans le composant) */}
                <div>
                  <SegmentedControl<'on' | 'off'> label="Activer la détection de partage" value={tethEnabled ? 'on' : 'off'} onChange={(val) => setTethEnabled(val === 'on')} options={[{ value: 'on', label: 'Activée' }, { value: 'off', label: 'Désactivée' }]} />
                </div>
              </div>

              {/* Correctif 3 : champs numériques lisibles avec unités */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <NumberWithUnit id="mg-teth-medium" label="Seuil risque Moyen" value={tethMedium} onChange={setTethMedium} min={20} max={85} unit="/100" />
                <NumberWithUnit id="mg-teth-high" label="Seuil risque Fort" value={tethHigh} onChange={setTethHigh} min={40} max={100} unit="/100" />
                <NumberWithUnit id="mg-teth-heavy" label="Volume élevé" value={tethHeavyMb} onChange={setTethHeavyMb} min={50} max={50000} unit="Mo" />
                <NumberWithUnit id="mg-teth-ratio" label="Écart vs médiane" value={tethRatio} onChange={setTethRatio} min={1.2} max={10} step={0.1} unit="×" />
                <NumberWithUnit id="mg-teth-repeat" label="Alertes répétées" value={tethRepeat} onChange={setTethRepeat} min={1} max={20} unit="min." />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-[var(--mg-border)]">
                <p className="text-[12.5px] text-[var(--mg-ink-muted)] break-words max-w-xl">Aucune action automatique : vous confirmez toujours avant d’avertir, limiter ou bloquer.</p>
                <Button variant="primary" size="sm" className="w-full sm:w-auto min-h-[46px]" onClick={() => onSaveTetheringSettings({ enabled: tethEnabled, lowThreshold: currentTeth.lowThreshold, mediumThreshold: Number.parseInt(tethMedium, 10), highThreshold: Number.parseInt(tethHigh, 10), totalHeavyMb: Number.parseInt(tethHeavyMb, 10), ratioMultiplier: Number.parseFloat(tethRatio), repeatWindowMinutes: currentTeth.repeatWindowMinutes, repeatCountThreshold: Number.parseInt(tethRepeat, 10) })}>
                  <Check className="w-4 h-4" /><span>Enregistrer les seuils</span>
                </Button>
              </div>
            </div>
          </Card>

          <Card title="Mot de passe Wi-Fi" subtitle="Changer le mot de passe d’un réseau Wi-Fi de la box">
            <div className="space-y-4">
              <InlineAlert tone="warning" title="Attention :">Modifier le mot de passe déconnectera les appareils reliés à ce Wi-Fi. Ils devront se reconnecter avec le nouveau mot de passe.</InlineAlert>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <Button variant="secondary" size="sm" onClick={() => { void loadWifiRadios(); }} disabled={wifiLoading || !data.router.connected} className="w-full sm:w-auto min-h-[44px]"><RefreshCw className={`w-4 h-4 ${wifiLoading ? 'animate-spin' : ''}`} /><span>{wifiLoading ? 'Chargement…' : 'Charger les réseaux Wi-Fi'}</span></Button>
                {!data.router.connected && <span className="text-[12.5px] text-[var(--mg-ink-muted)]">Connectez la box d’abord.</span>}
              </div>
              {wifiRadios.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-[16px] border border-[#e7eaf3] dark:border-[var(--mg-border)] bg-[#fbfbfe] dark:bg-[var(--mg-surface-subtle)] p-4">
                  <div className="space-y-1.5 sm:col-span-2 min-w-0">
                    <label htmlFor="mg-wifi-ssid" className="block text-[13px] font-bold text-[var(--mg-ink)]">Réseau Wi-Fi</label>
                    <select id="mg-wifi-ssid" value={wifiSsid} onChange={(e) => setWifiSsid(e.target.value)} className="mg-input min-h-[50px] bg-white dark:bg-[var(--mg-surface)]">
                      {wifiRadios.map((r) => (<option key={r.internal} value={r.internal}>{r.name || r.internal} ({r.internal}{r.band ? ` · ${r.band}` : ''})</option>))}
                    </select>
                  </div>
                  <div className="space-y-1.5 min-w-0"><label htmlFor="mg-wifi-pass" className="block text-[13px] font-bold text-[var(--mg-ink)]">Nouveau mot de passe</label><input id="mg-wifi-pass" type={wifiShow ? 'text' : 'password'} value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} className="mg-input min-h-[50px] bg-white dark:bg-[var(--mg-surface)]" placeholder="8 caractères minimum" autoComplete="new-password" /></div>
                  <div className="space-y-1.5 min-w-0"><label htmlFor="mg-wifi-pass2" className="block text-[13px] font-bold text-[var(--mg-ink)]">Confirmer le mot de passe</label><input id="mg-wifi-pass2" type={wifiShow ? 'text' : 'password'} value={wifiPass2} onChange={(e) => setWifiPass2(e.target.value)} className="mg-input min-h-[50px] bg-white dark:bg-[var(--mg-surface)]" placeholder="Répétez le mot de passe" autoComplete="new-password" /></div>
                  <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-[13px] text-[var(--mg-ink-secondary)] min-h-[44px]"><input type="checkbox" checked={wifiShow} onChange={(e) => setWifiShow(e.target.checked)} /><span>Afficher le mot de passe</span></label>
                    <Button variant="primary" size="sm" onClick={() => { void submitWifiPassword(); }} disabled={wifiSaving || !data.router.connected} className="w-full sm:w-auto min-h-[46px]"><Check className="w-4 h-4" /><span>{wifiSaving ? 'Enregistrement…' : 'Changer le mot de passe'}</span></Button>
                  </div>
                </div>
              )}
              {wifiMsg && <p className={`text-[13px] font-medium break-words ${wifiMsg.tone === 'success' ? 'text-[var(--mg-success)]' : wifiMsg.tone === 'danger' ? 'text-[var(--mg-danger)]' : 'text-[var(--mg-ink-secondary)]'}`}>{wifiMsg.text}</p>}
            </div>
          </Card>

          <Card title="Connexion à la box" subtitle="Session d’administration de la box">
            {/* Correctif 2/3 : pas de colonne gauche écrasée, texte complet visible */}
            <div className="flex flex-col gap-4">
              <div className="min-w-0 rounded-[16px] border border-[#e7eaf3] dark:border-[var(--mg-border)] bg-[#fbfbfe] dark:bg-[var(--mg-surface-subtle)] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Session d'administration</h4>
                    <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] break-words">{data.router.connected ? 'Ouverte : MacGuard peut lire et mettre à jour la liste blanche.' : 'Fermée : la surveillance automatique est actuellement en pause.'}</p>
                  </div>
                  <span className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${data.router.connected ? 'bg-[#ecfdf5] text-[#047857] border-[#a7f3d0]' : 'bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]'}`}>{data.router.connected ? 'Connectée' : 'Déconnectée'}</span>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <Button variant="secondary" size="sm" disabled={data.router.connected} onClick={onRouterLogin} className="w-full sm:w-auto min-h-[44px]"><Power className="w-4 h-4" /><span>Connecter</span></Button>
                <Button variant="danger-soft" size="sm" disabled={!data.router.connected} onClick={onRouterLogout} className="w-full sm:w-auto min-h-[44px]">Déconnecter</Button>
              </div>
            </div>
          </Card>

          <Card title="Apparence et application">
            <div className="flex flex-col gap-4">
              <div className="min-w-0">
                <h4 className="text-[15px] font-extrabold text-[var(--mg-ink)]">Thème visuel</h4>
                <p className="mt-1 text-[13px] text-[var(--mg-ink-secondary)] break-words">Choisissez un thème clair, sombre ou synchronisé avec votre système.</p>
              </div>
              <div><SegmentedControl<ThemeMode> label="Choisir le thème" value={theme} onChange={onThemeChange} options={[{ value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }, { value: 'auto', label: 'Auto' }]} /></div>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Résumé des limites" subtitle="Capacité actuelle et repère matériel">
            <div className="rounded-[20px] border border-[#dfe5ff] dark:border-[var(--mg-border)] bg-[linear-gradient(180deg,#ffffff_0%,#f4f6ff_100%)] dark:bg-[var(--mg-surface-subtle)] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,.9)]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[40px] leading-none font-extrabold tracking-[-0.03em] text-[var(--mg-ink)]">{limitValue}</div>
                  <p className="mt-2 text-[13px] text-[var(--mg-ink-secondary)]">appareils distincts autorisés</p>
                </div>
                {/* Correctif 1 : badge dépassement clair */}
                {isOverLimit ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#fef2f2] text-[#b91c1c] text-[12px] font-extrabold border border-[#fecaca]"><AlertTriangle className="w-3.5 h-3.5" />Dépassement</span>
                ) : (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#ecfdf5] text-[#047857] text-[12px] font-bold border border-[#a7f3d0]">Dans la limite</span>
                )}
              </div>
              <div className="mt-5">
                <div className="flex items-center justify-between gap-3 text-[13px] mb-2">
                  <span className="font-medium text-[var(--mg-ink-secondary)]">Occupés actuellement</span>
                  <span className={`font-extrabold mg-tabular ${isOverLimit ? 'text-[#b91c1c]' : 'text-[var(--mg-ink)]'}`}>{used} / {limitValue}</span>
                </div>
                <div className="h-3 rounded-full bg-[#e9ebf5] dark:bg-[var(--mg-border)] overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${isOverLimit ? 'bg-[linear-gradient(90deg,#ef4444,#b91c1c)]' : 'bg-[linear-gradient(90deg,#6366f1,#4338ca)]'}`} style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-2 text-[12px] text-[var(--mg-ink-muted)]">{pct}% de la limite configurée</p>
                {isOverLimit && <p className="mt-2 text-[12.5px] font-semibold text-[#b91c1c] break-words">La limite est dépassée de {overBy} appareil{overBy > 1 ? 's' : ''}. Réduisez les appareils autorisés ou augmentez la limite.</p>}
              </div>
            </div>
            <p className="mt-4 text-[13px] leading-relaxed text-[var(--mg-ink-secondary)] break-words">
              La box Celtis accepte au maximum <strong className="font-semibold text-[var(--mg-ink)] mg-tabular">{routerMaxPerSsid}</strong> adresses MAC par bande Wi-Fi. MacGuard vous alerte dès qu'une bande approche de la saturation.
              {limitValue > routerMaxPerSsid && <span className="block mt-2 text-[12.5px] text-[#92400e]">Votre limite globale ({limitValue}) est supérieure au maximum par bande ({routerMaxPerSsid}). La limite réelle peut être atteinte plus tôt sur une bande.</span>}
            </p>
          </Card>

          <Card title="Plus d’options" subtitle="Sécurité, aide et diagnostic">
            <div className="space-y-2.5">
              {[
                { id: 'securite' as const, label: 'Utilisateurs & sécurité', desc: 'Mots de passe et accès', Icon: Lock, tint: 'bg-[#eef2ff] text-[#4338ca]' },
                { id: 'diagnostic' as const, label: 'Diagnostic', desc: 'Vérifier le fonctionnement de l’app', Icon: Stethoscope, tint: 'bg-[#ecfeff] text-[#0e7490]' },
                { id: 'guide' as const, label: "Guide d’utilisation", desc: 'Aide et explications', Icon: BookOpen, tint: 'bg-[#f5f3ff] text-[#6d28d9]' },
              ].map(({ id, label, desc, Icon, tint }) => (
                <button key={id} type="button" onClick={() => navigate(id)} className="w-full flex items-center gap-3 p-3.5 rounded-[18px] border border-[#e4e8f5] dark:border-[var(--mg-border)] bg-[linear-gradient(180deg,#ffffff_0%,#fbfbff_100%)] dark:bg-[var(--mg-surface)] hover:bg-[#f7f8ff] dark:hover:bg-[var(--mg-surface-subtle)] hover:border-[#c7d2fe] hover:shadow-[0_8px_20px_rgba(67,56,202,.08)] text-left shadow-[0_2px_6px_rgba(17,24,39,.04)] transition-all">
                  <span className={`w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,.7)] ${tint}`}><Icon className="w-5 h-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-extrabold text-[var(--mg-ink)] break-words">{label}</span>
                    <span className="block text-[12px] text-[var(--mg-ink-secondary)] break-words mt-0.5">{desc}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--mg-ink-muted)] shrink-0" />
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 12. Diagnostic */
export function DiagnosticsView({
  data,
  navigate,
  onRefresh,
  notify,
}: ViewProps & {
  onRefresh: () => void;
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
          <>
            <Button variant="secondary" onClick={onRefresh}>
              <RefreshCw className="w-4 h-4" />
              <span>Actualiser</span>
            </Button>
            <Button variant="primary" onClick={handleCopyReport}>
              <Copy className="w-4 h-4" />
              <span>Copier le rapport</span>
            </Button>
          </>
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

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-6">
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

          <Card title="Capture locale" subtitle="Diagnostic de l'analyse réseau">
            <KeyValueGrid
              rows={[
                {
                  label: 'État',
                  value: data.capture.running ? (
                    <SemanticText tone="success">Active</SemanticText>
                  ) : (
                    <SemanticText tone="muted">Inactive</SemanticText>
                  ),
                },
                { label: 'Interface', value: data.capture.interface, mono: true },
                {
                  label: 'Paquets analysés',
                  value: data.capture.packets.toLocaleString('fr-FR'),
                  mono: true,
                },
                { label: 'Adresses résolues', value: String(data.capture.resolved), mono: true },
              ]}
            />
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Environnement et raccourcis">
            <KeyValueGrid
              rows={[
                { label: 'Version', value: '1.4', mono: true },
                { label: 'Police principale', value: 'Manrope (locale)' },
                { label: 'Police données', value: 'JetBrains Mono (locale)' },
                { label: 'Intervalle', value: `${data.monitor.interval} s`, mono: true },
                { label: 'Accès', value: data.loopback_only ? 'Boucle locale' : 'Réseau local' },
              ]}
            />
            <div className="flex flex-col gap-2 mt-5 pt-4 border-t border-[var(--mg-border)]">
              <Button variant="secondary" size="sm" block onClick={() => navigate('surveillance')}>
                Ouvrir la surveillance
              </Button>
              <Button variant="secondary" size="sm" block onClick={() => navigate('routeur')}>
                Voir les infos routeur
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
