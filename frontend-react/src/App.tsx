import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Router,
  Search,
  Settings,
  Shield,
  Stethoscope,
  Sun,
  Wifi,
  X,
} from 'lucide-react';
import type {
  ConfirmOptions,
  DeviceItem,
  MacGuardState,
  PromptOptions,
  ThemeMode,
  ToastMessage,
  ViewId,
} from './types';
import { ApiError, adaptState, api, type RawState } from './api/macguard';
import { ago } from './utils/format';
import { Button, InlineAlert, ToastRegion } from './components/ui';
import { AddDeviceModal, ConfirmModal, ExpirationModal, PromptModal } from './components/Modals';
import { LoginScreen } from './components/LoginScreen';
import {
  AuthorizedView,
  ConnectedView,
  DashboardView,
  FilteringView,
} from './views/OverviewViews';
import {
  DiscoveryView,
  HistoryView,
  MonitoringView,
  SchedulesView,
} from './views/ControlViews';
import {
  DiagnosticsView,
  RouterInfoView,
  SecurityView,
  SettingsView,
} from './views/SystemViews';
import { GuideView } from './views/GuideView';

const THEME_KEY = 'macguard-theme-v1';
const POLL_INTERVAL_MS = 5000;

type AuthState = 'checking' | 'in' | 'out';

interface NavGroup {
  label: string;
  items: Array<{ id: ViewId; label: string; Icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Aperçu',
    items: [{ id: 'tableau-de-bord', label: 'Tableau de bord', Icon: LayoutDashboard }],
  },
  {
    label: 'Appareils Wi-Fi',
    items: [
      { id: 'connectes', label: 'Appareils connectés', Icon: Wifi },
      { id: 'autorises', label: 'Appareils autorisés', Icon: CheckCircle2 },
      { id: 'decouverte', label: 'Connecter un appareil', Icon: Search },
      { id: 'programmations', label: 'Programmations', Icon: Calendar },
    ],
  },
  {
    label: 'Sécurité & réseau',
    items: [
      { id: 'filtrage', label: 'Filtrage MAC', Icon: Shield },
      { id: 'surveillance', label: 'Surveillance', Icon: Activity },
      { id: 'historique', label: 'Historique', Icon: Clock },
      { id: 'routeur', label: 'Infos routeur', Icon: Router },
    ],
  },
  {
    label: 'Système',
    items: [
      { id: 'parametres', label: 'Paramètres', Icon: Settings },
      { id: 'securite', label: 'Utilisateurs & sécurité', Icon: Lock },
      { id: 'diagnostic', label: 'Diagnostic', Icon: Stethoscope },
      { id: 'guide', label: 'Guide d’utilisation', Icon: BookOpen },
    ],
  },
];

const VIEW_META: Record<ViewId, { title: string; group: string }> = {
  'tableau-de-bord': { title: 'Tableau de bord', group: 'Aperçu' },
  connectes: { title: 'Appareils connectés', group: 'Appareils Wi-Fi' },
  autorises: { title: 'Appareils autorisés', group: 'Appareils Wi-Fi' },
  decouverte: { title: 'Connecter un appareil', group: 'Appareils Wi-Fi' },
  programmations: { title: 'Programmations', group: 'Appareils Wi-Fi' },
  filtrage: { title: 'Filtrage MAC', group: 'Sécurité & réseau' },
  surveillance: { title: 'Surveillance', group: 'Sécurité & réseau' },
  historique: { title: 'Historique', group: 'Sécurité & réseau' },
  routeur: { title: 'Infos routeur', group: 'Sécurité & réseau' },
  parametres: { title: 'Paramètres', group: 'Système' },
  securite: { title: 'Utilisateurs & sécurité', group: 'Système' },
  diagnostic: { title: 'Diagnostic', group: 'Système' },
  guide: { title: 'Guide d’utilisation', group: 'Système' },
};

function loadInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export default function App() {
  const [data, setData] = useState<MacGuardState | null>(null);
  const [auth, setAuth] = useState<AuthState>('checking');
  const [bootError, setBootError] = useState('');
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [view, setView] = useState<ViewId>('tableau-de-bord');
  const [navOpen, setNavOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [expirationTarget, setExpirationTarget] = useState<DeviceItem | null>(null);
  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(null);
  const [promptOptions, setPromptOptions] = useState<PromptOptions | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const refreshRef = useRef<() => void>(() => {});

  // Apply light/dark theme to <html>
  useEffect(() => {
    const apply = () => {
      const isDark =
        theme === 'dark' ||
        (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', isDark);
    };
    apply();
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
    if (theme !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const notify = useCallback(
    (message: string, variant: ToastMessage['variant'] = 'info') => {
      const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  /** Lit l'état réel du serveur MacGuard et l'adapte pour les vues. */
  const loadState = useCallback(async (): Promise<MacGuardState> => {
    const raw = await api<RawState>('/api/state');
    const adapted = adaptState(raw);
    setData(adapted);
    return adapted;
  }, []);

  const handleAuthLost = useCallback(() => {
    setData(null);
    setAuth('out');
    setView('tableau-de-bord');
    setBootError('Session expirée. Reconnectez-vous.');
  }, []);

  const handleError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.auth) {
        handleAuthLost();
        return;
      }
      notify(
        error instanceof Error && error.message ? error.message : 'Une erreur est survenue.',
        'error',
      );
    },
    [handleAuthLost, notify],
  );

  // Vérification de session au démarrage : /api/state répond 401 tant que
  // l'utilisateur n'est pas connecté (même mécanisme que l'interface vanilla).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await api<RawState>('/api/state', undefined, { authRedirect: false });
        if (cancelled) return;
        setData(adaptState(raw));
        setAuth('in');
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          setBootError('');
        } else {
          setBootError(error instanceof Error ? error.message : 'Serveur MacGuard injoignable.');
        }
        setAuth('out');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSilent = useCallback(async () => {
    try {
      await loadState();
    } catch (error) {
      if (error instanceof ApiError && error.auth) handleAuthLost();
    }
  }, [handleAuthLost, loadState]);

  useEffect(() => {
    refreshRef.current = () => {
      void refreshSilent();
    };
  }, [refreshSilent]);

  // Rafraîchissement automatique tant que la session est ouverte.
  useEffect(() => {
    if (auth !== 'in') return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void refreshSilent();
    }, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (!document.hidden) void refreshSilent();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [auth, refreshSilent]);

  // Compte à rebours local de la fenêtre de découverte ; l'état serveur reste
  // la référence (rafraîchi toutes les 5 s et à l'expiration).
  useEffect(() => {
    if (!data?.discovery.active || !data.discovery.endsAt) return;
    const id = window.setInterval(() => {
      setData((prev) => {
        if (!prev || !prev.discovery.active) return prev;
        const left = Math.max(
          0,
          Math.ceil(((prev.discovery.endsAt ?? Date.now()) - Date.now()) / 1000),
        );
        if (left <= 0) {
          window.setTimeout(() => refreshRef.current(), 0);
          return { ...prev, discovery: { ...prev.discovery, remaining: 0 } };
        }
        return { ...prev, discovery: { ...prev.discovery, remaining: left } };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [data?.discovery.active, data?.discovery.endsAt]);

  /** Envoie une action au serveur, recharge l'état puis affiche le retour. */
  const perform = useCallback(
    async (
      path: string,
      body: unknown,
      successMessage: string,
      variant: ToastMessage['variant'] = 'success',
      messages?: (result: Record<string, unknown>) => { message: string; variant: ToastMessage['variant'] },
    ) => {
      try {
        const result = await api<Record<string, unknown>>(path, body);
        await loadState();
        const notice = messages ? messages(result) : { message: successMessage, variant };
        if (notice.message) notify(notice.message, notice.variant);
      } catch (error) {
        handleError(error);
      }
    },
    [handleError, loadState, notify],
  );

  const handleLogin = useCallback(
    async (password: string) => {
      await api('/api/login', { password }, { authRedirect: false });
      setBootError('');
      try {
        await loadState();
      } catch (error) {
        if (error instanceof ApiError && error.auth) {
          throw new Error('Connexion refusée par le serveur. Réessayez.');
        }
        throw error;
      }
      setAuth('in');
      notify('Bienvenue sur MacGuard.', 'success');
    },
    [loadState, notify],
  );

  const handleLogout = useCallback(async () => {
    try {
      await api('/api/logout', {}, { authRedirect: false });
    } catch {
      /* On ferme la session locale même si le serveur ne répond pas. */
    }
    setData(null);
    setAuth('out');
    setView('tableau-de-bord');
    setBootError('');
  }, []);

  const navigate = useCallback((next: ViewId) => {
    setView(next);
    setNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadState();
      notify('Données actualisées.', 'success');
    } catch (error) {
      handleError(error);
    } finally {
      setRefreshing(false);
    }
  }, [handleError, loadState, notify]);

  const handleCopyMac = useCallback(
    (mac: string) => {
      notify(`Adresse MAC copiée : ${mac}`, 'success');
    },
    [notify],
  );

  const cycleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : prev === 'dark' ? 'auto' : 'light'));
  }, []);

  const handleAddDevice = useCallback(
    ({ name, mac, ssid }: { name: string; mac: string; ssid: string }) => {
      void perform(
        '/api/authorize',
        { mac, ssid, name },
        '',
        'success',
        (result) =>
          result.status === 'already_allowed'
            ? { message: 'Cet appareil était déjà autorisé.', variant: 'info' as const }
            : { message: 'Appareil autorisé.', variant: 'success' as const },
      );
    },
    [perform],
  );

  const deviceHandlers = useMemo(
    () => ({
      onAllow: (item: DeviceItem) => {
        void perform(
          '/api/authorize',
          { mac: item.mac, ssid: item.ssid, name: item.name },
          '',
          'success',
          (result) =>
            result.status === 'already_allowed'
              ? { message: 'Cet appareil était déjà autorisé.', variant: 'info' as const }
              : { message: 'Appareil autorisé.', variant: 'success' as const },
        );
      },
      onRestore: (item: DeviceItem) => {
        void perform(
          '/api/authorize',
          { mac: item.mac, ssid: item.ssid, name: item.name },
          'Appareil réautorisé.',
        );
      },
      onDeny: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Refuser cet appareil ?',
          message: `${item.name || item.mac} ne pourra pas se connecter au Wi-Fi tant que vous ne l'autoriserez pas.`,
          confirmText: 'Refuser',
          tone: 'danger',
          onConfirm: () => {
            void perform('/api/deny', { mac: item.mac, ssid: item.ssid }, 'Appareil refusé.');
          },
        }),
      onBlock: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Bloquer cet appareil ?',
          message: `${item.name || item.mac} sera retiré des appareils autorisés et ne pourra plus accéder au Wi-Fi.`,
          confirmText: 'Bloquer',
          tone: 'danger',
          onConfirm: () => {
            void perform('/api/block', { mac: item.mac, ssid: item.ssid }, 'Appareil bloqué.');
          },
        }),
      onRemove: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Retirer cet appareil ?',
          message: `${item.name || item.mac} ne sera plus autorisé à se connecter. Vous pourrez le réautoriser plus tard.`,
          confirmText: 'Retirer',
          tone: 'danger',
          onConfirm: () => {
            void perform('/api/remove', { mac: item.mac, ssid: item.ssid }, 'Appareil retiré.');
          },
        }),
      onRename: (item: DeviceItem) =>
        setPromptOptions({
          title: "Renommer l'appareil",
          message: 'Choisissez un nom simple pour identifier cet appareil.',
          label: "Nom de l'appareil",
          value: item.name,
          placeholder: 'Ex. Téléphone de Kofi',
          onConfirm: (newName: string) => {
            const name = newName.trim().slice(0, 32);
            if (!name || name === item.name) return;
            void perform('/api/rename', { mac: item.mac, ssid: item.ssid, name }, 'Nom mis à jour.');
          },
        }),
      onExpiration: (item: DeviceItem) => setExpirationTarget(item),
      onForfait: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Activer un forfait 24 h / 48 h ?',
          message: `Le forfait « 24 h de connexion valable 48 h » sera appliqué à ${item.name || item.mac}. Seul le temps connecté est décompté.`,
          confirmText: 'Activer le forfait',
          tone: 'success',
          onConfirm: () => {
            void perform(
              '/api/forfait',
              { mac: item.mac, ssid: item.ssid, budget_seconds: 86400, valid_seconds: 172800 },
              'Forfait 24 h / 48 h activé.',
            );
          },
        }),
    }),
    [perform],
  );

  const handleSaveExpiration = useCallback(
    (mac: string, ssid: string, isoDate: string) => {
      void perform('/api/expiration', { mac, ssid, expires_at: isoDate }, "Fin d'accès programmée.");
    },
    [perform],
  );

  const handleDeleteExpiration = useCallback(
    (mac: string, ssid: string, name: string) => {
      setConfirmOptions({
        title: "Supprimer cette fin d'accès ?",
        message: `${name || mac} restera autorisé en permanence tant que vous ne le bloquez pas.`,
        confirmText: 'Supprimer',
        tone: 'danger',
        onConfirm: () => {
          void perform('/api/expiration/delete', { mac, ssid }, "Fin d'accès supprimée.");
        },
      });
    },
    [perform],
  );

  const routerFilter = data?.router.filter;

  const handleToggleFilter = useCallback(() => {
    if (!routerFilter) return;
    const currentlyEnabled = routerFilter.enabled;
    const execute = () => {
      void perform(
        '/api/filter',
        { action: currentlyEnabled ? 'disable' : 'enable' },
        currentlyEnabled ? 'Filtrage désactivé.' : 'Filtrage activé.',
        currentlyEnabled ? 'warning' : 'success',
      );
    };
    if (currentlyEnabled) {
      setConfirmOptions({
        title: 'Désactiver le filtrage ?',
        message:
          "Tous les appareils connaissant la clé Wi-Fi pourront se connecter, même s'ils ne sont pas autorisés.",
        confirmText: 'Désactiver',
        tone: 'danger',
        onConfirm: execute,
      });
    } else {
      execute();
    }
  }, [perform, routerFilter]);

  const handleTogglePolicy = useCallback(() => {
    if (!routerFilter) return;
    const toBlacklist = routerFilter.policy === 'whitelist';
    setConfirmOptions({
      title: toBlacklist ? 'Passer en liste noire ?' : 'Passer en liste blanche ?',
      message: toBlacklist
        ? 'La box bloquera uniquement les appareils de la liste noire. La liste blanche reste le mode recommandé.'
        : "La box n'autorisera que les appareils présents dans la liste blanche.",
      confirmText: 'Changer',
      tone: toBlacklist ? 'danger' : 'primary',
      onConfirm: () => {
        void perform(
          '/api/filter',
          { action: toBlacklist ? 'blacklist' : 'whitelist' },
          toBlacklist ? 'Mode liste noire activé.' : 'Mode liste blanche activé.',
          toBlacklist ? 'warning' : 'success',
        );
      },
    });
  }, [perform, routerFilter]);

  const handleStartDiscovery = useCallback(
    (duration: number) => {
      setConfirmOptions({
        title: 'Ouvrir temporairement le Wi-Fi ?',
        message: `Pendant ${duration} secondes, tout nouvel appareil pourra se présenter. Le filtrage sera rétabli automatiquement à la fin.`,
        confirmText: 'Ouvrir le Wi-Fi',
        tone: 'danger',
        onConfirm: () => {
          void perform(
            '/api/discovery',
            { action: 'start', duration },
            `Wi-Fi ouvert pendant ${duration} secondes.`,
            'warning',
          );
        },
      });
    },
    [perform],
  );

  const handleStopDiscovery = useCallback(() => {
    void perform('/api/discovery', { action: 'stop' }, 'Wi-Fi refermé, filtrage actif.');
  }, [perform]);

  const handleSaveLimit = useCallback(
    (limit: number) => {
      if (!Number.isFinite(limit) || limit < 1 || limit > 64) {
        notify('Choisissez une limite comprise entre 1 et 64.', 'error');
        return;
      }
      void perform('/api/limit', { limit }, `Limite fixée à ${limit} appareil${limit > 1 ? 's' : ''}.`);
    },
    [notify, perform],
  );

  const handleSaveThreshold = useCallback(
    (thresholdMb: number) => {
      if (!Number.isFinite(thresholdMb) || thresholdMb < 1 || thresholdMb > 10000) {
        notify('Choisissez un seuil compris entre 1 et 10 000 Mo.', 'error');
        return;
      }
      void perform(
        '/api/heavy-usage-threshold',
        { threshold_mb: thresholdMb },
        `Seuil d'alerte fixé à ${thresholdMb} Mo.`,
      );
    },
    [notify, perform],
  );

  const handleRouterLogin = useCallback(() => {
    void perform('/api/router/login', {}, 'Connexion à la box rétablie.');
  }, [perform]);

  const handleRouterLogout = useCallback(() => {
    setConfirmOptions({
      title: 'Déconnecter la box ?',
      message: 'La surveillance sera suspendue jusqu’à votre prochaine reconnexion.',
      confirmText: 'Déconnecter',
      tone: 'danger',
      onConfirm: () => {
        void perform('/api/router/logout', {}, 'Box déconnectée. Surveillance en pause.', 'warning');
      },
    });
  }, [perform]);

  if (auth === 'checking') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--mg-canvas)] text-[var(--mg-ink)]">
        <span className="inline-flex items-center justify-center w-11 h-11 rounded-[var(--radius-control)] mg-logo-3d">
          <Shield className="w-5 h-5" />
        </span>
        <p className="text-[14px] font-semibold">Chargement de MacGuard…</p>
      </div>
    );
  }

  if (auth !== 'in' || !data) {
    return (
      <>
        <LoginScreen onLogin={handleLogin} notice={bootError} />
        <ToastRegion toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const meta = VIEW_META[view];
  const pendingCount = data.devices.filter((d) => d.status === 'pending').length;

  const sharedViewProps = {
    data,
    navigate,
    openAdd: () => setAddOpen(true),
    onCopyMac: handleCopyMac,
    deviceHandlers,
  };

  return (
    <div className="min-h-screen flex bg-[var(--mg-canvas)] text-[var(--mg-ink)]">
      {/* Backdrop mobile */}
      {navOpen && (
        <div
          onClick={() => setNavOpen(false)}
          className="fixed inset-0 z-40 bg-[#0B1120]/50 lg:hidden"
        />
      )}

      {/* Sidebar lumineuse 3D */}
      <aside
        aria-label="Navigation principale"
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[var(--mg-sidebar-w)] shrink-0 flex flex-col mg-sidebar-shell text-[var(--mg-sidebar-ink)] border-r border-[var(--mg-sidebar-border)] transition-transform duration-200 lg:translate-x-0 ${
          navOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-[var(--mg-topbar-h)] px-5 flex items-center justify-between border-b border-[var(--mg-sidebar-border)]">
          <button
            type="button"
            onClick={() => navigate('tableau-de-bord')}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-control)] mg-logo-3d shrink-0">
              <Shield className="w-[18px] h-[18px]" />
            </span>
            <span className="text-[16px] font-bold tracking-tight text-[var(--mg-ink)] whitespace-nowrap">
              MacGuard
            </span>
          </button>
          <button
            type="button"
            onClick={() => setNavOpen(false)}
            aria-label="Fermer le menu"
            className="lg:hidden w-8 h-8 inline-flex items-center justify-center rounded text-[var(--mg-sidebar-muted)] hover:text-[var(--mg-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto mg-scroll px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <p className="px-3 mb-2 text-[12px] font-bold text-[var(--mg-sidebar-muted)] tracking-[0.01em]">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {group.items.map(({ id, label, Icon }) => {
                  const active = view === id;
                  const showCount = id === 'decouverte' && pendingCount > 0;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigate(id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex items-center justify-between gap-2 w-full px-3 py-2.5 rounded-[var(--radius-control)] text-[14px] leading-none text-left whitespace-nowrap cursor-pointer transition-all duration-150 ${
                        active
                          ? 'bg-[var(--mg-sidebar-surface)] text-[var(--mg-sidebar-ink-active)] font-bold shadow-[0_1px_0_rgba(255,255,255,0.8)_inset,0_2px_6px_-2px_rgba(79,70,229,0.18)] border border-[var(--mg-accent-border)]'
                          : 'text-[var(--mg-sidebar-ink)] font-medium border border-transparent hover:bg-[var(--mg-surface-subtle)] hover:text-[var(--mg-ink)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-[17px] h-[17px] shrink-0 ${
                            active ? 'text-[var(--mg-accent)]' : 'text-[var(--mg-sidebar-muted)]'
                          }`}
                        />
                        <span className="truncate">{label}</span>
                      </span>
                      {showCount && (
                        <span className="text-[12.5px] font-bold mg-tabular text-[var(--mg-warning)]">
                          {pendingCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[var(--mg-sidebar-border)]">
          <div className="rounded-[var(--radius-control)] bg-[var(--mg-surface-subtle)] border border-[var(--mg-border)] p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[var(--mg-ink-secondary)]">Box Celtis</span>
              <span
                className={`font-bold ${
                  data.router.connected ? 'text-[var(--mg-success)]' : 'text-[var(--mg-danger)]'
                }`}
              >
                {data.router.connected ? 'Connectée' : 'Hors ligne'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[var(--mg-border)]">
              <button
                type="button"
                onClick={cycleTheme}
                title={`Thème : ${theme === 'light' ? 'clair' : theme === 'dark' ? 'sombre' : 'automatique'}`}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[var(--radius-sm)] text-[12.5px] font-semibold text-[var(--mg-ink-secondary)] bg-[var(--mg-surface)] border border-[var(--mg-border)] hover:text-[var(--mg-ink)] cursor-pointer transition-colors"
              >
                {theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                <span>{theme === 'light' ? 'Clair' : theme === 'dark' ? 'Sombre' : 'Auto'}</span>
              </button>

              <button
                type="button"
                onClick={() => { void handleLogout(); }}
                title="Verrouiller / écran de connexion"
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[var(--radius-sm)] text-[12.5px] font-semibold text-[var(--mg-ink-secondary)] bg-[var(--mg-surface)] border border-[var(--mg-border)] hover:text-[var(--mg-ink)] cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Quitter</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Espace de travail principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar en verre dépoli */}
        <header className="sticky top-0 z-30 h-[var(--mg-topbar-h)] px-5 lg:px-8 flex items-center justify-between gap-6 bg-[var(--mg-surface)]/80 backdrop-blur-md border-b border-[var(--mg-border)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setNavOpen(true)}
              aria-label="Ouvrir le menu"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-control)] text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-subtle)] cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0 text-[14px]">
              <span className="hidden sm:inline font-medium text-[var(--mg-ink-muted)] whitespace-nowrap">
                {meta.group}
              </span>
              <span className="hidden sm:inline text-[var(--mg-ink-muted)]" aria-hidden="true">
                /
              </span>
              <h1 className="mg-page-title truncate">{meta.title}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 p-1 rounded-[var(--radius-control)] bg-[var(--mg-surface-subtle)] border border-[var(--mg-border)]">
            <button
              type="button"
              onClick={handleRefresh}
              title="Actualiser les données"
              aria-label="Actualiser les données"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[var(--radius-sm)] text-[13px] font-semibold text-[var(--mg-ink-secondary)] hover:text-[var(--mg-ink)] hover:bg-[var(--mg-surface)] cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Actualiser</span>
            </button>
            <Button variant="primary" size="md" onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline">Ajouter un appareil</span>
            </Button>
          </div>
        </header>

        {/* Bandeaux contextuels */}
        {(!data.router.connected || data.discovery.active) && (
          <div className="px-5 lg:px-8 pt-5 max-w-[1280px] w-full mx-auto space-y-3">
            {!data.router.connected && (
              <InlineAlert
                tone="danger"
                title="Box déconnectée."
                action={
                  <Button variant="secondary" size="sm" onClick={handleRouterLogin}>
                    Reconnecter
                  </Button>
                }
              >
                {data.router.error || 'Vérifiez que la box est allumée et joignable.'}
              </InlineAlert>
            )}
            {data.discovery.active && (
              <InlineAlert
                tone="warning"
                title="Wi-Fi temporairement ouvert."
                action={
                  <Button variant="danger-soft" size="sm" onClick={handleStopDiscovery}>
                    Fermer maintenant
                  </Button>
                }
              >
                Fermeture automatique dans{' '}
                <strong className="font-semibold text-[var(--mg-ink)] mg-tabular">
                  {data.discovery.remaining} seconde{data.discovery.remaining > 1 ? 's' : ''}
                </strong>
                .
              </InlineAlert>
            )}
          </div>
        )}

        {/* Contenu de la vue */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-5 lg:px-8 py-7 pb-24 lg:pb-10">
          {view === 'tableau-de-bord' && <DashboardView {...sharedViewProps} />}
          {view === 'connectes' && <ConnectedView {...sharedViewProps} />}
          {view === 'autorises' && <AuthorizedView {...sharedViewProps} />}
          {view === 'filtrage' && (
            <FilteringView
              {...sharedViewProps}
              onToggleFilter={handleToggleFilter}
              onTogglePolicy={handleTogglePolicy}
            />
          )}
          {view === 'decouverte' && (
            <DiscoveryView
              {...sharedViewProps}
              onStartDiscovery={handleStartDiscovery}
              onStopDiscovery={handleStopDiscovery}
            />
          )}
          {view === 'programmations' && (
            <SchedulesView
              {...sharedViewProps}
              onDeleteExpiration={({ mac, ssid, name }) => handleDeleteExpiration(mac, ssid, name)}
            />
          )}
          {view === 'surveillance' && (
            <MonitoringView
              {...sharedViewProps}
              onRefresh={handleRefresh}
              onRouterLogin={handleRouterLogin}
              onRouterLogout={handleRouterLogout}
            />
          )}
          {view === 'historique' && <HistoryView {...sharedViewProps} onRefresh={handleRefresh} />}
          {view === 'routeur' && <RouterInfoView {...sharedViewProps} onRefresh={handleRefresh} />}
          {view === 'securite' && (
            <SecurityView
              {...sharedViewProps}
              onLogout={() => { void handleLogout(); }}
              notify={notify}
            />
          )}
          {view === 'parametres' && (
            <SettingsView
              {...sharedViewProps}
              theme={theme}
              onThemeChange={setTheme}
              onSaveLimit={handleSaveLimit}
              onSaveThreshold={handleSaveThreshold}
              onRouterLogin={handleRouterLogin}
              onRouterLogout={handleRouterLogout}
            />
          )}
          {view === 'diagnostic' && (
            <DiagnosticsView
              {...sharedViewProps}
              onRefresh={handleRefresh}
              notify={notify}
            />
          )}
          {view === 'guide' && <GuideView {...sharedViewProps} />}
        </main>

        {/* Pied de page sobre */}
        <footer className="hidden lg:flex items-center justify-between gap-4 px-8 py-4 border-t border-[var(--mg-border)] text-[12.5px] font-medium text-[var(--mg-ink-secondary)]">
          <span>MacGuard · Gestion du Wi-Fi de la box Celtis</span>
          <span className="mg-tabular">
            {data.monitor.enabled
              ? `Surveillance active · vérifié ${ago(data.monitor.last_run)}`
              : 'Surveillance suspendue'}
          </span>
        </footer>
      </div>

      {/* Navigation mobile inférieure */}
      <nav
        aria-label="Navigation rapide mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 bg-[var(--mg-surface)]/95 backdrop-blur-sm border-t border-[var(--mg-border)] px-1 py-1.5"
      >
        {(
          [
            ['tableau-de-bord', 'Accueil', LayoutDashboard],
            ['connectes', 'Connectés', Wifi],
            ['autorises', 'Autorisés', CheckCircle2],
            ['decouverte', 'Connecter', Search],
          ] as Array<[ViewId, string, React.ComponentType<{ className?: string }>]>
        ).map(([id, label, Icon]) => {
          const active = view === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => navigate(id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer ${
                active ? 'text-[var(--mg-accent)]' : 'text-[var(--mg-ink-muted)]'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[var(--radius-sm)] text-[11px] font-medium text-[var(--mg-ink-muted)] cursor-pointer"
        >
          <Menu className="w-[18px] h-[18px]" />
          <span>Menu</span>
        </button>
      </nav>

      {/* Modales */}
      <AddDeviceModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        ssids={data.router.ssids}
        onSubmit={handleAddDevice}
      />
      <ExpirationModal
        item={expirationTarget}
        ssids={data.router.ssids}
        onClose={() => setExpirationTarget(null)}
        onSave={handleSaveExpiration}
        onDelete={handleDeleteExpiration}
      />
      <ConfirmModal options={confirmOptions} onClose={() => setConfirmOptions(null)} />
      <PromptModal options={promptOptions} onClose={() => setPromptOptions(null)} />

      {/* Notifications */}
      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
