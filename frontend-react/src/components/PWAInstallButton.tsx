import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Button, Modal } from './ui';

interface PWAInstallButtonProps {
  compact?: boolean;
  block?: boolean;
  alwaysShowGuideFallback?: boolean;
}

export function PWAInstallButton({
  compact = false,
  block = false,
  alwaysShowGuideFallback = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <Button
        variant="primary"
        size={compact ? 'sm' : 'md'}
        block={block}
        onClick={() => {
          void install();
        }}
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? 'Installer' : 'Installer l’app'}</span>
      </Button>
    );
  }

  if (isIOS || isAndroid || alwaysShowGuideFallback) {
    const label = isIOS
      ? compact
        ? 'iPhone / iPad'
        : 'Installer sur iOS'
      : compact
        ? 'App Android'
        : 'Installer sur Android';

    return (
      <>
        <Button
          variant="secondary"
          size={compact ? 'sm' : 'md'}
          block={block}
          onClick={() => setShowGuide(true)}
        >
          <Smartphone className="w-3.5 h-3.5 text-[var(--mg-accent)]" />
          <span>{label}</span>
        </Button>

        <Modal
          open={showGuide}
          onClose={() => setShowGuide(false)}
          title={isIOS ? 'Installer MacGuard sur iPhone / iPad' : 'Installer MacGuard sur Android'}
          subtitle="Application autonome plein écran avec fonctionnement hors ligne"
          size="sm"
        >
          <div className="p-6 space-y-4">
            {isIOS ? (
              <ol className="space-y-3 text-[13.5px] leading-relaxed text-[var(--mg-ink-secondary)]">
                <li>
                  <strong className="font-semibold text-[var(--mg-ink)]">1.</strong> Appuyez sur le bouton{' '}
                  <strong className="font-semibold text-[var(--mg-ink)]">Partager</strong> dans la barre Safari.
                </li>
                <li>
                  <strong className="font-semibold text-[var(--mg-ink)]">2.</strong> Faites défiler et choisissez{' '}
                  <strong className="font-semibold text-[var(--mg-ink)]">Sur l’écran d’accueil</strong>.
                </li>
                <li>
                  <strong className="font-semibold text-[var(--mg-ink)]">3.</strong> Validez avec{' '}
                  <strong className="font-semibold text-[var(--mg-ink)]">Ajouter</strong> pour lancer MacGuard comme une application.
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-[13.5px] leading-relaxed text-[var(--mg-ink-secondary)]">
                <li>
                  <strong className="font-semibold text-[var(--mg-ink)]">1.</strong> Ouvrez cette page dans{' '}
                  <strong className="font-semibold text-[var(--mg-ink)]">Google Chrome</strong> sur votre téléphone Android.
                </li>
                <li>
                  <strong className="font-semibold text-[var(--mg-ink)]">2.</strong> Appuyez sur le menu{' '}
                  <strong className="font-semibold text-[var(--mg-ink)]">⋮</strong> en haut à droite.
                </li>
                <li>
                  <strong className="font-semibold text-[var(--mg-ink)]">3.</strong> Sélectionnez{' '}
                  <strong className="font-semibold text-[var(--mg-ink)]">Installer l’application</strong> (ou{' '}
                  <strong className="font-semibold text-[var(--mg-ink)]">Ajouter à l’écran d’accueil</strong>).
                </li>
                <li>
                  <strong className="font-semibold text-[var(--mg-ink)]">4.</strong> L’icône MacGuard apparaît sur votre écran d’accueil avec ses raccourcis directs (Connectés, Connecter, Filtrage).
                </li>
              </ol>
            )}

            <div className="pt-2 flex justify-end">
              <Button variant="primary" size="sm" onClick={() => setShowGuide(false)}>
                Compris
              </Button>
            </div>
          </div>
        </Modal>
      </>
    );
  }

  return null;
}
