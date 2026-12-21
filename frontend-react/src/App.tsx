import { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { getSavedLogin, IS_NATIVE_PLATFORM, macguardApi, storedTheme } from './api/macguard';
import { BACK_PRIORITY, dispatchBack, useBackHandler } from './nav/backStack';
import { AppShell } from './components/AppShell';
import { DeviceDetailModal } from './components/DeviceDetailModal';
import { LoginScreen } from './components/LoginScreen';
import { Button, Modal, ToastContainer, type ToastItem } from './components/ui';
import type {
  AccessPlan,
  AppSettings,
  DeviceCategory,
  MacDevice,
  MacFilterConfig,
  MacGuardState,
  NavRoute,
  ScheduleRule,
  SettingsSection,
  SsidBand,
} from './types/macguard';
import { ConnectView } from './views/ConnectView';
import { DashboardView } from './views/DashboardView';
import { DevicesView } from './views/DevicesView';
import { HistoryView } from './views/HistoryView';
import { MacFilterView } from './views/MacFilterView';
import { MonitoringView } from './views/MonitoringView';
import { SchedulesView } from './views/SchedulesView';
import { SettingsView } from './views/SettingsView';

function resolveTheme(theme: AppSettings['theme']): 'light' | 'dark' {
  if (theme === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return theme;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export default function App() {
  const [state, setState] = useState<MacGuardState | null>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | undefined>(undefined);
  const [savedLogin] = useState(() => getSavedLogin());
  const [route, setRoute] = useState<NavRoute>('dashboard');
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [runningDiag, setRunningDiag] = useState(false);
  const [selectedMac, setSelectedMac] = useState<string | null>(null);
  const [quitModalOpen, setQuitModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  // Pile des routes visitées (pour le bouton Retour Android) : la route
  // courante avant chaque navigation explicite y est empilée.
  const routeHistoryRef = useRef<NavRoute[]>([]);

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3600);
  }, []);

  // Session déjà ouverte ? (web PC avec cookie) Sinon écran de connexion :
  // sur Android la session routeur n'est jamais rouverte automatiquement.
  useEffect(() => {
    let cancelled = false;
    macguardApi
      .fetchState()
      .then((loaded) => {
        if (cancelled) return;
        setState(loaded);
        setAuthenticated(true);
      })
      .catch(() => {
        if (!cancelled) setAuthenticated(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resolvedTheme = resolveTheme(state ? state.settings.theme : storedTheme());

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [resolvedTheme]);

  // Retour Android, niveau route : revenir à la route précédente, sinon au
  // tableau de bord, puis (à la racine) demander confirmation avant de quitter
  // via la modale « Quitter » existante. Les couches supérieures (modales,
  // tiroir, sous-écrans) sont prioritaires et ont déjà été essayées avant.
  useBackHandler(authenticated === true && !quitModalOpen, BACK_PRIORITY.route, () => {
    let target = routeHistoryRef.current.pop();
    while (target === route) {
      target = routeHistoryRef.current.pop();
    }
    if (!target) {
      if (route === 'dashboard') {
        setQuitModalOpen(true);
        return true;
      }
      setRoute('dashboard');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    }
    setRoute(target);
    if (target === 'settings') {
      setSettingsSection(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  });

  // Pont natif : sur Android, le bouton Retour nous est transmis (l'app ne se
  // ferme plus toute seule). S'il n'est consommé par aucune couche (écran de
  // connexion, par exemple), on quitte proprement par le comportement natif.
  useEffect(() => {
    if (!IS_NATIVE_PLATFORM) return;
    let cancelled = false;
    let registration: { remove: () => Promise<void> } | undefined;
    CapacitorApp.addListener('backButton', () => {
      if (!dispatchBack()) {
        void CapacitorApp.exitApp();
      }
    })
      .then((handle) => {
        if (cancelled) {
          void handle.remove();
        } else {
          registration = handle;
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      void registration?.remove();
    };
  }, []);

  const handleLogin = useCallback(
    async (password: string, serverUrl: string, username?: string, rememberPassword?: boolean) => {
      const loaded = await macguardApi.login(password, serverUrl, username, rememberPassword);
      setState(loaded);
      setAuthenticated(true);
      setLoginNotice(undefined);
      notify('Connecté à la box. Bienvenue sur MacGuard.', 'ok');
    },
    [notify],
  );

  const handleLogout = useCallback(async () => {
    setQuitModalOpen(false);
    await macguardApi.logout().catch(() => undefined);
    setState(null);
    setSelectedMac(null);
    setAuthenticated(false);
    setLoginNotice('Session routeur libérée. Reconnectez-vous pour rouvrir la console.');
  }, []);

  const handleNavigate = (nextRoute: NavRoute) => {
    if (nextRoute !== route) {
      routeHistoryRef.current = [...routeHistoryRef.current.slice(-49), route];
    }
    setRoute(nextRoute);
    if (nextRoute === 'settings') {
      setSettingsSection(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDiagnostic = () => {
    if (route !== 'settings') {
      routeHistoryRef.current = [...routeHistoryRef.current.slice(-49), route];
    }
    setSettingsSection('diagnostic');
    setRoute('settings');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const next = await macguardApi.refresh();
      setState(next);
      notify(`Synchronisé avec ${next.router.model} (${next.router.latencyMs} ms).`, 'ok');
    } catch (err) {
      notify(errorMessage(err, 'Actualisation impossible.'), 'warn');
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleTheme = async () => {
    if (!state) return;
    const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
    try {
      setState(await macguardApi.updateSettings({ theme: nextTheme }));
    } catch (err) {
      notify(errorMessage(err, 'Changement de thème impossible.'), 'warn');
    }
  };

  const handleAuthorize = async (mac: string, plan: AccessPlan, ssid?: SsidBand, customExpiresAt?: string | null) => {
    try {
      const res = await macguardApi.authorizeDevice(mac, plan, ssid, customExpiresAt);
      setState(res.state);
      if (res.error) {
        notify(res.error, 'warn');
      } else {
        const label =
          plan === 'permanent' ? 'Accès permanent' : plan === 'custom' ? 'Fin d’accès programmée' : `Forfait ${plan}`;
        notify(`${label} appliqué.`, 'ok');
      }
    } catch (err) {
      notify(errorMessage(err, 'Autorisation impossible.'), 'warn');
    }
  };

  const handleRemove = async (mac: string) => {
    try {
      setState(await macguardApi.removeDeviceFromWhitelist(mac));
      notify('Appareil retiré de la liste blanche (visible dans Retirés).', 'info');
    } catch (err) {
      notify(errorMessage(err, 'Retrait impossible.'), 'warn');
    }
  };

  const handleBlock = async (mac: string) => {
    try {
      setState(await macguardApi.blockDevice(mac));
      notify('Appareil bloqué.', 'danger');
    } catch (err) {
      notify(errorMessage(err, 'Blocage impossible.'), 'warn');
    }
  };

  const handleDelete = async (mac: string) => {
    try {
      // Le moteur réel n'a pas de suppression définitive : « Supprimer » retire
      // de la liste blanche (l'appareil reste visible dans Retirés).
      setState(await macguardApi.deleteDevice(mac));
      notify('Appareil retiré de la liste blanche (visible dans Retirés).', 'info');
    } catch (err) {
      notify(errorMessage(err, 'Retrait impossible.'), 'warn');
    }
  };

  const handleUpdateDevice = async (
    mac: string,
    patch: Partial<Pick<MacDevice, 'name' | 'owner' | 'category' | 'notes' | 'ssid'>>,
  ) => {
    try {
      setState(await macguardApi.updateDevice(mac, patch));
      notify('Fiche appareil enregistrée.', 'ok');
    } catch (err) {
      notify(errorMessage(err, 'Enregistrement impossible.'), 'warn');
    }
  };

  const handleDismissHotspot = async (mac: string) => {
    try {
      setState(await macguardApi.dismissHotspotAlert(mac));
      notify('Alerte de partage ignorée.', 'info');
    } catch (err) {
      notify(errorMessage(err, 'Action impossible.'), 'warn');
    }
  };

  const handleAddManual = async (input: {
    mac: string;
    name: string;
    owner: string;
    category: DeviceCategory;
    ssid: SsidBand;
    plan: AccessPlan;
    customExpiresAt?: string | null;
    notes?: string;
  }): Promise<boolean> => {
    try {
      const res = await macguardApi.addDeviceByMac(input);
      setState(res.state);
      if (res.error) {
        notify(res.error, 'warn');
        return false;
      }
      notify(`${input.name} ajouté sur ${input.ssid === '5G' ? 'Celtis-5G' : 'Celtis-2.4G'}.`, 'ok');
      return true;
    } catch (err) {
      notify(errorMessage(err, 'Ajout impossible.'), 'warn');
      return false;
    }
  };

  const handleOpenTempWifi = async (minutes: number) => {
    try {
      setState(await macguardApi.openTemporaryWifi(minutes));
      notify(`Wi-Fi ouvert pendant ${minutes} min pour détection.`, 'warn');
    } catch (err) {
      notify(errorMessage(err, 'Ouverture temporaire impossible.'), 'warn');
    }
  };

  const handleCloseTempWifi = async () => {
    try {
      setState(await macguardApi.closeTemporaryWifi());
      notify('Filtrage MAC réactivé.', 'ok');
    } catch (err) {
      notify(errorMessage(err, 'Fermeture impossible.'), 'warn');
    }
  };

  const handleSimulateDetected = async () => {
    const before = state?.devices.length ?? 0;
    try {
      const next = await macguardApi.simulateDetectedDevice();
      setState(next);
      if (next.devices.length > before) {
        notify('Nouvel appareil détecté en attente de validation.', 'warn');
      } else {
        notify('Aucun nouvel appareil détecté lors de ce scan.', 'info');
      }
    } catch (err) {
      notify(errorMessage(err, 'Scan impossible.'), 'warn');
    }
  };

  const handleUpdateMacFilter = async (patch: Partial<MacFilterConfig>) => {
    try {
      setState(await macguardApi.updateMacFilter(patch));
      notify('Filtrage MAC mis à jour.', 'ok');
    } catch (err) {
      notify(errorMessage(err, 'Mise à jour du filtrage impossible.'), 'warn');
    }
  };

  const handleAddRule = async (rule: Omit<ScheduleRule, 'id'>) => {
    try {
      setState(await macguardApi.addScheduleRule(rule));
      notify(`Règle « ${rule.label} » créée.`, 'ok');
    } catch (err) {
      notify(errorMessage(err, 'Création de la règle impossible.'), 'warn');
    }
  };

  const handleToggleRule = async (id: string) => {
    try {
      setState(await macguardApi.toggleScheduleRule(id));
    } catch (err) {
      notify(errorMessage(err, 'Action impossible.'), 'warn');
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      setState(await macguardApi.deleteScheduleRule(id));
      notify('Règle supprimée.', 'info');
    } catch (err) {
      notify(errorMessage(err, 'Suppression impossible.'), 'warn');
    }
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    try {
      setState(await macguardApi.updateSettings(patch));
    } catch (err) {
      notify(errorMessage(err, 'Enregistrement des réglages impossible.'), 'warn');
    }
  };

  const handleUpdateWifiPassword = async (band: SsidBand, pw: string) => {
    try {
      setState(await macguardApi.updateWifiPassword(band, pw));
    } catch (err) {
      notify(errorMessage(err, 'Mot de passe Wi-Fi impossible à modifier.'), 'warn');
    }
  };

  const handleUpdateTethering = async (patch: Partial<MacGuardState['tethering']>) => {
    try {
      setState(await macguardApi.updateTethering(patch));
    } catch (err) {
      notify(errorMessage(err, 'Réglages de détection impossibles à enregistrer.'), 'warn');
    }
  };

  const handleRunDiagnostics = async () => {
    setRunningDiag(true);
    try {
      const next = await macguardApi.runDiagnostics();
      setState(next);
      notify('Diagnostic terminé.', 'ok');
    } catch (err) {
      notify(errorMessage(err, 'Diagnostic impossible.'), 'warn');
    } finally {
      setRunningDiag(false);
    }
  };

  const handleClearHistory = async () => {
    try {
      setState(await macguardApi.clearHistory());
      notify('Journal réinitialisé.', 'info');
    } catch (err) {
      notify(errorMessage(err, 'Effacement du journal impossible.'), 'warn');
    }
  };

  if (authenticated === false) {
    return (
      <>
        <LoginScreen
          onLogin={handleLogin}
          notice={loginNotice}
          serverUrl={savedLogin.url}
          routerUsername={savedLogin.username}
          routerPassword={savedLogin.password}
          rememberPassword={savedLogin.rememberPassword}
          standalone={IS_NATIVE_PLATFORM}
        />
        <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (!state) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[var(--mg-bg)] text-[var(--mg-ink-muted)] text-[14px]">
        Chargement de MacGuard…
      </div>
    );
  }

  const selectedDevice = selectedMac ? state.devices.find((d) => d.mac === selectedMac) ?? null : null;
  const pendingCount = state.devices.filter((d) => d.status === 'pending').length;
  const suspectCount = state.devices.filter((d) => d.hotspotSuspect).length;

  return (
    <>
      <AppShell
        activeRoute={route}
        onNavigate={handleNavigate}
        drawerOpen={drawerOpen}
        onDrawerOpenChange={setDrawerOpen}
        router={state.router}
        theme={resolvedTheme}
        onToggleTheme={handleToggleTheme}
        onRefresh={handleRefresh}
        refreshing={refreshing}
        onQuit={() => setQuitModalOpen(true)}
        pendingCount={pendingCount}
        suspectCount={suspectCount}
      >
        {route === 'dashboard' ? (
          <DashboardView
            state={state}
            onNavigate={handleNavigate}
            onSelectDevice={(d) => setSelectedMac(d.mac)}
            onAuthorize={handleAuthorize}
            onBlock={handleBlock}
            onDismissHotspot={handleDismissHotspot}
          />
        ) : null}

        {route === 'devices' ? (
          <DevicesView
            state={state}
            onSelectDevice={(d) => setSelectedMac(d.mac)}
            onAuthorize={handleAuthorize}
            onRemove={handleRemove}
            onBlock={handleBlock}
            onNavigate={handleNavigate}
          />
        ) : null}

        {route === 'connect' ? (
          <ConnectView
            state={state}
            onOpenTemporaryWifi={handleOpenTempWifi}
            onCloseTemporaryWifi={handleCloseTempWifi}
            onSimulateDetected={handleSimulateDetected}
            onAuthorize={handleAuthorize}
            onBlock={handleBlock}
            onAddManual={handleAddManual}
            onNavigate={handleNavigate}
          />
        ) : null}

        {route === 'schedules' ? (
          <SchedulesView
            state={state}
            onSelectDevice={(d) => setSelectedMac(d.mac)}
            onAuthorize={handleAuthorize}
            onRemove={handleRemove}
            onAddRule={handleAddRule}
            onToggleRule={handleToggleRule}
            onDeleteRule={handleDeleteRule}
          />
        ) : null}

        {route === 'mac-filter' ? (
          <MacFilterView
            state={state}
            onUpdateMacFilter={handleUpdateMacFilter}
            onRefresh={handleRefresh}
            refreshing={refreshing}
            onNavigate={handleNavigate}
          />
        ) : null}

        {route === 'monitoring' ? (
          <MonitoringView
            state={state}
            onSelectDevice={(d) => setSelectedMac(d.mac)}
            onDismissHotspot={handleDismissHotspot}
            onRemove={handleRemove}
            onOpenDiagnostic={handleOpenDiagnostic}
          />
        ) : null}

        {route === 'history' ? <HistoryView state={state} onClearHistory={handleClearHistory} /> : null}

        {route === 'settings' ? (
          <SettingsView
            key={settingsSection ?? 'menu'}
            state={state}
            initialSection={settingsSection}
            onUpdateSettings={handleUpdateSettings}
            onUpdateWifiPassword={handleUpdateWifiPassword}
            onUpdateTethering={handleUpdateTethering}
            onRunDiagnostics={handleRunDiagnostics}
            runningDiag={runningDiag}
            onNotify={notify}
          />
        ) : null}
      </AppShell>

      <DeviceDetailModal
        device={selectedDevice}
        ssids={state.ssids}
        onClose={() => setSelectedMac(null)}
        onUpdate={handleUpdateDevice}
        onAuthorize={handleAuthorize}
        onRemove={handleRemove}
        onBlock={handleBlock}
        onDelete={handleDelete}
        onDismissHotspot={handleDismissHotspot}
      />

      <Modal
        open={quitModalOpen}
        onClose={() => setQuitModalOpen(false)}
        title="Quitter MacGuard"
        subtitle="Vos réglages locaux restent conservés sur cet appareil."
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setQuitModalOpen(false)}>
              Rester
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleLogout()}>
              Libérer la session
            </Button>
          </>
        }
      >
        <p className="text-[14px] text-[var(--mg-ink-secondary)] leading-relaxed">
          Sur Android (Capacitor), cette action ferme la session d’administration active sur la box {state.router.provider} avant de quitter afin d’éviter tout verrouillage de session unique.
        </p>
      </Modal>

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </>
  );
}
