import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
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
  EventEntry,
  MacGuardState,
  PromptOptions,
  TetheringSettings,
  TetheringSuspicion,
  ThemeMode,
  ToastMessage,
  ViewId,
} from './types';
import {
  api,
  adaptState,
  ApiError,
  setApiBaseUrl,
  setAuthToken,
  type RawCredentials,
  type RawState,
} from './api/macguard';
import { DEFAULT_BOX_URL, standalone } from './standalone';
import { ago, copyToClipboard, deviceKey } from './utils/format';
import {
  DEFAULT_TETHERING_SETTINGS,
  analyzeTethering,
  getActiveSuspicions,
  getSuspicionMap,
  RISK_META,
  resolveTetheringSettings,
} from './utils/tethering';
import { Button, InlineAlert, ToastRegion } from './components/ui';
import { AddDeviceModal, ConfirmModal, ExpirationModal, PromptModal } from './components/Modals';
import { LoginScreen, normalizeServerUrl } from './components/LoginScreen';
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

const THEME_KEY = 'macguard-theme-v1';
const POLL_INTERVAL_MS = 5000;
const IS_NATIVE = Capacitor.isNativePlatform();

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
    ],
  },
];

const VIEW_META: Record<ViewId, { title: string; group: string }> = {
  'tableau-de-bord': { title: 'Tableau de bord', group: 'Aperçu' },
  connectes: { title: 'Connectés', group: 'Appareils Wi-Fi' },
  autorises: { title: 'Autorisés', group: 'Appareils Wi-Fi' },
  decouverte: { title: 'Connecter', group: 'Appareils Wi-Fi' },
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

function loadSavedLogin() {
  if (!IS_NATIVE) {
    return { url: '', username: '', password: '', rememberPassword: false };
  }
  const creds = standalone.getSavedCredentials();
  return {
    url: creds.url || DEFAULT_BOX_URL,
    username: creds.username || '',
    password: creds.rememberPassword ? creds.password || '' : '',
    rememberPassword: creds.rememberPassword === true,
  };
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

function addEvent(
  prev: MacGuardState,
  action: EventAction,
  detail: string,
  extra?: { name?: string; mac?: string; ssid?: string },
): EventEntry {
  return {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: new Date().toISOString(),
    action,
    detail,
    name: extra?.name,
    mac: extra?.mac,
    ssid: extra?.ssid,
  };
}

function hydrateTethering(state: MacGuardState): MacGuardState {
  const settings = resolveTetheringSettings(state.tethering_settings ?? DEFAULT_TETHERING_SETTINGS);
  const suspicions = analyzeTethering({ ...state, tethering_settings: settings }, settings);
  const active = getActiveSuspicions(suspicions).filter(
    (s) => s.level === 'medium' || s.level === 'high',
  );
  const top = active[0];
  return {
    ...state,
    tethering_settings: settings,
    tethering_suspicions: suspicions,
    tethering: top
      ? {
          active: true,
          mac: top.mac,
          name: top.name,
          ip_address: top.ip,
          total_bytes: top.totalBytes,
          detail: `Score ${top.score}/100 (estimation comportementale sans TTL) — ${top.signals.length} signal${top.signals.length > 1 ? 's' : ''} détecté${top.signals.length > 1 ? 's' : ''}.`,
        }
      : { active: false, mac: '', name: '', ip_address: '', total_bytes: 0, detail: '' },
  };
}


export default function App() {
  const [data, setData] = useState<MacGuardState | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => loadInitialTheme());
  const [view, setView] = useState<ViewId>(() => getInitialView());
  const viewRef = useRef<ViewId>(getInitialView());
  const [authenticated, setAuthenticated] = useState(false);
  const savedLogin = loadSavedLogin();
  const [serverUrl, setServerUrl] = useState<string>(() => savedLogin.url);
  const [routerUsername, setRouterUsername] = useState<string>(() => savedLogin.username);
  const [routerPassword, setRouterPassword] = useState<string>(() => savedLogin.password);
  const [rememberPassword, setRememberPassword] = useState<boolean>(() => savedLogin.rememberPassword);
  const [loginNotice, setLoginNotice] = useState<string | undefined>(undefined);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { viewRef.current = view; }, [view]);
  const [refreshing, setRefreshing] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [expirationTarget, setExpirationTarget] = useState<DeviceItem | null>(null);
  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(null);
  const [promptOptions, setPromptOptions] = useState<PromptOptions | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Session active (vrai entre la connexion réussie et la déconnexion).
  const authActiveRef = useRef(false);
  // Numéro de la dernière requête d'état : ignore les réponses obsolètes.
  const stateReqSeq = useRef(0);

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

  /** Ferme la console et revient à l'écran de connexion (données effacées). */
  const requireLogin = useCallback((notice?: string) => {
    authActiveRef.current = false;
    stateReqSeq.current += 1;
    setAuthToken('');
    if (IS_NATIVE) {
      // Ferme aussi la session routeur et la surveillance interne (sans bloquer l'UI).
      void standalone.logout().catch(() => undefined);
      const creds = standalone.getSavedCredentials();
      setServerUrl(creds.url || DEFAULT_BOX_URL);
      setRouterUsername(creds.username || '');
      setRouterPassword(creds.rememberPassword ? creds.password || '' : '');
      setRememberPassword(creds.rememberPassword === true);
    }
    setAuthenticated(false);
    setData(null);
    setConnectionError(null);
    setRefreshing(false);
    setLoginNotice(notice);
    setAddOpen(false);
    setExpirationTarget(null);
    setConfirmOptions(null);
    setPromptOptions(null);
    setNavOpen(false);
  }, []);

  const handleLogin = useCallback(
    async (password: string, rawServerUrl: string, username?: string, remember?: boolean) => {
      // Application Android autonome : connexion directe à la box depuis le
      // téléphone (le moteur local gère la session routeur et sa surveillance).
      if (IS_NATIVE) {
        const boxUrl = normalizeServerUrl(rawServerUrl);
        if (!boxUrl) {
          throw new Error(
            "Indiquez l'adresse de la box (le routeur) sur votre réseau Wi-Fi.",
          );
        }
        const loginName = String(username || '').trim();
        if (!loginName) {
          throw new Error("Indiquez l'identifiant administrateur de la box.");
        }
        try {
          await api('/api/login', {
            url: boxUrl,
            username: loginName,
            password,
            rememberPassword: remember === true,
          });
          // Charge le premier état réel avant d'ouvrir la console : aucune donnée de démo.
          const raw = await api<RawState>('/api/state');
          setServerUrl(boxUrl);
          setRouterUsername(loginName);
          setRouterPassword(remember ? password : '');
          setRememberPassword(remember === true);
          authActiveRef.current = true;
          setData(hydrateTethering(adaptState(raw)));
          setConnectionError(null);
          setLoginNotice(undefined);
          setAuthenticated(true);
          notify('Connecté à la box. Bienvenue sur MacGuard.', 'success');
        } catch (err) {
          if (standalone.isLoggedIn) {
            try {
              await api('/api/logout', {});
            } catch {
              // nettoyage best-effort
            }
          }
          throw err;
        }
        return;
      }

      const base = '';
      setApiBaseUrl(base);
      setAuthToken('');
      try {
        const result = await api<{ ok?: boolean; token?: string }>(
          '/api/login',
          { password },
          { authRedirect: false },
        );
        const token = result.token ? String(result.token) : '';
        setAuthToken(token);
        // Charge le premier état réel avant d'ouvrir la console : aucune donnée de démo.
        const raw = await api<RawState>('/api/state');
        const adapted = adaptState(raw);
        authActiveRef.current = true;
        setData(hydrateTethering(adapted));
        setConnectionError(null);
        setLoginNotice(undefined);
        setAuthenticated(true);
        notify('Bienvenue sur MacGuard.', 'success');
      } catch (err) {
        setAuthToken('');
        throw err;
      }
    },
    [notify],
  );

  const refreshState = useCallback(
    async (silent = false): Promise<{ ok: boolean; auth?: boolean; error?: string }> => {
      if (!authActiveRef.current) return { ok: false, auth: true };
      const seq = ++stateReqSeq.current;
      if (!silent) setRefreshing(true);
      try {
        const raw = await api<RawState>('/api/state');
        if (seq === stateReqSeq.current) {
          setData(hydrateTethering(adaptState(raw)));
          setConnectionError(null);
        }
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError && err.auth) {
          const message =
            err.message && err.message !== 'Session expirée. Reconnectez-vous.'
              ? err.message
              : 'Session expirée. Reconnectez-vous.';
          requireLogin(message);
          return { ok: false, auth: true };
        }
        const message =
          err instanceof Error && err.message ? err.message : 'Serveur MacGuard injoignable.';
        if (seq === stateReqSeq.current) setConnectionError(message);
        return { ok: false, error: message };
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [requireLogin],
  );

  /** Envoie une action réelle au serveur puis recharge l'état depuis la box. */
  const runAction = useCallback(
    async (
      action: () => Promise<unknown>,
      successMsg: string,
      tone: ToastMessage['variant'] = 'success',
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        await action();
        notify(successMsg, tone);
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError && err.auth) {
          const message =
            err.message && err.message !== 'Session expirée. Reconnectez-vous.'
              ? err.message
              : 'Session expirée. Reconnectez-vous.';
          requireLogin(message);
          return { ok: false, error: message };
        }
        const message = err instanceof Error && err.message ? err.message : 'Action impossible.';
        notify(message, 'error');
        return { ok: false, error: message };
      } finally {
        if (authActiveRef.current) await refreshState(true);
      }
    },
    [notify, refreshState, requireLogin],
  );

  const handleLogout = useCallback(async () => {
    try {
      if (authActiveRef.current) await api('/api/logout', {});
    } catch {
      // On ferme quand même la session locale.
    }
    requireLogin(undefined);
    notify('Vous êtes déconnecté.', 'info');
  }, [notify, requireLogin]);

  const handleRefresh = useCallback(async () => {
    const result = await refreshState(false);
    if (result.ok) notify('Données actualisées.', 'success');
    else if (!result.auth && result.error) notify(result.error, 'error');
  }, [notify, refreshState]);

  // À chaque ouverture, l'écran de connexion est affiché en premier.
  // Les identifiants mémorisés (si l'utilisateur l'a choisi) sont pré-remplis
  // pour faciliter la reconnexion, sans connexion automatique.
  useEffect(() => {
    if (!IS_NATIVE) return;
    standalone.clearSavedLogin();
    const creds = standalone.getSavedCredentials();
    setServerUrl(creds.url || DEFAULT_BOX_URL);
    setRouterUsername(creds.username || '');
    setRouterPassword(creds.rememberPassword ? creds.password || '' : '');
    setRememberPassword(creds.rememberPassword === true);
  }, []);

  // Interrogation périodique du serveur : les données affichées sont toujours réelles.
  useEffect(() => {
    if (!authenticated) return;
    const tick = () => {
      if (document.visibilityState === 'hidden') return;
      void refreshState(true);
    };
    const id = window.setInterval(tick, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [authenticated, refreshState]);

  // Compte à rebours visuel de la fenêtre de découverte (le serveur reste la référence).
  useEffect(() => {
    if (!data?.discovery.active || !data.discovery.endsAt) return;
    const id = window.setInterval(() => {
      setData((prev) => {
        if (!prev?.discovery.active || !prev.discovery.endsAt) return prev;
        const left = Math.max(0, Math.ceil((prev.discovery.endsAt - Date.now()) / 1000));
        if (left === prev.discovery.remaining) return prev;
        return { ...prev, discovery: { ...prev.discovery, remaining: left } };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [data?.discovery.active, data?.discovery.endsAt]);

  const navOpenRef = useRef(navOpen);
  const addOpenRef = useRef(addOpen);
  const expirationTargetRef = useRef(expirationTarget);
  const confirmRef = useRef(confirmOptions);
  const promptRef = useRef(promptOptions);
  const settingsDirtyRef = useRef(false);
  const handleSettingsDirtyChange = useCallback((dirty: boolean) => {
    settingsDirtyRef.current = dirty;
  }, []);
  useEffect(() => { navOpenRef.current = navOpen; }, [navOpen]);
  useEffect(() => { addOpenRef.current = addOpen; }, [addOpen]);
  useEffect(() => { expirationTargetRef.current = expirationTarget; }, [expirationTarget]);
  useEffect(() => { confirmRef.current = confirmOptions; }, [confirmOptions]);
  useEffect(() => { promptRef.current = promptOptions; }, [promptOptions]);

  const navigate = useCallback((next: ViewId) => {
    const go = () => {
      setView((prev) => {
        if (prev !== next) {
          try { window.history.pushState({ mgView: next }, ''); } catch {}
        }
        return next;
      });
      setNavOpen(false);
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    if (viewRef.current === 'parametres' && next !== 'parametres' && settingsDirtyRef.current) {
      setConfirmOptions({
        title: 'Quitter les paramètres ?',
        message: 'Des modifications ne sont pas enregistrées. Elles seront perdues si vous quittez cet écran.',
        confirmText: 'Quitter sans enregistrer',
        cancelText: 'Rester',
        tone: 'danger',
        onConfirm: () => {
          settingsDirtyRef.current = false;
          go();
        },
      });
      return;
    }
    go();
  }, []);

  const allowExitRef = useRef(false);

  useEffect(() => {
    const closeTopOverlay = (): boolean => {
      if (promptRef.current) { setPromptOptions(null); return true; }
      if (confirmRef.current) { setConfirmOptions(null); return true; }
      if (expirationTargetRef.current) { setExpirationTarget(null); return true; }
      if (addOpenRef.current) { setAddOpen(false); return true; }
      if (navOpenRef.current) { setNavOpen(false); return true; }
      return false;
    };

    const goBack = () => {
      if (closeTopOverlay()) return;
      if (viewRef.current === 'parametres' && settingsDirtyRef.current) {
        setConfirmOptions({
          title: 'Quitter les paramètres ?',
          message: 'Des modifications ne sont pas enregistrées. Elles seront perdues si vous quittez cet écran.',
          confirmText: 'Quitter sans enregistrer',
          cancelText: 'Rester',
          tone: 'danger',
          onConfirm: () => {
            settingsDirtyRef.current = false;
            goBack();
          },
        });
        return;
      }
      if (viewRef.current !== 'tableau-de-bord') {
        setNavOpen(false);
        setView('tableau-de-bord');
        try { window.history.replaceState({ mgView: 'tableau-de-bord' }, ''); } catch {}
        return;
      }
      setConfirmOptions({
        title: 'Quitter MacGuard ?',
        message: "Voulez-vous fermer l'application ?",
        confirmText: 'Quitter',
        tone: 'danger',
        onConfirm: () => {
          if (IS_NATIVE) {
            void CapApp.exitApp();
          } else {
            allowExitRef.current = true;
            window.history.back();
          }
        },
      });
    };

    // Web/PWA fallback
    try {
      window.history.replaceState({ mgView: viewRef.current, mgRoot: true }, '');
      window.history.pushState({ mgView: viewRef.current }, '');
    } catch {}
    let handlingBack = false;
    const onPop = () => {
      if (allowExitRef.current || handlingBack) return;
      handlingBack = true;
      try { window.history.pushState({ mgView: viewRef.current }, ''); } catch {}
      goBack();
      window.setTimeout(() => { handlingBack = false; }, 250);
    };
    window.addEventListener('popstate', onPop);

    // Android native back button (Capacitor)
    let removeNative: (() => void) | undefined;
    if (IS_NATIVE) {
      void CapApp.addListener('backButton', () => {
        goBack();
      }).then((h) => { removeNative = () => { void h.remove(); }; }).catch(() => undefined);
    }

    return () => {
      window.removeEventListener('popstate', onPop);
      if (removeNative) removeNative();
    };
  }, []);

  const handleCopyMac = useCallback(
    async (mac: string) => {
      const ok = await copyToClipboard(mac);
      notify(
        ok ? 'MAC copiée.' : 'Copie automatique impossible.',
        ok ? 'success' : 'error',
      );
    },
    [notify],
  );

  const cycleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : prev === 'dark' ? 'auto' : 'light'));
  }, []);

  const handleAddDevice = useCallback(
    ({ name, mac, ssid }: { name: string; mac: string; ssid: string }) => {
      if (!mac || !ssid) {
        notify('Adresse MAC et réseau Wi-Fi obligatoires.', 'error');
        return;
      }
      void runAction(
        () => api('/api/authorize', { mac, ssid, name: (name || '').slice(0, 32) }),
        'Appareil autorisé.',
      );
    },
    [notify, runAction],
  );

  const handleAllow = useCallback(
    (item: DeviceItem) => {
      void runAction(
        () => api('/api/authorize', { mac: item.mac, ssid: item.ssid, name: item.name || '' }),
        item.status === 'pending' ? 'Appareil autorisé.' : 'Appareil réautorisé.',
      );
    },
    [runAction],
  );

  const deviceHandlers = useMemo(
    () => ({
      onAllow: (item: DeviceItem) => handleAllow(item),
      onRestore: (item: DeviceItem) => handleAllow(item),
      onDeny: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Refuser cet appareil ?',
          message: `${item.name || item.mac} ne pourra pas se connecter au Wi-Fi tant que vous ne l'autorisez pas.`,
          confirmText: 'Refuser',
          tone: 'danger',
          onConfirm: () => {
            void runAction(
              () => api('/api/deny', { mac: item.mac, ssid: item.ssid }),
              'Appareil refusé.',
            );
          },
        }),
      onBlock: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Bloquer cet appareil ?',
          message: `${item.name || item.mac} sera retiré des appareils autorisés et ne pourra plus accéder au Wi-Fi.`,
          confirmText: 'Bloquer',
          tone: 'danger',
          onConfirm: () => {
            void runAction(
              () => api('/api/block', { mac: item.mac, ssid: item.ssid }),
              'Appareil bloqué.',
            );
          },
        }),
      onRemove: (item: DeviceItem) =>
        setConfirmOptions({
          title: 'Retirer cet appareil ?',
          message: `${item.name || item.mac} ne sera plus autorisé à se connecter. Vous pourrez le réautoriser plus tard.`,
          confirmText: 'Retirer',
          tone: 'danger',
          onConfirm: () => {
            void runAction(
              () => api('/api/remove', { mac: item.mac, ssid: item.ssid }),
              'Appareil retiré.',
            );
          },
        }),
      onRename: (item: DeviceItem) =>
        setPromptOptions({
          title: "Renommer l'appareil",
          message: 'Choisissez un nom simple pour identifier cet appareil.',
          label: "Nom de l'appareil",
          value: item.name,
          placeholder: 'Ex. Téléphone de Kofi',
          onConfirm: (newName) => {
            const name = String(newName || '').trim().slice(0, 32);
            if (!name) {
              notify("Le nom de l'appareil ne peut pas être vide.", 'error');
              return;
            }
            void runAction(
              () => api('/api/rename', { mac: item.mac, ssid: item.ssid, name }),
              'Nom mis à jour.',
            );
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
            void runAction(
              () =>
                api('/api/forfait', {
                  mac: item.mac,
                  ssid: item.ssid,
                  budget_seconds: 86400,
                  valid_seconds: 172800,
                }),
              'Forfait 24 h / 48 h activé.',
            );
          },
        }),
    }),
    [handleAllow, notify, runAction],
  );

  const handleSaveExpiration = useCallback(
    (mac: string, ssid: string, isoDate: string) => {
      void runAction(
        () => api('/api/expiration', { mac, ssid, expires_at: isoDate }),
        "Fin d'accès programmée.",
      );
    },
    [runAction],
  );

  const handleDeleteExpiration = useCallback(
    (mac: string, ssid: string, name: string) => {
      setConfirmOptions({
        title: "Supprimer cette fin d'accès ?",
        message: `${name || mac} restera autorisé en permanence tant que vous ne le bloquez pas.`,
        confirmText: 'Supprimer',
        tone: 'danger',
        onConfirm: () => {
          void runAction(
            () => api('/api/expiration/delete', { mac, ssid }),
            "Fin d'accès supprimée.",
          );
        },
      });
    },
    [runAction],
  );

  const handleToggleFilter = useCallback(() => {
    if (!data) return;
    const currentlyEnabled = data.router.filter.enabled;
    const execute = () => {
      void runAction(
        () => api('/api/filter', { action: currentlyEnabled ? 'disable' : 'enable' }),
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
  }, [data, runAction]);

  const handleTogglePolicy = useCallback(() => {
    if (!data) return;
    const toBlacklist = data.router.filter.policy === 'whitelist';
    setConfirmOptions({
      title: toBlacklist ? 'Passer en liste noire ?' : 'Passer en liste blanche ?',
      message: toBlacklist
        ? 'La box bloquera uniquement les appareils de la liste noire. La liste blanche reste le mode recommandé.'
        : "La box n'autorisera que les appareils présents dans la liste blanche.",
      confirmText: 'Changer',
      tone: toBlacklist ? 'danger' : 'primary',
      onConfirm: () => {
        void runAction(
          () => api('/api/filter', { action: toBlacklist ? 'blacklist' : 'whitelist' }),
          toBlacklist ? 'Mode liste noire activé.' : 'Mode liste blanche activé.',
          toBlacklist ? 'warning' : 'success',
        );
      },
    });
  }, [data, runAction]);

  const handleStartDiscovery = useCallback(
    (duration: number) => {
      const seconds = Math.max(10, Math.min(600, Math.round(Number(duration)) || 90));
      setConfirmOptions({
        title: 'Ouvrir temporairement le Wi-Fi ?',
        message: `Pendant ${seconds} secondes, tout nouvel appareil pourra se présenter. Le filtrage sera rétabli automatiquement à la fin.`,
        confirmText: 'Ouvrir le Wi-Fi',
        tone: 'danger',
        onConfirm: () => {
          void runAction(
            () => api('/api/discovery', { action: 'start', duration: seconds }),
            `Wi-Fi ouvert pendant ${seconds} secondes.`,
            'warning',
          );
        },
      });
    },
    [runAction],
  );

  const handleStopDiscovery = useCallback(() => {
    setConfirmOptions({
      title: 'Fermer le Wi-Fi maintenant ?',
      message: 'Le filtrage reprendra immédiatement. Les appareils non autorisés seront bloqués.',
      confirmText: 'Fermer le Wi-Fi',
      tone: 'danger',
      onConfirm: () => {
        void runAction(
          () => api('/api/discovery', { action: 'stop' }),
          'Wi-Fi refermé, filtrage actif.',
        );
      },
    });
  }, [runAction]);

  const handleSaveLimit = useCallback(
    async (limit: number): Promise<{ ok: boolean; error?: string }> => {
      if (!Number.isFinite(limit) || limit < 1 || limit > 64) {
        const error = 'Choisissez une limite comprise entre 1 et 64.';
        notify(error, 'error');
        return { ok: false, error };
      }
      return runAction(
        () => api('/api/limit', { limit }),
        `Limite fixée à ${limit} appareil${limit > 1 ? 's' : ''}.`,
      );
    },
    [notify, runAction],
  );


  const handleRunTetheringScan = useCallback(() => {
    setData((prev) => (prev ? hydrateTethering(prev) : prev));
    notify('Analyse comportementale terminée (sans TTL).', 'success');
  }, [notify]);

  const handleSaveTetheringSettings = useCallback(
    async (next: TetheringSettings): Promise<{ ok: boolean; error?: string }> => {
      const cleaned = resolveTetheringSettings(next);
      setData((prev) => {
        if (!prev) return prev;
        return hydrateTethering({
          ...prev,
          tethering_settings: cleaned,
        });
      });
      notify('Réglages de détection de partage enregistrés.', 'success');
      return { ok: true };
    },
    [notify],
  );

  const suspicionHandlers = useMemo(
    () => ({
      onScan: handleRunTetheringScan,
      onWarn: (s: TetheringSuspicion) =>
        setConfirmOptions({
          title: 'Enregistrer un avertissement ?',
          message: `Un avertissement sera consigné dans l’historique pour ${s.name} (score ${s.score}/100). Aucun accès ne sera coupé.`,
          confirmText: 'Avertir',
          tone: 'primary' as const,
          onConfirm: () => {
            setData((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                tethering_suspicions: (prev.tethering_suspicions || []).map((item) =>
                  item.id === s.id
                    ? { ...item, status: 'warned' as const, note: 'Avertissement enregistré par l’administrateur.' }
                    : item,
                ),
                events: [
                  addEvent(
                    prev,
                    'tethering',
                    `Avertissement partage suspect (score ${s.score}/100, mode heuristique sans TTL).`,
                    { name: s.name, mac: s.mac, ssid: s.ssid },
                  ),
                  ...prev.events,
                ],
              };
            });
            notify(`Avertissement enregistré pour ${s.name}.`, 'warning');
          },
        }),
      onLimit: (s: TetheringSuspicion) =>
        setConfirmOptions({
          title: 'Limiter l’accès à 1 heure ?',
          message: `MacGuard va programmer une coupure automatique dans 1 h pour ${s.name} (la box Huawei ne permet pas de brider le débit par MAC depuis l’app).`,
          confirmText: 'Limiter à 1 h',
          tone: 'primary' as const,
          onConfirm: () => {
            const isoDate = new Date(Date.now() + 3_600_000).toISOString();
            setData((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                devices: prev.devices.map((d) =>
                  deviceKey(d.mac, d.ssid) === deviceKey(s.mac, s.ssid)
                    ? { ...d, status: 'allowed' }
                    : d,
                ),
                expirations: [
                  ...prev.expirations.filter(
                    (e) => deviceKey(e.mac, e.ssid) !== deviceKey(s.mac, s.ssid),
                  ),
                  {
                    mac: s.mac,
                    ssid: s.ssid,
                    name: s.name,
                    expires_at: isoDate,
                    remaining_seconds: 3600,
                    expired: false,
                    forfait: false,
                  },
                ],
                tethering_suspicions: (prev.tethering_suspicions || []).map((item) =>
                  item.id === s.id
                    ? { ...item, status: 'limited' as const, note: 'Accès limité à 1 h suite à une suspicion de partage.' }
                    : item,
                ),
                events: [
                  addEvent(
                    prev,
                    'tethering',
                    `Accès limité à 1 h pour partage suspect (score ${s.score}/100).`,
                    { name: s.name, mac: s.mac, ssid: s.ssid },
                  ),
                  ...prev.events,
                ],
              };
            });
            notify(`${s.name} limité à 1 heure.`, 'warning');
          },
        }),
      onQuarantine: (s: TetheringSuspicion) =>
        setConfirmOptions({
          title: 'Mettre en quarantaine ?',
          message: `${s.name} sera retiré temporairement de la liste blanche. Vous pourrez le réautoriser en un clic depuis « Appareils autorisés ».`,
          confirmText: 'Mettre en quarantaine',
          tone: 'danger' as const,
          onConfirm: () => {
            setData((prev) => {
              if (!prev) return prev;
              return hydrateTethering({
                ...prev,
                devices: prev.devices.map((d) =>
                  d.mac.toUpperCase() === s.mac.toUpperCase()
                    ? { ...d, status: 'removed', connected: false, last_seen: new Date().toISOString() }
                    : d,
                ),
                tethering_suspicions: (prev.tethering_suspicions || []).map((item) =>
                  item.id === s.id
                    ? { ...item, status: 'quarantined' as const, note: 'Mis en quarantaine temporairement.' }
                    : item,
                ),
                events: [
                  addEvent(
                    prev,
                    'removed',
                    `Mis en quarantaine pour partage suspect (score ${s.score}/100).`,
                    { name: s.name, mac: s.mac, ssid: s.ssid },
                  ),
                  ...prev.events,
                ],
              });
            });
            notify(`${s.name} mis en quarantaine.`, 'warning');
          },
        }),
      onBlock: (s: TetheringSuspicion) =>
        setConfirmOptions({
          title: 'Bloquer cet appareil ?',
          message: `${s.name} sera bloqué et retiré de la liste blanche suite à une suspicion de partage (score ${s.score}/100).`,
          confirmText: 'Bloquer',
          tone: 'danger' as const,
          onConfirm: () => {
            setData((prev) => {
              if (!prev) return prev;
              return hydrateTethering({
                ...prev,
                devices: prev.devices.map((d) =>
                  d.mac.toUpperCase() === s.mac.toUpperCase()
                    ? { ...d, status: 'blocked', connected: false, last_seen: new Date().toISOString() }
                    : d,
                ),
                expirations: prev.expirations.filter(
                  (e) => e.mac.toUpperCase() !== s.mac.toUpperCase(),
                ),
                tethering_suspicions: (prev.tethering_suspicions || []).map((item) =>
                  item.id === s.id
                    ? { ...item, status: 'blocked' as const, note: 'Bloqué suite à une suspicion de partage.' }
                    : item,
                ),
                events: [
                  addEvent(
                    prev,
                    'blocked',
                    `Bloqué pour partage suspect (score ${s.score}/100).`,
                    { name: s.name, mac: s.mac, ssid: s.ssid },
                  ),
                  ...prev.events,
                ],
              });
            });
            notify(`${s.name} bloqué.`, 'success');
          },
        }),
      onDismiss: (s: TetheringSuspicion) => {
        setData((prev) => {
          if (!prev) return prev;
          return hydrateTethering({
            ...prev,
            tethering_suspicions: (prev.tethering_suspicions || []).map((item) =>
              item.id === s.id
                ? { ...item, status: 'dismissed' as const, note: 'Classé comme faux positif.' }
                : item,
            ),
            events: [
              addEvent(
                prev,
                'info',
                `Alerte de partage ignorée (faux positif) pour ${s.name}.`,
                { name: s.name, mac: s.mac, ssid: s.ssid },
              ),
              ...prev.events,
            ],
          });
        });
        notify(`Suspicion ignorée pour ${s.name}.`, 'info');
      },
      onReopen: (s: TetheringSuspicion) => {
        setData((prev) => {
          if (!prev) return prev;
          return hydrateTethering({
            ...prev,
            tethering_suspicions: (prev.tethering_suspicions || []).map((item) =>
              item.id === s.id ? { ...item, status: 'open' as const, note: undefined } : item,
            ),
          });
        });
        notify(`Suivi réactivé pour ${s.name}.`, 'info');
      },
    }),
    [handleRunTetheringScan, notify],
  );
  const handleSaveThreshold = useCallback(
    async (thresholdMb: number): Promise<{ ok: boolean; error?: string }> => {
      if (!Number.isFinite(thresholdMb) || thresholdMb < 1 || thresholdMb > 10000) {
        const error = 'Choisissez un seuil compris entre 1 et 10 000 Mo.';
        notify(error, 'error');
        return { ok: false, error };
      }
      return runAction(
        () => api('/api/heavy-usage-threshold', { threshold_mb: thresholdMb }),
        `Seuil d'alerte fixé à ${thresholdMb} Mo.`,
      );
    },
    [notify, runAction],
  );

  const handleRouterLogin = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    return runAction(() => api('/api/router/login', {}), 'Connexion à la box rétablie.');
  }, [runAction]);

  const handleRouterLogout = useCallback(() => {
    setConfirmOptions({
      title: 'Déconnecter la box ?',
      message: 'La surveillance sera suspendue jusqu’à votre prochaine reconnexion.',
      confirmText: 'Déconnecter',
      tone: 'danger',
      onConfirm: () => {
        void runAction(
          () => api('/api/router/logout', {}),
          'Box déconnectée. Surveillance en pause.',
          'warning',
        );
      },
    });
  }, [runAction]);

  const fetchCredentials = useCallback(() => api<RawCredentials>('/api/credentials'), []);

  if (!authenticated) {
    return (
      <>
        <LoginScreen
          onLogin={handleLogin}
          notice={loginNotice}
          serverUrl={serverUrl}
          routerUsername={routerUsername}
          routerPassword={routerPassword}
          rememberPassword={rememberPassword}
          standalone={IS_NATIVE}
        />
        <ToastRegion toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Aucune donnée fictive : tant que l'état réel n'est pas chargé, on patiente.
  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--mg-canvas)] px-6">
        <div className="mg-card p-8 max-w-md w-full text-center space-y-3">
          <div className="mx-auto w-10 h-10 rounded-full border-2 border-[var(--mg-border)] border-t-[var(--mg-accent)] animate-spin" />
          <p className="mg-body">Chargement des données réelles depuis la box…</p>
          <Button variant="secondary" size="sm" onClick={() => void handleLogout()}>
            Revenir à la connexion
          </Button>
        </div>
        <ToastRegion toasts={toasts} onDismiss={dismissToast} />
      </div>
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
    <div className="min-h-screen flex bg-[var(--mg-canvas)] text-[var(--mg-ink)] overflow-x-clip">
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
                          ? 'bg-[var(--mg-accent-soft)] text-[var(--mg-accent)] font-bold shadow-[0_1px_0_rgba(255,255,255,0.8)_inset,0_2px_8px_-2px_rgba(79,70,229,0.2)] border border-[var(--mg-accent-border)]'
                          : 'text-[var(--mg-sidebar-ink)] font-medium border border-transparent hover:bg-[var(--mg-accent-soft)]/60 hover:text-[var(--mg-accent)]'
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
          <div className="rounded-[var(--radius-control)] bg-[linear-gradient(180deg,rgba(238,242,255,0.9),rgba(255,255,255,1))] border border-[var(--mg-accent-border)] p-3 space-y-2.5">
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
                onClick={() => {
                  void handleLogout();
                }}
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
      <div className="flex-1 min-w-0 flex flex-col overflow-x-clip">
        {/* Topbar */}
        <header className="sticky top-0 z-30 bg-white dark:bg-[var(--mg-surface)] border-b border-[#e5e7eb] dark:border-[var(--mg-border)] px-4 py-3 flex items-center gap-2 sm:gap-3" style={{ fontFamily: 'Manrope, sans-serif' }}>
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Ouvrir le menu"
            title="Menu"
            className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-[12px] bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[#111827] dark:text-[var(--mg-ink)] hover:bg-[#f4f5fb] dark:hover:bg-[var(--mg-surface-subtle)] cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="hidden sm:block text-[12px] font-semibold text-[#6b7280] dark:text-[var(--mg-ink-muted)] leading-none mb-1">{meta.group}</p>
            <h1 className="text-[20px] font-extrabold text-[#111827] dark:text-[var(--mg-ink)] truncate leading-tight">{meta.title}</h1>
          </div>
          <button
            type="button"
            onClick={() => { void handleRefresh(); }}
            title="Actualiser"
            aria-label="Actualiser"
            className="inline-flex items-center justify-center w-11 h-11 rounded-[12px] bg-white dark:bg-[var(--mg-surface)] border border-[#e5e7eb] dark:border-[var(--mg-border)] text-[#111827] dark:text-[var(--mg-ink)] hover:bg-[#f4f5fb] dark:hover:bg-[var(--mg-surface-subtle)] cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-5 h-5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            aria-label="Ajouter un appareil"
            title="Ajouter un appareil"
            className="inline-flex items-center justify-center w-11 h-11 rounded-[12px] bg-[#4338ca] text-white cursor-pointer shrink-0 shadow-[0_6px_14px_rgba(67,56,202,0.25)] hover:bg-[#3730a3] active:scale-[0.99]"
          >
            <Plus className="w-5 h-5" />
          </button>
        </header>

        {/* Bandeaux contextuels */}
        {(!data.router.connected || data.discovery.active || connectionError) && (
          <div className="px-4 sm:px-5 lg:px-8 pt-4 sm:pt-5 max-w-[1280px] w-full mx-auto space-y-3 min-w-0">
            {connectionError && (
              <InlineAlert
                tone="danger"
                title={
                  IS_NATIVE
                    ? 'Connexion à la box interrompue.'
                    : 'Connexion au serveur MacGuard interrompue.'
                }
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      void handleRefresh();
                    }}
                  >
                    Réessayer
                  </Button>
                }
              >
                {connectionError} Les données affichées peuvent dater de la dernière synchronisation.
              </InlineAlert>
            )}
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
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-5 sm:py-7 pb-24 lg:pb-10 min-w-0">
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
              suspicionHandlers={suspicionHandlers}
            />
          )}
          {view === 'historique' && <HistoryView {...sharedViewProps} onRefresh={handleRefresh} />}
          {view === 'routeur' && <RouterInfoView {...sharedViewProps} onRefresh={handleRefresh} />}
          {view === 'securite' && (
            <SecurityView
              {...sharedViewProps}
              onLogout={() => {
                void handleLogout();
              }}
              fetchCredentials={fetchCredentials}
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
              onSaveTetheringSettings={handleSaveTetheringSettings}
              onRouterLogin={handleRouterLogin}
              onRouterLogout={handleRouterLogout}
              notify={notify}
              onDirtyChange={handleSettingsDirtyChange}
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
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 bg-white dark:bg-[var(--mg-surface)] border-t border-[#e5e7eb] dark:border-[var(--mg-border)] px-2 pt-1.5 pb-2.5"
        style={{ fontFamily: 'Manrope, sans-serif' }}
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
              className={`flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-[14px] text-[11px] cursor-pointer transition-colors ${
                active ? 'bg-[#eef2ff] dark:bg-[var(--mg-accent-soft)] text-[#4338ca] dark:text-[var(--mg-accent)] font-extrabold' : 'text-[#4b5563] dark:text-[var(--mg-ink-secondary)] font-medium'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon className="w-[22px] h-[22px]" />
              <span>{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setNavOpen(true)}
          className="flex flex-col items-center justify-center gap-1 min-h-[52px] rounded-[14px] text-[11px] font-medium text-[#4b5563] dark:text-[var(--mg-ink-secondary)] cursor-pointer"
        >
          <Menu className="w-[22px] h-[22px]" />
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
