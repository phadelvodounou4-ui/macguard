import React, { useState } from 'react';
import {
  Activity,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Palette,
  RefreshCw,
  Router,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  Users,
} from 'lucide-react';
import type { AppSettings, MacGuardState, SettingsSection, SsidBand } from '../types/macguard';
import { evaluatePasswordStrength, generateStrongPassword } from '../utils/format';
import {
  BackHeader,
  Button,
  Card,
  FieldLabel,
  Input,
  Select,
  StatusText,
  Switch,
  VerticalOptionRow,
  cn,
} from '../components/ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

interface SettingsViewProps {
  state: MacGuardState;
  initialSection?: SettingsSection | null;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUpdateWifiPassword: (band: SsidBand, pw: string) => void;
  onUpdateTethering: (patch: Partial<MacGuardState['tethering']>) => void;
  onRunDiagnostics: () => Promise<void>;
  runningDiag: boolean;
  onNotify: (message: string, tone?: 'ok' | 'warn' | 'danger' | 'info') => void;
}

export function SettingsView({
  state,
  initialSection = null,
  onUpdateSettings,
  onUpdateWifiPassword,
  onUpdateTethering,
  onRunDiagnostics,
  runningDiag,
  onNotify,
}: SettingsViewProps) {
  const [section, setSection] = useState<SettingsSection | null>(initialSection);

  // Retour Android : revenir au menu des paramètres.
  useBackHandler(section !== null, BACK_PRIORITY.subview, () => {
    setSection(null);
    return true;
  });

  // Local editable drafts
  const [routerUrl, setRouterUrl] = useState(state.settings.routerUrl);
  const [routerUsername, setRouterUsername] = useState(state.settings.routerUsername);
  const [routerTimeout, setRouterTimeout] = useState(state.settings.routerLockTimeoutSec);

  const [globalLimit, setGlobalLimit] = useState(state.settings.globalDeviceLimit);
  const [warningHours, setWarningHours] = useState(state.settings.expiryWarningHours);

  const s24 = state.ssids.find((s) => s.band === '2.4G');
  const s5 = state.ssids.find((s) => s.band === '5G');
  const [pw24, setPw24] = useState(s24?.password ?? '');
  const [pw5, setPw5] = useState(s5?.password ?? '');
  const [showPw24, setShowPw24] = useState(false);
  const [showPw5, setShowPw5] = useState(false);

  const [pinCode, setPinCode] = useState(state.settings.pinCode);

  const handleSaveRouter = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      routerUrl: routerUrl.trim(),
      routerUsername: routerUsername.trim(),
      routerLockTimeoutSec: Math.max(10, Math.min(120, Number(routerTimeout) || 25)),
    });
    onNotify('Paramètres de connexion à la box enregistrés.', 'ok');
  };

  const handleSaveLimits = (e: React.FormEvent) => {
    e.preventDefault();
    const clamped = Math.max(1, Math.min(16, Number(globalLimit) || 12));
    onUpdateSettings({
      globalDeviceLimit: clamped,
      expiryWarningHours: Math.max(1, Math.min(48, Number(warningHours) || 6)),
    });
    onNotify(`Limite globale fixée à ${clamped} appareils autorisés.`, 'ok');
  };

  const handleSaveWifi = (band: SsidBand) => {
    const pw = band === '2.4G' ? pw24 : pw5;
    if (pw.length < 8) {
      onNotify('Le mot de passe Wi-Fi doit contenir au moins 8 caractères.', 'warn');
      return;
    }
    onUpdateWifiPassword(band, pw);
    onNotify(`Clé Wi-Fi mise à jour sur ${band === '5G' ? 'Celtis-5G' : 'Celtis-2.4G'}.`, 'ok');
  };

  const strength24 = evaluatePasswordStrength(pw24);
  const strength5 = evaluatePasswordStrength(pw5);

  const themeLabel =
    state.settings.theme === 'dark' ? 'Sombre' : state.settings.theme === 'system' ? 'Système' : 'Clair';

  const hasDiagIssue = state.diagnostics.some((d) => d.status !== 'ok');

  // Menu vertical aligné — chaque option ouvre son propre panneau au clic
  if (!section) {
    return (
      <div className="max-w-3xl space-y-6">
        <section>
          <div className="px-1 mb-2 text-[12.5px] font-medium text-[var(--mg-ink-muted)]">Réglages principaux</div>
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            <VerticalOptionRow
              icon={<Router className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Connexion à la box"
              subtitle={`${state.router.model} · ${state.settings.routerUrl}`}
              meta={state.router.wanStatus === 'online' ? 'OK' : 'Hors ligne'}
              tone={state.router.wanStatus === 'online' ? 'primary' : 'warn'}
              onClick={() => setSection('router')}
            />
            <VerticalOptionRow
              icon={<SlidersHorizontal className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Limites et alertes"
              subtitle={`Max ${state.settings.globalDeviceLimit} autorisés · alerte ${state.settings.expiryWarningHours} h avant`}
              meta={`${state.limit.authorizedCount}/${state.settings.globalDeviceLimit}`}
              onClick={() => setSection('limits')}
            />
            <VerticalOptionRow
              icon={<KeyRound className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Mot de passe Wi-Fi"
              subtitle="Clés WPA pour Celtis-2.4G et Celtis-5G"
              onClick={() => setSection('wifi')}
            />
            <VerticalOptionRow
              icon={<Activity className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Détection de partage"
              subtitle={
                state.tethering.enabled
                  ? `Active · sensibilité ${state.tethering.sensitivity === 'low' ? 'faible' : state.tethering.sensitivity === 'strict' ? 'stricte' : 'normale'}`
                  : 'Désactivée'
              }
              tone={state.tethering.trafficSourceAvailable ? 'neutral' : 'warn'}
              onClick={() => setSection('tethering')}
            />
            <VerticalOptionRow
              icon={<Palette className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Apparence"
              subtitle="Thème clair, sombre ou système"
              meta={themeLabel}
              onClick={() => setSection('appearance')}
            />
          </Card>
        </section>

        <section>
          <div className="px-1 mb-2 text-[12.5px] font-medium text-[var(--mg-ink-muted)]">Plus d’options</div>
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            <VerticalOptionRow
              icon={<Users className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Utilisateurs & sécurité"
              subtitle={state.settings.pinEnabled ? 'Code PIN activé' : 'Aucun code PIN configuré'}
              onClick={() => setSection('security')}
            />
            <VerticalOptionRow
              icon={<Stethoscope className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Diagnostic"
              subtitle="Session box, latence, source de trafic et stockage"
              meta={hasDiagIssue ? 'À vérifier' : 'Sain'}
              tone={hasDiagIssue ? 'warn' : 'ok'}
              onClick={() => setSection('diagnostic')}
            />
            <VerticalOptionRow
              icon={<BookOpen className="h-4.5 w-4.5" aria-hidden="true" />}
              title="Guide"
              subtitle="Fonctionnement de la box et bonnes pratiques APK"
              onClick={() => setSection('guide')}
            />
          </Card>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-5 animate-mg-fade">
      {section === 'router' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Connexion à la box"
            subtitle={`Paramètres d’accès à la ${state.router.model} « ${state.router.provider} »`}
            onBack={() => setSection(null)}
          />
          <Card>
            <p className="text-[13.5px] text-[var(--mg-ink-muted)] leading-relaxed">
              Une seule session d’administration est maintenue ouverte à la fois pour éviter de bloquer l’interface opérateur.
            </p>
            <form onSubmit={handleSaveRouter} className="mt-5 space-y-4">
              <div>
                <FieldLabel htmlFor="router-url">Adresse de la box</FieldLabel>
                <Input
                  id="router-url"
                  value={routerUrl}
                  onChange={(e) => setRouterUrl(e.target.value)}
                  className="font-mono"
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="router-user">Identifiant administrateur</FieldLabel>
                <Input
                  id="router-user"
                  value={routerUsername}
                  onChange={(e) => setRouterUsername(e.target.value)}
                  className="font-mono"
                  required
                />
              </div>
              <div>
                <FieldLabel htmlFor="router-timeout">Délai de libération de session (secondes)</FieldLabel>
                <Input
                  id="router-timeout"
                  type="number"
                  min={10}
                  max={120}
                  value={routerTimeout}
                  onChange={(e) => setRouterTimeout(Number(e.target.value))}
                  className="font-mono tabular-nums"
                />
              </div>

              <div className="pt-3 border-t border-[var(--mg-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-[12.5px] text-[var(--mg-ink-muted)]">
                  Mode actuel : {state.router.sessionMode === 'standalone' ? 'Android autonome' : 'PC Python'}
                </span>
                <Button type="submit" variant="primary" size="sm">
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Enregistrer
                </Button>
              </div>
            </form>
          </Card>
        </>
      ) : null}

      {section === 'limits' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Limites et alertes"
            subtitle="Plafond global MacGuard indépendant du maximum de 8 entrées par SSID"
            onBack={() => setSection(null)}
          />
          <Card>
            <form onSubmit={handleSaveLimits} className="space-y-5">
              <div>
                <FieldLabel htmlFor="global-limit">Limite globale d’appareils autorisés</FieldLabel>
                <Input
                  id="global-limit"
                  type="number"
                  min={1}
                  max={16}
                  value={globalLimit}
                  onChange={(e) => setGlobalLimit(Number(e.target.value))}
                  className="font-mono tabular-nums"
                />
                <div className="mt-1 text-[12px] text-[var(--mg-ink-muted)]">
                  Actuellement {state.limit.authorizedCount} autorisés sur {state.settings.globalDeviceLimit}.
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="warning-hours">Alerter avant expiration (heures)</FieldLabel>
                <Input
                  id="warning-hours"
                  type="number"
                  min={1}
                  max={48}
                  value={warningHours}
                  onChange={(e) => setWarningHours(Number(e.target.value))}
                  className="font-mono tabular-nums"
                />
                <div className="mt-1 text-[12px] text-[var(--mg-ink-muted)]">
                  Affiche les forfaits concernés dans la section « À traiter ».
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--mg-border)]">
                <Switch
                  checked={state.settings.localNotifications}
                  onChange={(localNotifications) => onUpdateSettings({ localNotifications })}
                  label="Alertes locales sur l’appareil"
                  description="Signale les nouveaux appareils détectés, partages suspects et expirations."
                />
              </div>

              <div className="pt-3 border-t border-[var(--mg-border)] flex justify-end">
                <Button type="submit" variant="primary" size="sm">
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Appliquer
                </Button>
              </div>
            </form>
          </Card>
        </>
      ) : null}

      {section === 'wifi' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Mot de passe Wi-Fi"
            subtitle="Modifiez séparément les clés WPA de chaque bande"
            onBack={() => setSection(null)}
          />
          <div className="space-y-4">
            {[
              { band: '2.4G' as SsidBand, label: 'Celtis-2.4G (2,4 GHz)', value: pw24, setValue: setPw24, show: showPw24, setShow: setShowPw24, strength: strength24 },
              { band: '5G' as SsidBand, label: 'Celtis-5G (5 GHz)', value: pw5, setValue: setPw5, show: showPw5, setShow: setShowPw5, strength: strength5 },
            ].map((item) => (
              <Card key={item.band} className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[15.5px] font-semibold text-[var(--mg-ink)] font-mono">{item.label}</h3>
                    <p className="text-[12.5px] text-[var(--mg-ink-muted)]">
                      Sécurité WPA2/WPA3 · Robustesse :{' '}
                      <strong
                        className={cn(
                          item.strength.score === 3
                            ? 'text-[var(--mg-ok)]'
                            : item.strength.score === 2
                              ? 'text-[var(--mg-warn)]'
                              : 'text-[var(--mg-danger)]',
                        )}
                      >
                        {item.strength.label}
                      </strong>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const next = generateStrongPassword(14);
                      item.setValue(next);
                      item.setShow(true);
                    }}
                  >
                    Générer
                  </Button>
                </div>

                <div className="space-y-2.5">
                  <div className="relative">
                    <Input
                      type={item.show ? 'text' : 'password'}
                      value={item.value}
                      onChange={(e) => item.setValue(e.target.value)}
                      className="font-mono pr-10"
                      aria-label={`Mot de passe ${item.label}`}
                    />
                    <button
                      type="button"
                      onClick={() => item.setShow((v) => !v)}
                      aria-label={item.show ? 'Masquer' : 'Afficher'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-muted)] cursor-pointer"
                    >
                      {item.show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <div className="flex justify-end">
                    <Button variant="primary" size="sm" onClick={() => handleSaveWifi(item.band)}>
                      Mettre à jour
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </>
      ) : null}

      {section === 'tethering' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Détection de partage"
            subtitle="Repérage des téléphones ou PC redistribuant le Wi-Fi"
            onBack={() => setSection(null)}
          />
          <Card className="space-y-5">
            <Switch
              checked={state.tethering.enabled}
              onChange={(enabled) => onUpdateTethering({ enabled })}
              label="Activer l’analyse de partage"
              description="Remonte les appareils suspects sur le Tableau de bord et dans Surveillance."
            />

            <div className="pt-4 border-t border-[var(--mg-border)] space-y-4">
              <div>
                <FieldLabel htmlFor="teth-sens">Sensibilité</FieldLabel>
                <Select
                  id="teth-sens"
                  value={state.tethering.sensitivity}
                  onChange={(e) =>
                    onUpdateTethering({ sensitivity: e.target.value as MacGuardState['tethering']['sensitivity'] })
                  }
                >
                  <option value="low">Faible (moins d’alertes)</option>
                  <option value="normal">Normale (recommandée)</option>
                  <option value="strict">Stricte</option>
                </Select>
              </div>
              <div>
                <FieldLabel htmlFor="teth-conn">Seuil connexions simultanées</FieldLabel>
                <Input
                  id="teth-conn"
                  type="number"
                  min={20}
                  max={250}
                  value={state.tethering.connectionSpikeThreshold}
                  onChange={(e) => onUpdateTethering({ connectionSpikeThreshold: Number(e.target.value) || 60 })}
                  className="font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--mg-border)]">
              <Switch
                checked={state.tethering.trafficSourceAvailable}
                onChange={(trafficSourceAvailable) => onUpdateTethering({ trafficSourceAvailable })}
                label="Source de trafic LAN active"
                description="Permet de tester l’alerte « voir le diagnostic » dans Surveillance."
              />
            </div>
          </Card>
        </>
      ) : null}

      {section === 'appearance' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Apparence"
            subtitle="Choisissez le thème clair, sombre ou automatique"
            onBack={() => setSection(null)}
          />
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            {(
              [
                { id: 'light', label: 'Clair', desc: 'Fond lumineux et accent bleu cobalt' },
                { id: 'dark', label: 'Sombre', desc: 'Ardoise profonde reposante la nuit' },
                { id: 'system', label: 'Système', desc: 'Suit automatiquement le réglage de l’appareil' },
              ] as const
            ).map((opt) => {
              const active = state.settings.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: opt.id })}
                  className={cn(
                    'flex w-full items-center justify-between gap-4 px-5 py-4 min-h-[64px] text-left transition-colors cursor-pointer',
                    active ? 'bg-[var(--mg-primary-soft)]' : 'hover:bg-[var(--mg-surface-muted)]/70',
                  )}
                >
                  <div>
                    <div className="text-[14.5px] font-semibold text-[var(--mg-ink)]">{opt.label}</div>
                    <div className="mt-0.5 text-[12.5px] text-[var(--mg-ink-muted)]">{opt.desc}</div>
                  </div>
                  {active ? <Check className="h-4.5 w-4.5 text-[var(--mg-primary-text)] shrink-0" /> : null}
                </button>
              );
            })}
          </Card>
        </>
      ) : null}

      {section === 'security' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Utilisateurs & sécurité"
            subtitle="Code PIN local et postes gestionnaires autorisés"
            onBack={() => setSection(null)}
          />
          <div className="space-y-4">
            <Card className="space-y-4">
              <div className="flex items-start gap-3">
                <Lock className="h-5 w-5 text-[var(--mg-ink-secondary)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="text-[15px] font-semibold text-[var(--mg-ink)]">Verrouillage de l’application</h3>
                  <p className="mt-0.5 text-[13px] text-[var(--mg-ink-muted)]">
                    Protégez l’ouverture de MacGuard par un code PIN stocké localement.
                  </p>
                </div>
              </div>

              <Switch
                checked={state.settings.pinEnabled}
                onChange={(pinEnabled) => onUpdateSettings({ pinEnabled })}
                label="Exiger un code PIN administrateur"
              />

              {state.settings.pinEnabled ? (
                <div className="space-y-3 pt-2 border-t border-[var(--mg-border)]">
                  <div>
                    <FieldLabel htmlFor="pin-code">Code PIN (4 à 6 chiffres)</FieldLabel>
                    <Input
                      id="pin-code"
                      type="password"
                      maxLength={6}
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))}
                      className="font-mono tracking-widest max-w-[200px]"
                      placeholder="••••"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      if (pinCode.length < 4) {
                        onNotify('Saisissez au moins 4 chiffres.', 'warn');
                        return;
                      }
                      onUpdateSettings({ pinCode });
                      onNotify('Code PIN enregistré.', 'ok');
                    }}
                  >
                    Enregistrer le PIN
                  </Button>
                </div>
              ) : null}
            </Card>

            <Card padded={false} className="overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--mg-border)]">
                <h3 className="text-[14.5px] font-semibold text-[var(--mg-ink)]">Postes gestionnaires autorisés</h3>
              </div>
              <div className="divide-y divide-[var(--mg-border)]">
                {state.settings.managers.map((m) => (
                  <div key={m.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[14px] font-medium text-[var(--mg-ink)]">{m.name}</div>
                      <div className="text-[12.5px] text-[var(--mg-ink-muted)]">{m.role}</div>
                    </div>
                    <StatusText tone="ok">Actif</StatusText>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      ) : null}

      {section === 'diagnostic' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Diagnostic"
            subtitle="Vérifie la session routeur, la latence, le trafic et le stockage local"
            onBack={() => setSection(null)}
            action={
              <Button size="sm" variant="primary" loading={runningDiag} onClick={onRunDiagnostics}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Lancer un test
              </Button>
            }
          />
          <Card padded={false} className="divide-y divide-[var(--mg-border)] overflow-hidden">
            {state.diagnostics.map((chk) => (
              <div key={chk.id} className="px-5 py-4 space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-semibold text-[var(--mg-ink)]">{chk.label}</span>
                  <StatusText tone={chk.status === 'ok' ? 'ok' : chk.status === 'warn' ? 'warn' : 'danger'}>
                    {chk.value}
                  </StatusText>
                </div>
                <p className="text-[12.5px] text-[var(--mg-ink-muted)]">{chk.detail}</p>
              </div>
            ))}
          </Card>
        </>
      ) : null}

      {section === 'guide' ? (
        <>
          <BackHeader
            label="Tous les paramètres"
            title="Guide"
            subtitle="Règles essentielles pour la box Huawei HG8145V6 « Celtis »"
            onBack={() => setSection(null)}
          />
          <Card className="space-y-4">
            <div className="flex items-start gap-3 pb-3 border-b border-[var(--mg-border)]">
              <ShieldCheck className="h-5 w-5 text-[var(--mg-primary-text)] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-[13.5px] text-[var(--mg-ink-secondary)] leading-relaxed">
                Consultez ces points avant d’ajouter ou de retirer des équipements ou de mettre à jour l’application Android.
              </p>
            </div>
            <div className="space-y-4 text-[13.5px] text-[var(--mg-ink-secondary)] leading-relaxed">
              <div>
                <h3 className="font-semibold text-[var(--mg-ink)]">1. Une seule session d’administration</h3>
                <p className="mt-1">
                  La box opérateur n’accepte qu’une session ouverte à la fois. MacGuard libère la session après chaque synchronisation.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-[var(--mg-ink)]">2. Limite matérielle de 8 entrées par SSID</h3>
                <p className="mt-1">
                  Chaque bande Wi-Fi accepte au maximum 8 adresses MAC en liste blanche (8 sur Celtis-2.4G + 8 sur Celtis-5G).
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-[var(--mg-ink)]">3. Appareils retirés &amp; forfaits 24 h / 48 h</h3>
                <p className="mt-1">
                  Un appareil retiré ou expiré reste visible dans son onglet dédié pour être réautorisé en un clic.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-[var(--mg-ink)]">4. Mise à jour Android sans perte de données</h3>
                <p className="mt-1">
                  Installez toujours l’APK par-dessus l’existant via{' '}
                  <code className="font-mono text-[12.5px] bg-[var(--mg-surface-muted)] px-1.5 py-0.5 rounded-[5px] text-[var(--mg-ink)]">
                    adb install -r MacGuard-debug.apk
                  </code>
                  .
                </p>
              </div>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
