import { useEffect, useRef } from 'react';

/**
 * Pile de retour (Back Android) de l'application.
 *
 * Chaque couche visible (modale, tiroir, sous-écran, route) enregistre un
 * handler via `useBackHandler`. Au retour physique/logiciel, le dispatcher
 * appelle les handlers actifs du plus prioritaire au moins prioritaire
 * (à priorité égale, le plus récemment enregistré d'abord) jusqu'à ce que
 * l'un d'eux consomme l'événement (retourne `true`). Si aucun ne consomme,
 * l'appelant reprend le comportement natif par défaut (quitter l'app).
 */

export type BackHandler = () => boolean;

export const BACK_PRIORITY = {
  /** Confirmation de suppression dans la fiche appareil : avant la modale elle-même. */
  confirm: 110,
  /** Fenêtres modales/dialogues (composant Modal partagé). */
  modal: 100,
  /** Tiroir de navigation mobile. */
  drawer: 80,
  /** Sous-écrans internes d'une vue (section, onglet, mode). */
  subview: 50,
  /** Navigation entre routes principales. */
  route: 10,
} as const;

interface BackEntry {
  id: number;
  priority: number;
  handler: BackHandler;
  active: boolean;
}

const entries: BackEntry[] = [];
let nextId = 1;

function createEntry(priority: number): BackEntry {
  const entry: BackEntry = { id: nextId, priority, handler: () => false, active: false };
  nextId += 1;
  entries.push(entry);
  return entry;
}

function removeEntry(entry: BackEntry): void {
  const index = entries.indexOf(entry);
  if (index >= 0) entries.splice(index, 1);
}

/** Propage un retour Android dans la pile. Retourne `true` s'il a été consommé. */
export function dispatchBack(): boolean {
  const candidates = entries
    .filter((entry) => entry.active)
    .sort((a, b) => b.priority - a.priority || b.id - a.id);
  for (const entry of candidates) {
    try {
      if (entry.handler()) return true;
    } catch {
      // Un handler défaillant ne doit pas empêcher les suivants d'essayer.
    }
  }
  return false;
}

/**
 * Enregistre un handler de retour tant que `active` est vrai.
 * Le handler le plus récent est toujours utilisé (pas de fermeture périmée).
 */
export function useBackHandler(active: boolean, priority: number, handler: BackHandler): void {
  const entryRef = useRef<BackEntry | null>(null);
  if (entryRef.current === null) {
    entryRef.current = createEntry(priority);
  }
  const entry = entryRef.current;

  useEffect(() => {
    entry.priority = priority;
    entry.handler = handler;
    entry.active = active;
  });

  useEffect(
    () => () => {
      entry.active = false;
      removeEntry(entry);
    },
    // L'entrée est créée une seule fois pour la durée de vie du composant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
}
