import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  EventAction,
  MacGuardState,
  PromptOptions,
  ThemeMode,
  ToastMessage,
  ViewId,
} from './types';
import { createInitialState } from './data/initialState';
import { ago, deviceKey } from './utils/format';
import { Button, InlineAlert, ToastRegion } from './components/ui';
import { AddDeviceModal, ConfirmModal, ExpirationModal, PromptModal } from './components/Modals';
import { LoginScreen } from './components/LoginScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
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

const STORAGE_KEY = 'macguard-state-v1';
const THEME_KEY = 'macguard-theme-v1';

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

function loadInitialState(): MacGuardState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MacGuardState;
      if (parsed && Array.isArray(parsed.devices) && parsed.router) {
        return parsed;
      }
    }
  } catch {
    // Fallback to initial state
  }
  return createInitialState();
}

function loadInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

const VALID_VIEWS = new Set<ViewId>(Object.keys(VIEW_META) as ViewId[]);

function getInitialView(): ViewId {
  try {
    const param = new URLSearchParams(window.location.search).get('view') as ViewId | null;
    if (param && VALID_VIEWS.has(param)) return param;
  } catch {
    // ignore
  }
  return 'tableau-de-bord';
}

export default function App() {
  const [data, setData] = useState<MacGuardState>(() => loadInitialState());
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [view, setView] = useState<ViewId>(() => getInitialView());
  const [authenticated, setAuthenticated] = useState(true);
  const [navOpen, setNavOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [expirationTarget, setExpirationTarget] = useState<DeviceItem | null>(null);
  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(null);
  const [promptOptions, setPromptOptions] = useState<PromptOptions | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  // Persist state locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, [data]);

  // Discovery countdown timer
  useEffect(() => {
    if (!data.discovery.active || !data.discovery.endsAt) return;
    const id = window.setInterval(() => {
      setData((prev) => {
        if (!prev.discovery.active || !prev.discovery.endsAt) return prev;
        const left = Math.max(0, Math.ceil((prev.discovery.endsAt - Date.now()) / 1000));
        if (left === 0) {
          return {
            ...prev,
            discovery: { active: false, duration: prev.discovery.duration, remaining: 0, endsAt: null },
            events: [
              {
                id: `ev-${Date.now()}`,
                ts: new Date().toISOString(),
                action: 'info',
                detail: 'Fenêtre de connexion refermée automatiquement : filtrage MAC rétabli.',
              },
              ...prev.events,
            ],
          };
        }
        return {
          ...prev,
          discovery: { ...prev.discovery, remaining: left },
        };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [data.discovery.active, data.discovery.endsAt]);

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

  const addEvent = useCallback(
    (prev: MacGuardState, action: EventAction, detail: string, extra?: { name?: string; mac?: string; ssid?: string }) => ({
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      ts: new Date().toISOString(),
      action,
      detail,
      ...extra,
    }),
    [],
  );

  const navigate = useCallback((next: ViewId) => {
    setView(next);
    setNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    window.setTimeout(() => {
      setData((prev) => ({
        ...prev,
        server_time: new Date().toISOString(),
        monitor: { ...prev.monitor, last_run: new Date().toISOString() },
      }));
      setRefreshing(false);
      notify('Données actualisées.', 'success');
    }, 350);
  }, [notify]);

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
      setData((prev) => {
        const exists = prev.devices.find((d) => deviceKey(d.mac, d.ssid) === deviceKey(mac, ssid));
        if (exists && exists.status === 'allowed') {
          notify('Cet appareil était déjà autorisé.', 'info');
          return prev;
        }
        const nowIso = new Date().toISOString();
        const nextDevices = exists
          ? prev.devices.map((d) =>
              deviceKey(d.mac, d.ssid) === deviceKey(mac, ssid)
                ? { ...d, name: name || d.name, status: 'allowed' as const, last_seen: nowIso }
                : d,
            )
          : [
              {
                mac,
                ssid,
                name: name || 'Nouvel appareil',
                vendor: 'Réseau local',
                ip_address: `192.168.1.${Math.floor(70 + Math.random() * 110)}`,
                status: 'allowed' as const,
                connected: true,
                first_seen: nowIso,
                last_seen: nowIso,
              },
              ...prev.devices,
            ];
        return {
          ...prev,
          devices: nextDevices,
          events: [
            addEvent(prev, 'allowed', 'Appareil ajouté manuellement à la liste blanche.', {
              name: name || mac,
              mac,
              ssid,
            }),
            ...prev.events,
          ],
        };
      });
      notify('Appareil autorisé.', 'success');
    },
    [addEvent, notify],
  );

  const updateDeviceStatus = useCallback(
    (
      item: DeviceItem,
      nextStatus: 'allowed' | 'denied' | 'blocked' | 'removed',
      action: EventAction,
      detail: string,
      toastMsg: string,
      toastTone: ToastMessage['variant'] = 'success',
    ) => {
      setData((prev) => ({
        ...prev,
        devices: prev.devices.map((d) =>
          deviceKey(d.mac, d.ssid) === item.key
            ? {
                ...d,
                status: nextStatus,
                connected: nextStatus === 'allowed' ? d.connected : false,
                last_seen: new Date().toISOString(),
              }
            : d,
        ),
        expirations:
          nextStatus === 'allowed'
            ? prev.expirations.filter((e) => !(deviceKey(e.mac, e.ssid) === item.key && e.expired))
            : prev.expirations.filter((e) => deviceKey(e.mac, e.ssid) !== item.key),
        events: [
          addEvent(prev, action, detail, { name: item.name, mac: item.mac, ssid: item.ssid }),
          ...prev.events,
        ],
      }));
      notify(toastMsg, toastTone);
    },
    [addEvent, notify],
  );

  const deviceHandlers = useMemo(
    () => ({
      onAllow: (item: DeviceItem) =>
        updateDeviceStatus(item, 'allowed', 'allowed', 'Appareil autorisé à se connecter.', 'Appareil autorisé.'),
      onRestore: (item: DeviceItem) =>
        updateDeviceStatus(item, 'allowed', 'allowed', 'Appareil réautorisé sur le réseau.', 'Appareil réautorisé.'),
      onDeny: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Refuser cet appareil ?',
          message: `${item.name || item.mac} ne pourra pas se connecter au Wi-Fi tant que vous ne l'autorisez pas.`,
          confirmText: 'Refuser',
          tone: 'danger',
          onConfirm: () =>
            updateDeviceStatus(item, 'denied', 'denied', 'Demande de connexion refusée.', 'Appareil refusé.'),
        }),
      onBlock: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Bloquer cet appareil ?',
          message: `${item.name || item.mac} sera retiré des appareils autorisés et ne pourra plus accéder au Wi-Fi.`,
          confirmText: 'Bloquer',
          tone: 'danger',
          onConfirm: () =>
            updateDeviceStatus(item, 'blocked', 'blocked', 'Appareil bloqué et retiré de la liste blanche.', 'Appareil bloqué.'),
        }),
      onRemove: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Retirer cet appareil ?',
          message: `${item.name || item.mac} ne sera plus autorisé à se connecter. Vous pourrez le réautoriser plus tard.`,
          confirmText: 'Retirer',
          tone: 'danger',
          onConfirm: () =>
            updateDeviceStatus(item, 'removed', 'removed', 'Appareil retiré de la liste blanche.', 'Appareil retiré.'),
        }),
      onRename: (item: DeviceItem) =>
        setPromptOptions({
          title: "Renommer l'appareil",
          message: 'Choisissez un nom simple pour identifier cet appareil.',
          label: "Nom de l'appareil",
          value: item.name,
          placeholder: 'Ex. Téléphone de Kofi',
          onConfirm: (newName) => {
            if (!newName) return;
            setData((prev) => ({
              ...prev,
              devices: prev.devices.map((d) =>
                deviceKey(d.mac, d.ssid) === item.key ? { ...d, name: newName } : d,
              ),
              expirations: prev.expirations.map((e) =>
                deviceKey(e.mac, e.ssid) === item.key ? { ...e, name: newName } : e,
              ),
            }));
            notify('Nom mis à jour.', 'success');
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
            const expiresAt = new Date(Date.now() + 172_800_000).toISOString();
            setData((prev) => ({
              ...prev,
              devices: prev.devices.map((d) =>
                deviceKey(d.mac, d.ssid) === item.key ? { ...d, status: 'allowed' } : d,
              ),
              expirations: [
                ...prev.expirations.filter((e) => deviceKey(e.mac, e.ssid) !== item.key),
                {
                  mac: item.mac,
                  ssid: item.ssid,
                  name: item.name,
                  vendor: item.vendor,
                  expires_at: expiresAt,
                  remaining_seconds: 86400,
                  expired: false,
                  forfait: true,
                  budget_seconds: 86400,
                  valid_seconds: 172800,
                },
              ],
              events: [
                addEvent(prev, 'allowed', 'Forfait 24 h de connexion valable 48 h activé.', {
                  name: item.name,
                  mac: item.mac,
                  ssid: item.ssid,
                }),
                ...prev.events,
              ],
            }));
            notify('Forfait 24 h / 48 h activé.', 'success');
          },
        }),
    }),
    [addEvent, notify, updateDeviceStatus],
  );

  const handleSaveExpiration = useCallback(
    (mac: string, ssid: string, isoDate: string) => {
      const rem = Math.max(0, Math.round((new Date(isoDate).getTime() - Date.now()) / 1000));
      setData((prev) => {
        const dev = prev.devices.find((d) => deviceKey(d.mac, d.ssid) === deviceKey(mac, ssid));
        return {
          ...prev,
          devices: prev.devices.map((d) =>
            deviceKey(d.mac, d.ssid) === deviceKey(mac, ssid) ? { ...d, status: 'allowed' } : d,
          ),
          expirations: [
            ...prev.expirations.filter((e) => deviceKey(e.mac, e.ssid) !== deviceKey(mac, ssid)),
            {
              mac,
              ssid,
              name: dev?.name || mac,
              vendor: dev?.vendor,
              expires_at: isoDate,
              remaining_seconds: rem,
              expired: false,
              forfait: false,
            },
          ],
          events: [
            addEvent(prev, 'info', "Date de fin d'accès programmée.", {
              name: dev?.name || mac,
              mac,
              ssid,
            }),
            ...prev.events,
          ],
        };
      });
      notify("Fin d'accès programmée.", 'success');
    },
    [addEvent, notify],
  );

  const handleDeleteExpiration = useCallback(
    (mac: string, ssid: string, name: string) => {
      setConfirmOptions({
        title: "Supprimer cette fin d'accès ?",
        message: `${name || mac} restera autorisé en permanence tant que vous ne le bloquez pas.`,
        confirmText: 'Supprimer',
        tone: 'danger',
        onConfirm: () => {
          setData((prev) => ({
            ...prev,
            expirations: prev.expirations.filter(
              (e) => deviceKey(e.mac, e.ssid) !== deviceKey(mac, ssid),
            ),
          }));
          notify("Fin d'accès supprimée.", 'success');
        },
      });
    },
    [notify],
  );

  const handleToggleFilter = useCallback(() => {
    const currentlyEnabled = data.router.filter.enabled;
    const execute = () => {
      setData((prev) => ({
        ...prev,
        router: {
          ...prev.router,
          filter: { ...prev.router.filter, enabled: !currentlyEnabled },
        },
        events: [
          addEvent(
            prev,
            'info',
            currentlyEnabled ? 'Filtrage MAC désactivé.' : 'Filtrage MAC réactivé.',
          ),
          ...prev.events,
        ],
      }));
      notify(
        currentlyEnabled ? 'Filtrage désactivé.' : 'Filtrage activé.',
        currentlyEnabled ? 'warning' : 'success',
      );
    };

    if (currentlyEnabled) {
      setConfirmOptions({
        title: 'Désactiver le filtrage ?',
        message: "Tous les appareils connaissant la clé Wi-Fi pourront se connecter, même s'ils ne sont pas autorisés.",
        confirmText: 'Désactiver',
        tone: 'danger',
        onConfirm: execute,
      });
    } else {
      execute();
    }
  }, [addEvent, data.router.filter.enabled, notify]);

  const handleTogglePolicy = useCallback(() => {
    const toBlacklist = data.router.filter.policy === 'whitelist';
    setConfirmOptions({
      title: toBlacklist ? 'Passer en liste noire ?' : 'Passer en liste blanche ?',
      message: toBlacklist
        ? 'La box bloquera uniquement les appareils de la liste noire. La liste blanche reste le mode recommandé.'
        : "La box n'autorisera que les appareils présents dans la liste blanche.",
      confirmText: 'Changer',
      tone: toBlacklist ? 'danger' : 'primary',
      onConfirm: () => {
        setData((prev) => ({
          ...prev,
          router: {
            ...prev.router,
            filter: { ...prev.router.filter, policy: toBlacklist ? 'blacklist' : 'whitelist' },
          },
        }));
        notify(
          toBlacklist ? 'Mode liste noire activé.' : 'Mode liste blanche activé.',
          toBlacklist ? 'warning' : 'success',
        );
      },
    });
  }, [data.router.filter.policy, notify]);

  const handleStartDiscovery = useCallback(
    (duration: number) => {
      setConfirmOptions({
        title: 'Ouvrir temporairement le Wi-Fi ?',
        message: `Pendant ${duration} secondes, tout nouvel appareil pourra se présenter. Le filtrage sera rétabli automatiquement à la fin.`,
        confirmText: 'Ouvrir le Wi-Fi',
        tone: 'danger',
        onConfirm: () => {
          setData((prev) => ({
            ...prev,
            discovery: {
              active: true,
              duration,
              remaining: duration,
              endsAt: Date.now() + duration * 1000,
            },
            events: [
              addEvent(prev, 'info', `Mode découverte ouvert pour ${duration} secondes.`),
              ...prev.events,
            ],
          }));
          notify(`Wi-Fi ouvert pendant ${duration} secondes.`, 'warning');
        },
      });
    },
    [addEvent, notify],
  );

  const handleStopDiscovery = useCallback(() => {
    setData((prev) => ({
      ...prev,
      discovery: { active: false, duration: prev.discovery.duration, remaining: 0, endsAt: null },
      events: [addEvent(prev, 'info', 'Mode découverte fermé manuellement.'), ...prev.events],
    }));
    notify('Wi-Fi refermé, filtrage actif.', 'success');
  }, [addEvent, notify]);

  const handleSaveLimit = useCallback(
    (limit: number) => {
      if (!Number.isFinite(limit) || limit < 1 || limit > 64) {
        notify('Choisissez une limite comprise entre 1 et 64.', 'error');
        return;
      }
      setData((prev) => ({ ...prev, limit: { ...prev.limit, value: limit } }));
      notify(`Limite fixée à ${limit} appareil${limit > 1 ? 's' : ''}.`, 'success');
    },
    [notify],
  );

  const handleSaveThreshold = useCallback(
    (thresholdMb: number) => {
      if (!Number.isFinite(thresholdMb) || thresholdMb < 1 || thresholdMb > 10000) {
        notify('Choisissez un seuil compris entre 1 et 10 000 Mo.', 'error');
        return;
      }
      setData((prev) => ({ ...prev, heavy_usage_threshold_mb: thresholdMb }));
      notify(`Seuil d'alerte fixé à ${thresholdMb} Mo.`, 'success');
    },
    [notify],
  );

  const handleRouterLogin = useCallback(() => {
    setData((prev) => ({
      ...prev,
      router: { ...prev.router, connected: true, session: 'ouverte', error: null },
      monitor: { ...prev.monitor, enabled: true, last_error: null, last_run: new Date().toISOString() },
    }));
    notify('Connexion à la box rétablie.', 'success');
  }, [notify]);

  const handleRouterLogout = useCallback(() => {
    setConfirmOptions({
      title: 'Déconnecter la box ?',
      message: 'La surveillance sera suspendue jusqu’à votre prochaine reconnexion.',
      confirmText: 'Déconnecter',
      tone: 'danger',
      onConfirm: () => {
        setData((prev) => ({
          ...prev,
          router: {
            ...prev.router,
            connected: false,
            session: 'fermée',
            error: 'Surveillance suspendue : session routeur fermée.',
          },
          monitor: { ...prev.monitor, enabled: false },
        }));
        notify('Box déconnectée. Surveillance en pause.', 'warning');
      },
    });
  }, [notify]);

  if (!authenticated) {
    return (
      <>
        <LoginScreen
          onLogin={async (_password: string) => {
            setAuthenticated(true);
            notify('Bienvenue sur MacGuard.', 'success');
          }}
        />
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
                onClick={() => setAuthenticated(false)}
                title="Verrouiller / écran de connexion"
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[var(--radius-sm)] text-[12.5px] font-semibold text-[var(--mg-ink-secondary)] bg-[var(--mg-surface)] border border-[var(--mg-border)] hover:text-[var(--mg-ink)] cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Quitter</span>
              </button>
            </div>

            <div className="pt-1">
              <PWAInstallButton compact block alwaysShowGuideFallback />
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
              onLogout={() => setAuthenticated(false)}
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

      {/* Indicateur hors ligne PWA */}
      <OfflineIndicator />

      {/* Notifications */}
      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
