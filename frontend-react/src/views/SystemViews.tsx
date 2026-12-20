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
  // Resynchronise les champs quand la valeur réelle côté serveur change.
  useEffect(() => {
    setLimitVal(String(data.limit.value));
  }, [data.limit.value]);
  useEffect(() => {
    setThresholdVal(String(data.heavy_usage_threshold_mb));
  }, [data.heavy_usage_threshold_mb]);
  useEffect(() => {
    const next = resolveTetheringSettings(data.tethering_settings ?? DEFAULT_TETHERING_SETTINGS);
    setTethEnabled(next.enabled);
    setTethMedium(String(next.mediumThreshold));
    setTethHigh(String(next.highThreshold));
    setTethHeavyMb(String(next.totalHeavyMb));
    setTethRatio(String(next.ratioMultiplier));
    setTethRepeat(String(next.repeatCountThreshold));
  }, [data.tethering_settings]);
  const stats = getDeviceStats(data);
  const pct = Math.min(100, Math.round((stats.used / Math.max(1, data.limit.value)) * 100));

  const loadWifiRadios = async () => {
    setWifiLoading(true);
    setWifiMsg(null);
    try {
      const res = await api<{ ok?: boolean; radios?: Array<{ internal: string; name: string; band: string; enabled: boolean }> }>('/api/wifi', {});
      const radios = Array.isArray(res?.radios) ? res.radios : [];
      setWifiRadios(radios);
      if (radios.length > 0) {
        setWifiSsid((prev) => prev && radios.some((r) => r.internal === prev) ? prev : radios[0].internal);
      }
      if (radios.length === 0) {
        setWifiMsg({ tone: 'info', text: 'Aucun réseau Wi-Fi trouvé sur la box.' });
      }
    } catch (err) {
      setWifiMsg({ tone: 'danger', text: err instanceof Error && err.message ? err.message : 'Impossible de lire les réseaux Wi-Fi.' });
    } finally {
      setWifiLoading(false);
    }
  };

  const submitWifiPassword = async () => {
    const ssid = wifiSsid.trim();
    const pass = wifiPass;
    if (!ssid) {
      setWifiMsg({ tone: 'danger', text: 'Choisissez le réseau Wi-Fi à modifier.' });
      return;
    }
    if (pass.length < 8 || pass.length > 63) {
      setWifiMsg({ tone: 'danger', text: 'Le mot de passe Wi-Fi doit contenir entre 8 et 63 caractères.' });
      return;
    }
    if (pass !== wifiPass2) {
      setWifiMsg({ tone: 'danger', text: 'Les deux mots de passe ne correspondent pas.' });
      return;
    }
    const confirmed = window.confirm(`Changer le mot de passe du Wi-Fi "${wifiRadios.find(r => r.internal === ssid)?.name || ssid}" ?\n\nLes appareils connectés à ce Wi-Fi seront déconnectés et devront se reconnecter avec le nouveau mot de passe.`);
    if (!confirmed) return;
    setWifiSaving(true);
    setWifiMsg(null);
    try {
      await api('/api/wifi/password', { ssid, password: pass });
      setWifiPass('');
      setWifiPass2('');
      setWifiMsg({ tone: 'success', text: 'Mot de passe Wi-Fi modifié. Reconnectez vos appareils avec le nouveau mot de passe.' });
    } catch (err) {
      setWifiMsg({ tone: 'danger', text: err instanceof Error && err.message ? err.message : 'Impossible de modifier le mot de passe Wi-Fi.' });
    } finally {
      setWifiSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <ViewHead
        title="Paramètres"
        subtitle="Configurez les limites d'appareils, les alertes de consommation, la connexion box et l'apparence."
      />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2 space-y-6">
          <Card title="Limites et alertes">
            <div className="divide-y divide-[var(--mg-border)]">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-5">
                <div className="min-w-0 flex-1">
                  <h4 className="mg-heading-sm">Limite d'appareils</h4>
                  <p className="mg-body-secondary mt-0.5">
                    Nombre maximal d'appareils distincts autorisés (entre 1 et 64).
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={limitVal}
                    onChange={(e) => setLimitVal(e.target.value)}
                    aria-label="Limite d'appareils"
                    className="mg-input w-24 text-right mg-tabular"
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onSaveLimit(Number.parseInt(limitVal, 10))}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Enregistrer</span>
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-5">
                <div className="min-w-0 flex-1">
                  <h4 className="mg-heading-sm">Seuil d'alerte de consommation</h4>
                  <p className="mg-body-secondary mt-0.5">
                    Alerte visuelle si un appareil dépasse ce volume sur un intervalle (sans coupure).
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={thresholdVal}
                    onChange={(e) => setThresholdVal(e.target.value)}
                    aria-label="Seuil en Mo"
                    className="mg-input w-24 text-right mg-tabular"
                  />
                  <span className="text-[13px] text-[var(--mg-ink-secondary)]">Mo</span>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onSaveThreshold(Number.parseInt(thresholdVal, 10))}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Enregistrer</span>
                  </Button>
                </div>
              </div>
            </div>
          </Card>

          <Card
            title="Détection de partage (100 % téléphone)"
            subtitle="Seuils du score comportemental local — sans lecture TTL"
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--mg-border)]">
                <div className="min-w-0 flex-1">
                  <h4 className="mg-heading-sm">Analyse automatique dans l’app</h4>
                  <p className="mg-body-secondary mt-0.5">
                    Signale les appareils suspects selon le volume, l’écart à la médiane, le profil mobile et les répétitions.
                  </p>
                </div>
                <SegmentedControl<'on' | 'off'>
                  label="Activer la détection de partage"
                  value={tethEnabled ? 'on' : 'off'}
                  onChange={(val) => setTethEnabled(val === 'on')}
                  options={[
                    { value: 'on', label: 'Activée' },
                    { value: 'off', label: 'Désactivée' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label htmlFor="mg-teth-medium" className="mg-label block">
                    Seuil risque Moyen (/100)
                  </label>
                  <input
                    id="mg-teth-medium"
                    type="number"
                    min={20}
                    max={85}
                    value={tethMedium}
                    onChange={(e) => setTethMedium(e.target.value)}
                    className="mg-input text-right mg-tabular"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="mg-teth-high" className="mg-label block">
                    Seuil risque Fort (/100)
                  </label>
                  <input
                    id="mg-teth-high"
                    type="number"
                    min={40}
                    max={100}
                    value={tethHigh}
                    onChange={(e) => setTethHigh(e.target.value)}
                    className="mg-input text-right mg-tabular"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="mg-teth-heavy" className="mg-label block">
                    Volume élevé (Mo)
                  </label>
                  <input
                    id="mg-teth-heavy"
                    type="number"
                    min={50}
                    max={50000}
                    value={tethHeavyMb}
                    onChange={(e) => setTethHeavyMb(e.target.value)}
                    className="mg-input text-right mg-tabular"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="mg-teth-ratio" className="mg-label block">
                    Écart vs médiane (×)
                  </label>
                  <input
                    id="mg-teth-ratio"
                    type="number"
                    min={1.2}
                    max={10}
                    step={0.1}
                    value={tethRatio}
                    onChange={(e) => setTethRatio(e.target.value)}
                    className="mg-input text-right mg-tabular"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="mg-teth-repeat" className="mg-label block">
                    Alertes répétées (min.)
                  </label>
                  <input
                    id="mg-teth-repeat"
                    type="number"
                    min={1}
                    max={20}
                    value={tethRepeat}
                    onChange={(e) => setTethRepeat(e.target.value)}
                    className="mg-input text-right mg-tabular"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--mg-border)]">
                <p className="text-[12.5px] text-[var(--mg-ink-muted)]">
                  Aucune action automatique : vous confirmez toujours avant d’avertir, limiter ou bloquer.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() =>
                    onSaveTetheringSettings({
                      enabled: tethEnabled,
                      lowThreshold: currentTeth.lowThreshold,
                      mediumThreshold: Number.parseInt(tethMedium, 10),
                      highThreshold: Number.parseInt(tethHigh, 10),
                      totalHeavyMb: Number.parseInt(tethHeavyMb, 10),
                      ratioMultiplier: Number.parseFloat(tethRatio),
                      repeatWindowMinutes: currentTeth.repeatWindowMinutes,
                      repeatCountThreshold: Number.parseInt(tethRepeat, 10),
                    })
                  }
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Enregistrer les seuils</span>
                </Button>
              </div>
            </div>
          </Card>

          <Card
            title="Mot de passe Wi-Fi"
            subtitle="Changer le mot de passe d’un réseau Wi-Fi de la box"
          >
            <div className="space-y-4">
              <InlineAlert tone="warning" title="Attention :">
                Modifier le mot de passe déconnectera les appareils reliés à ce Wi-Fi. Ils devront se reconnecter avec le nouveau mot de passe.
              </InlineAlert>

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => { void loadWifiRadios(); }} disabled={wifiLoading || !data.router.connected}>
                  <RefreshCw className={`w-3.5 h-3.5 ${wifiLoading ? 'animate-spin' : ''}`} />
                  <span>{wifiLoading ? 'Chargement…' : 'Charger les réseaux Wi-Fi'}</span>
                </Button>
                {!data.router.connected && (
                  <span className="text-[12.5px] text-[var(--mg-ink-muted)]">Connectez la box d’abord.</span>
                )}
              </div>

              {wifiRadios.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1 sm:col-span-2">
                    <label htmlFor="mg-wifi-ssid" className="mg-label block">Réseau Wi-Fi</label>
                    <select
                      id="mg-wifi-ssid"
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      className="mg-input"
                    >
                      {wifiRadios.map((r) => (
                        <option key={r.internal} value={r.internal}>
                          {r.name || r.internal} ({r.internal}{r.band ? ` · ${r.band}` : ''})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="mg-wifi-pass" className="mg-label block">Nouveau mot de passe</label>
                    <input
                      id="mg-wifi-pass"
                      type={wifiShow ? 'text' : 'password'}
                      value={wifiPass}
                      onChange={(e) => setWifiPass(e.target.value)}
                      className="mg-input"
                      placeholder="8 caractères minimum"
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="mg-wifi-pass2" className="mg-label block">Confirmer le mot de passe</label>
                    <input
                      id="mg-wifi-pass2"
                      type={wifiShow ? 'text' : 'password'}
                      value={wifiPass2}
                      onChange={(e) => setWifiPass2(e.target.value)}
                      className="mg-input"
                      placeholder="Répétez le mot de passe"
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-[13px] text-[var(--mg-ink-secondary)]">
                      <input type="checkbox" checked={wifiShow} onChange={(e) => setWifiShow(e.target.checked)} />
                      <span>Afficher le mot de passe</span>
                    </label>
                    <Button variant="primary" size="sm" onClick={() => { void submitWifiPassword(); }} disabled={wifiSaving || !data.router.connected}>
                      <Check className="w-3.5 h-3.5" />
                      <span>{wifiSaving ? 'Enregistrement…' : 'Changer le mot de passe'}</span>
                    </Button>
                  </div>
                </div>
              )}

              {wifiMsg && (
                <p className={`text-[13px] font-medium ${wifiMsg.tone === 'success' ? 'text-[var(--mg-success)]' : wifiMsg.tone === 'danger' ? 'text-[var(--mg-danger)]' : 'text-[var(--mg-ink-secondary)]'}`}>
                  {wifiMsg.text}
                </p>
              )}
            </div>
          </Card>

          <Card title="Connexion à la box">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h4 className="mg-heading-sm">Session d'administration</h4>
                <p className="mg-body-secondary mt-0.5">
                  {data.router.connected
                    ? 'Ouverte : MacGuard peut lire et mettre à jour la liste blanche.'
                    : 'Fermée : la surveillance automatique est actuellement en pause.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={data.router.connected}
                  onClick={onRouterLogin}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>Connecter</span>
                </Button>
                <Button
                  variant="danger-soft"
                  size="sm"
                  disabled={!data.router.connected}
                  onClick={onRouterLogout}
                >
                  Déconnecter
                </Button>
              </div>
            </div>
          </Card>

          <Card title="Apparence et application">
            <div className="divide-y divide-[var(--mg-border)]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h4 className="mg-heading-sm">Thème visuel</h4>
                  <p className="mg-body-secondary mt-0.5">
                    Choisissez un thème clair, sombre ou synchronisé avec votre système.
                  </p>
                </div>
                <SegmentedControl<ThemeMode>
                  label="Choisir le thème"
                  value={theme}
                  onChange={onThemeChange}
                  options={[
                    { value: 'light', label: 'Clair' },
                    { value: 'dark', label: 'Sombre' },
                    { value: 'auto', label: 'Auto' },
                  ]}
                />
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Résumé des limites" subtitle="Capacité actuelle et repère matériel">
            <div className="mg-kpi text-[var(--mg-ink)]">{data.limit.value}</div>
            <p className="mg-body-secondary mt-1">appareils distincts autorisés</p>
            <div className="mt-4 pt-4 border-t border-[var(--mg-border)]">
              <div className="flex items-center justify-between text-[13px] mb-2">
                <span className="font-medium text-[var(--mg-ink-secondary)]">Occupés actuellement</span>
                <span className="font-bold text-[var(--mg-ink)] mg-tabular">
                  {stats.used} / {data.limit.value}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--mg-surface-subtle)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--mg-accent)]"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
            <p className="mg-body-secondary mt-4 pt-4 border-t border-[var(--mg-border)]">
              La box Celtis accepte au maximum{' '}
              <strong className="font-semibold text-[var(--mg-ink)] mg-tabular">
                {data.limit.router_max_per_ssid}
              </strong>{' '}
              adresses MAC par bande Wi-Fi. MacGuard vous alerte dès qu'une bande approche de la saturation.
            </p>
          </Card>

          <Card title="Plus d’options" subtitle="Sécurité, aide et diagnostic">
            <div className="space-y-2">
              {[
                { id: 'securite' as const, label: 'Utilisateurs & sécurité', desc: 'Mots de passe et accès', Icon: Lock },
                { id: 'diagnostic' as const, label: 'Diagnostic', desc: 'Vérifier le fonctionnement de l’app', Icon: Stethoscope },
                { id: 'guide' as const, label: "Guide d’utilisation", desc: 'Aide et explications', Icon: BookOpen },
              ].map(({ id, label, desc, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigate(id)}
                  className="w-full flex items-center gap-3 p-3 rounded-[14px] border border-[var(--mg-border)] bg-[var(--mg-surface)] hover:bg-[var(--mg-surface-subtle)] text-left"
                >
                  <span className="w-10 h-10 rounded-[12px] bg-[#eef2ff] text-[#4338ca] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-bold text-[var(--mg-ink)]">{label}</span>
                    <span className="block text-[12px] text-[var(--mg-ink-secondary)]">{desc}</span>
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
