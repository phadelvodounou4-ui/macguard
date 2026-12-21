import React, { useEffect } from 'react';
import {
  Activity,
  Clock,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Router,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import type { NavRoute, RouterInfo } from '../types/macguard';
import { cn } from './ui';
import { BACK_PRIORITY, useBackHandler } from '../nav/backStack';

interface NavItem {
  id: NavRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

export const ROUTE_TITLES: Record<NavRoute, string> = {
  dashboard: 'Tableau de bord',
  devices: 'Appareils',
  schedules: 'Programmations',
  'mac-filter': 'Filtrage MAC',
  monitoring: 'Surveillance',
  history: 'Historique',
  settings: 'Paramètres',
  connect: 'Connecter',
};

interface AppShellProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  drawerOpen: boolean;
  onDrawerOpenChange: (open: boolean) => void;
  router: RouterInfo;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onQuit: () => void;
  pendingCount: number;
  suspectCount: number;
  children: React.ReactNode;
}

export function AppShell({
  activeRoute,
  onNavigate,
  drawerOpen,
  onDrawerOpenChange,
  router,
  theme,
  onToggleTheme,
  onRefresh,
  refreshing,
  onQuit,
  pendingCount,
  suspectCount,
  children,
}: AppShellProps) {
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDrawerOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, onDrawerOpenChange]);

  // Retour Android : le tiroir ouvert se referme avant de changer de page.
  useBackHandler(drawerOpen, BACK_PRIORITY.drawer, () => {
    onDrawerOpenChange(false);
    return true;
  });

  const groups: NavGroup[] = [
    {
      label: 'Vue générale',
      items: [
        {
          id: 'dashboard',
          label: 'Tableau de bord',
          icon: LayoutDashboard,
          badge: pendingCount > 0 ? pendingCount : undefined,
        },
      ],
    },
    {
      label: 'Accès & durée',
      items: [
        { id: 'devices', label: 'Appareils', icon: Smartphone },
        { id: 'schedules', label: 'Programmations', icon: Clock },
      ],
    },
    {
      label: 'Contrôle réseau',
      items: [
        { id: 'mac-filter', label: 'Filtrage MAC', icon: ShieldCheck },
        {
          id: 'monitoring',
          label: 'Surveillance',
          icon: Activity,
          badge: suspectCount > 0 ? suspectCount : undefined,
        },
        { id: 'history', label: 'Historique', icon: History },
      ],
    },
    {
      label: 'Configuration',
      items: [{ id: 'settings', label: 'Paramètres', icon: Settings }],
    },
  ];

  const handleSelect = (route: NavRoute) => {
    onNavigate(route);
    onDrawerOpenChange(false);
  };

  const renderNavContent = (isDrawer: boolean) => (
    <div className="flex h-full flex-col justify-between bg-[var(--mg-surface)]">
      <div>
        <div
          className="flex min-h-[60px] items-center justify-between px-5 py-2 border-b border-[var(--mg-border)]"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            className="flex items-center gap-2.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true" className="shrink-0">
              <rect width="28" height="28" rx="8" fill="var(--mg-primary)" />
              <path
                d="M14 6.5L20 9.1V13.9C20 17.6 17.4 20.6 14 21.8C10.6 20.6 8 17.6 8 13.9V9.1L14 6.5Z"
                stroke="white"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <path
                d="M11.6 14.1L13.3 15.8L16.7 12.2"
                stroke="white"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="font-display text-[17px] font-bold tracking-tight text-[var(--mg-ink)]">MacGuard</span>
          </button>

          {isDrawer ? (
            <button
              type="button"
              onClick={() => onDrawerOpenChange(false)}
              aria-label="Fermer le menu"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[var(--mg-ink-muted)] hover:bg-[var(--mg-surface-muted)] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          ) : null}
        </div>

        <nav className="px-3 py-4 space-y-5" aria-label="Navigation principale">
          {groups.map((group) => (
            <div key={group.label}>
              <div className="px-3 mb-1.5 text-[11.5px] font-medium text-[var(--mg-ink-muted)]">{group.label}</div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-[10px] px-3 min-h-[42px] text-[14px] font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap',
                        active
                          ? 'bg-[var(--mg-primary-soft)] text-[var(--mg-primary-text)]'
                          : 'text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-muted)] hover:text-[var(--mg-ink)]',
                      )}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <Icon
                          className={cn(
                            'h-4.5 w-4.5 shrink-0',
                            active ? 'text-[var(--mg-primary-text)]' : 'text-[var(--mg-ink-muted)]',
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge ? (
                        <span className="font-mono text-[12px] font-semibold tabular-nums text-[var(--mg-warn)]">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      {/* Pied du menu : statut Box Celtis -> Paramètres, thème, Quitter */}
      <div className="border-t border-[var(--mg-border)] p-3 space-y-1">
        <button
          type="button"
          onClick={() => handleSelect('settings')}
          className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors hover:bg-[var(--mg-surface-muted)] cursor-pointer"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--mg-surface-muted)] text-[var(--mg-ink-secondary)]">
            <Router className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold text-[var(--mg-ink)] truncate">Box {router.provider}</div>
            <div className="text-[12px] text-[var(--mg-ink-muted)] truncate tabular-nums">
              {router.wanStatus === 'online' ? 'Connectée' : 'Hors ligne'} · {router.latencyMs} ms
            </div>
          </div>
        </button>

        <div className="grid grid-cols-2 gap-1 pt-1">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex items-center justify-center gap-2 rounded-[8px] px-2 min-h-[40px] text-[13px] font-medium text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-muted)] hover:text-[var(--mg-ink)] transition-colors cursor-pointer whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{theme === 'dark' ? 'Clair' : 'Sombre'}</span>
          </button>
          <button
            type="button"
            onClick={onQuit}
            className="flex items-center justify-center gap-2 rounded-[8px] px-2 min-h-[40px] text-[13px] font-medium text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-danger-soft)] hover:text-[var(--mg-danger)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Quitter</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-[var(--mg-bg)] text-[var(--mg-ink)] flex">
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[256px] shrink-0 border-r border-[var(--mg-border)] sticky top-0 h-dvh">
        {renderNavContent(false)}
      </aside>

      {/* Mobile slide-over drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Menu MacGuard">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => onDrawerOpenChange(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[284px] max-w-[84vw] h-full border-r border-[var(--mg-border)] shadow-2xl animate-mg-drawer">
            {renderNavContent(true)}
          </aside>
        </div>
      ) : null}

      {/* Main area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="sticky top-0 z-30 min-h-[56px] sm:min-h-[60px] bg-[var(--mg-surface)]/95 backdrop-blur-md border-b border-[var(--mg-border)]"
          style={{ paddingTop: 'env(safe-area-inset-top)' }}
        >
          <div className="max-w-6xl mx-auto px-3 sm:px-6 py-2 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => onDrawerOpenChange(true)}
                aria-label="Ouvrir le menu"
                className="lg:hidden flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] text-[var(--mg-ink)] hover:bg-[var(--mg-surface-muted)] cursor-pointer"
              >
                <Menu className="h-5 w-5" />
              </button>
              <h1 className="font-display text-[17px] sm:text-[18px] font-bold tracking-tight text-[var(--mg-ink)] truncate whitespace-nowrap">
                {ROUTE_TITLES[activeRoute]}
              </h1>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label="Actualiser l'état de la box"
                title="Actualiser"
                className="flex h-10 w-10 items-center justify-center rounded-[10px] text-[var(--mg-ink-secondary)] hover:bg-[var(--mg-surface-muted)] hover:text-[var(--mg-ink)] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <RefreshCw className={cn('h-[18px] w-[18px]', refreshing && 'animate-spin')} />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('connect')}
                aria-label="Connecter un nouvel appareil"
                className={cn(
                  'inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] px-3 sm:px-3.5 text-[13.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0',
                  activeRoute === 'connect'
                    ? 'bg-[var(--mg-primary-soft)] text-[var(--mg-primary-text)] border border-[var(--mg-border-strong)]'
                    : 'bg-[var(--mg-primary)] text-white hover:bg-[var(--mg-primary-hover)]',
                )}
              >
                <Plus className="h-4.5 w-4.5" aria-hidden="true" />
                <span className="hidden sm:inline">Connecter</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-12 animate-mg-fade" key={activeRoute}>
          {children}
        </main>
      </div>
    </div>
  );
}
