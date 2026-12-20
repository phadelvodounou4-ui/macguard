/* MacGuard — état central et rafraîchissement. */

import { api } from "./core.js";

export const store = {
  data: null,
  status: "loading", // loading | ready | error
  error: "",
  events: [],
  eventsLoadedAt: 0,
  credentials: null,
  ui: {
    connectes: { q: "" },
    autorises: { q: "" },
    decouverte: { q: "" },
    programmations: { q: "" },
    historique: { q: "", action: "all" },
  },
  listeners: new Set(),
  onAuthLost: null,
  timer: null,
  inFlight: null,
};

export function subscribe(listener) {
  store.listeners.add(listener);
  return () => store.listeners.delete(listener);
}

function emit() {
  for (const listener of store.listeners) {
    try { listener(store); } catch { /* une vue ne doit pas casser les autres */ }
  }
}

export async function refresh({ silent = false } = {}) {
  if (store.inFlight) return store.inFlight;
  store.inFlight = (async () => {
    try {
      const data = await api("/api/state");
      store.data = data;
      store.status = "ready";
      store.error = "";
    } catch (error) {
      if (error.auth) {
        store.status = "error";
        store.error = "Session expirée.";
        store.onAuthLost?.();
      } else {
        store.status = store.data ? "ready" : "error";
        store.error = error.message;
        if (!silent) throw error;
      }
    } finally {
      store.inFlight = null;
      emit();
    }
  })();
  return store.inFlight;
}

export async function loadEvents({ force = false } = {}) {
  const fresh = Date.now() - store.eventsLoadedAt < 8000;
  if (!force && store.events.length && fresh) return store.events;
  try {
    const data = await api("/api/events");
    store.events = Array.isArray(data.events) ? data.events : [];
    store.eventsLoadedAt = Date.now();
  } catch (error) {
    if (!error.auth) store.events = store.events || [];
    throw error;
  }
  emit();
  return store.events;
}

export async function loadCredentials({ force = false } = {}) {
  if (!force && store.credentials) return store.credentials;
  store.credentials = await api("/api/credentials");
  emit();
  return store.credentials;
}

let visibilityBound = false;

export function startPolling(interval = 5000) {
  stopPolling();
  store.timer = window.setInterval(() => {
    if (document.hidden) return;
    refresh({ silent: true }).catch(() => {});
  }, interval);

  if (!visibilityBound) {
    visibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refresh({ silent: true }).catch(() => {});
    });
  }
}

export function stopPolling() {
  if (store.timer) {
    window.clearInterval(store.timer);
    store.timer = null;
  }
}
