/* MacGuard — contrôleur de la nouvelle interface. */

import {
  $, $$, icon, api, humanError, toast, setBusy, confirmDialog, promptDialog,
  haptic, formatDateTime, formatTime, ago, remaining, toLocalInput,
  validateMac, formatMac, closeOnBackdrop,
} from "./core.js";
import { store, refresh, loadEvents, startPolling, stopPolling, subscribe } from "./store.js";
import { renderView, viewMeta, VIEWS } from "./views.js";

const VIEW_NAMES = Object.keys(VIEWS);
const THEMES = ["auto", "light", "dark"];
const PRESERVE_INPUTS = ["limit-input", "threshold-input", "discovery-duration"];

const viewEl = $("#view");
const appEl = $("#app");
const loginScreen = $("#login-screen");
const splash = $("#splash");

let currentView = "tableau-de-bord";
let lastSignature = "";
let lastSsid = "";
let credentialsTimer = null;
let installPrompt = null;
let expirationEditing = null;
let discoveryDeadlineMs = 0;
let discoveryTimer = null;

/* ------------------------------------------------------------------ icônes */

function hydrateIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach((node) => {
    const name = node.dataset.icon;
    node.removeAttribute("data-icon");
    node.innerHTML = icon(name);
  });
}

/* ------------------------------------------------------------------ thème */

function currentTheme() {
  const theme = document.documentElement.dataset.theme;
  return THEMES.includes(theme) ? theme : "auto";
}

function applyTheme(theme, { persist = true } = {}) {
  const value = THEMES.includes(theme) ? theme : "auto";
  document.documentElement.dataset.theme = value;
  if (persist) {
    try { localStorage.setItem("macguard-theme", value); } catch { /* stockage ignoré */ }
  }
  const button = $("#theme-toggle");
  if (button) {
    button.innerHTML = icon(value === "light" ? "sun" : "moon");
    const label = value === "light" ? "Thème clair" : value === "dark" ? "Thème sombre" : "Thème automatique";
    button.setAttribute("aria-label", `${label} — changer`);
    button.title = `${label} — changer`;
  }
}

function cycleTheme() {
  const order = ["auto", "light", "dark"];
  const next = order[(order.indexOf(currentTheme()) + 1) % order.length];
  applyTheme(next);
  haptic("light");
  if (currentView === "parametres") paint();
}

function initTheme() {
  let stored = "";
  try { stored = localStorage.getItem("macguard-theme") || ""; } catch { stored = ""; }
  applyTheme(THEMES.includes(stored) ? stored : "auto", { persist: false });
}

/* ------------------------------------------------------------------ erreurs */

function ssidText(ssid) {
  const found = (store.data?.router?.ssids || []).find((item) => item.internal === ssid);
  if (!found) return ssid || "Réseau inconnu";
  const band = String(found.band || "");
  const bandText = band.includes("2.4") ? "2,4 GHz" : band.includes("5") ? "5 GHz" : band;
  return bandText ? `${found.name || ssid} · ${bandText}` : found.name || ssid;
}

/* ------------------------------------------------------------------ signature & rendu */

function stateSignature(data) {
  if (!data) return "";
  const copy = {
    ...data,
    server_time: "",
    monitor: data.monitor ? { ...data.monitor, last_run: 0 } : null,
    discovery: data.discovery ? { active: Boolean(data.discovery.active) } : null,
  };
  return JSON.stringify(copy);
}

function syncInstallButton() {
  const button = $("#install-btn");
  const hint = $("#install-hint");
  if (!button) return;
  const available = Boolean(installPrompt);
  button.hidden = !available;
  if (hint) hint.hidden = available;
}

/* ------------------------------------------------------------------ rendu */

function paint({ scrollTop = false, focusId = null } = {}) {
  if (!store.data) return;
  const active = document.activeElement;
  const id = focusId || (active && active.id && viewEl.contains(active) ? active.id : null);
  const caret = active && "selectionStart" in active && typeof active.selectionStart === "number"
    ? { start: active.selectionStart, end: active.selectionEnd }
    : null;
  const scrollY = window.scrollY;

  // Conserve les champs de saisie modifiés par l'utilisateur pendant les rafraîchissements.
  const preserved = {};
  for (const inputId of PRESERVE_INPUTS) {
    const el = document.getElementById(inputId);
    if (el && (el === active || el.dataset.dirty === "1")) {
      preserved[inputId] = { value: el.value, dirty: el.dataset.dirty || "0" };
    }
  }

  viewEl.innerHTML = renderView(currentView, store.data);

  for (const [inputId, info] of Object.entries(preserved)) {
    const el = document.getElementById(inputId);
    if (el) {
      el.value = info.value;
      el.dataset.dirty = info.dirty;
    }
  }

  syncInstallButton();
  updateDiscoveryCountdown();

  if (id) {
    const node = document.getElementById(id);
    if (node) {
      node.focus({ preventScroll: true });
      if (caret && typeof node.setSelectionRange === "function") {
        try { node.setSelectionRange(caret.start, caret.end); } catch { /* champ non texte */ }
      }
    }
  }

  window.scrollTo(0, scrollTop ? 0 : scrollY);
}

function updateDiscoveryCountdown() {
  const discovery = store.data?.discovery || {};
  const banner = $("#discovery-banner");
  const bannerText = $("#discovery-banner-text");
  const viewText = $("#discovery-countdown");

  if (!discovery.active) {
    discoveryDeadlineMs = 0;
    if (banner) banner.hidden = true;
    if (discoveryTimer) {
      window.clearInterval(discoveryTimer);
      discoveryTimer = null;
    }
    return;
  }

  const secs = Math.max(0, Math.ceil((discoveryDeadlineMs - Date.now()) / 1000));
  const msg = secs > 0
    ? `Wi-Fi ouvert pour connecter un appareil — ${secs} seconde${secs > 1 ? "s" : ""} restante${secs > 1 ? "s" : ""}.`
    : "Fermeture du Wi-Fi en cours…";

  if (banner) banner.hidden = false;
  if (bannerText) bannerText.textContent = msg;
  if (viewText) viewText.textContent = msg;

  if (secs === 0 && !store.inFlight) {
    refresh({ silent: true }).catch(() => {});
  }
}

function syncDiscoveryTimer(discovery) {
  if (!discovery || !discovery.active) {
    updateDiscoveryCountdown();
    return;
  }
  discoveryDeadlineMs = Date.now() + Number(discovery.remaining || 0) * 1000;
  updateDiscoveryCountdown();
  if (!discoveryTimer) {
    discoveryTimer = window.setInterval(updateDiscoveryCountdown, 1000);
  }
}

function renderChrome() {
  const data = store.data || {};
  const router = data.router || {};

  const chip = $("#conn-chip");
  if (chip) {
    const tone = router.connected ? "ok" : router.error ? "err" : "warn";
    chip.className = `chip ${tone}`;
    $("#conn-text").textContent = router.connected ? "Box connectée" : router.error ? "Box injoignable" : "Connexion…";
  }

  const side = $("#side-router");
  if (side) {
    side.classList.toggle("ok", router.connected === true);
    side.classList.toggle("off", router.connected !== true);
    $("#side-router-text").textContent = router.connected
      ? "Connectée"
      : router.error ? "Hors ligne" : "Connexion…";
  }

  const banner = $("#banner");
  if (banner) {
    banner.hidden = !router.error;
    if (router.error) $("#banner-text").textContent = router.error;
  }

  const tether = data.tethering || {};
  const tetherBanner = $("#tether-banner");
  if (tetherBanner) {
    tetherBanner.hidden = tether.active !== true;
    if (tether.active) {
      $("#tether-text").textContent = tether.detail
        || `${tether.name || tether.mac || "Un appareil"} consomme beaucoup de données.`;
    }
  }

  const monitor = data.monitor || {};
  const footer = $("#footer-status");
  if (footer) {
    footer.textContent = monitor.enabled
      ? monitor.last_run
        ? `Surveillance active · dernier passage ${ago(monitor.last_run)}`
        : "Surveillance active"
      : monitor.last_error ? `Surveillance en erreur · ${monitor.last_error}` : "Surveillance suspendue";
  }

  const sideTime = $("#side-time");
  if (sideTime) {
    sideTime.textContent = data.server_time ? formatTime(data.server_time) : formatTime(new Date());
  }

  syncDiscoveryTimer(data.discovery);
}

function setView(view, { scrollTop = true } = {}) {
  currentView = VIEW_NAMES.includes(view) ? view : "tableau-de-bord";

  $$(".nav-link, .bottom-link[data-view]").forEach((link) => {
    const active = link.dataset.view === currentView;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  const meta = viewMeta(currentView);
  $("#page-title").textContent = meta.title;
  $("#page-sub").textContent = meta.subtitle;
  document.title = `${meta.title} · MacGuard`;

  renderChrome();
  paint({ scrollTop });

  if (currentView === "historique") {
    loadEvents({ force: false }).then(() => paint()).catch(() => {});
  }
}

function parseRoute() {
  let raw = "";
  try { raw = decodeURIComponent(location.hash.replace(/^#\/?/, "")).trim(); } catch { raw = ""; }
  return VIEW_NAMES.includes(raw) ? raw : "tableau-de-bord";
}

/* ------------------------------------------------------------------ sessions */

function setLoginError(message) {
  const box = $("#login-error");
  if (!box) return;
  box.textContent = message || "";
  box.hidden = !message;
}

function showLogin(message = "") {
  stopPolling();
  syncDiscoveryTimer(null);
  appEl.hidden = true;
  loginScreen.hidden = false;
  splash.hidden = true;
  document.body.classList.remove("nav-open");
  $("#nav-toggle")?.setAttribute("aria-expanded", "false");
  hideCredentials();
  setLoginError(message);
  window.setTimeout(() => $("#login-password")?.focus(), 60);
}

function showApp() {
  splash.hidden = true;
  loginScreen.hidden = true;
  appEl.hidden = false;
  lastSignature = "";
  renderChrome();
  setView(parseRoute(), { scrollTop: true });
  startPolling();
  if (!location.hash) {
    try { history.replaceState(null, "", "#/tableau-de-bord"); } catch { /* ignoré */ }
  }
}

/* ------------------------------------------------------------------ actions */

function ssidOptions() {
  const enabled = (store.data?.router?.ssids || []).filter((item) => item.enabled !== false);
  if (enabled.length) {
    return enabled.map((item) => ({
      value: item.internal,
      label: item.band ? `${item.name || item.internal} · ${ssidText(item.internal).split(" · ").pop()}` : item.name || item.internal,
    }));
  }
  const known = new Set();
  for (const device of [...(store.data?.authorized || []), ...(store.data?.pending || [])]) {
    if (device.ssid) known.add(device.ssid);
  }
  return [...known].map((ssid) => ({ value: ssid, label: ssidText(ssid) }));
}

function setAddError(message) {
  const box = $("#add-error");
  if (!box) return;
  box.textContent = message || "";
  box.hidden = !message;
}

function updateMacFeedback() {
  const input = $("#add-mac");
  const feedback = $("#mac-feedback");
  if (!input || !feedback) return;
  const value = input.value.trim();
  if (!value) {
    feedback.textContent = "";
    feedback.className = "hint";
    input.removeAttribute("aria-invalid");
    return;
  }
  const result = validateMac(value);
  feedback.textContent = result.valid ? "Adresse MAC valide." : result.message;
  feedback.className = result.valid ? "hint" : "hint form-error";
  if (result.valid) input.removeAttribute("aria-invalid");
  else input.setAttribute("aria-invalid", "true");
}

function openAdd() {
  if (!store.data) {
    toast("Les données ne sont pas encore chargées. Réessayez dans un instant.", "warning");
    return;
  }
  const form = $("#add-form");
  form.reset();
  setAddError("");
  const select = $("#add-ssid");
  const options = ssidOptions();
  select.innerHTML = options.length
    ? options.map((option) => `<option value="${escapeAttr(option.value)}">${escapeAttr(option.label)}</option>`).join("")
    : '<option value="">Aucun réseau disponible</option>';
  if (lastSsid && options.some((option) => option.value === lastSsid)) select.value = lastSsid;

  const feedback = $("#mac-feedback");
  feedback.textContent = "";
  feedback.className = "hint";
  $("#add-mac").removeAttribute("aria-invalid");

  $("#dlg-add").showModal();
  window.setTimeout(() => $("#add-name").focus(), 60);
}

/* Les valeurs insérées dans le dialogue viennent de la box : on les échappe. */
function escapeAttr(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function setExpError(message) {
  const box = $("#exp-error");
  if (!box) return;
  box.textContent = message || "";
  box.hidden = !message;
}

function defaultExpiry() {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return toLocalInput(date);
}

function applyExpirationPreset(preset) {
  const now = new Date();
  if (preset === "tonight") {
    const target = new Date(now);
    target.setHours(22, 0, 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
    $("#exp-date").value = toLocalInput(target);
  } else {
    const hours = Number.parseInt(preset, 10);
    if (Number.isFinite(hours) && hours > 0) {
      const target = new Date(now.getTime() + hours * 3600 * 1000);
      $("#exp-date").value = toLocalInput(target);
    }
  }
  setExpError("");
}

function openExpiration(item) {
  if (!store.data) {
    toast("Les données ne sont pas encore chargées. Réessayez dans un instant.", "warning");
    return;
  }
  const expiration = (store.data.expirations || []).find(
    (entry) => entry.mac === item.mac && entry.ssid === item.ssid,
  );

  expirationEditing = { mac: item.mac, ssid: item.ssid, name: item.name || "" };
  $("#exp-title").textContent = expiration ? "Modifier la fin d'accès" : "Programmer une fin d'accès";
  $("#exp-device").textContent = `${item.name || item.mac} · ${item.mac} · ${ssidText(item.ssid)}`;

  const input = $("#exp-date");
  input.value = expiration ? toLocalInput(new Date(expiration.expires_at)) : defaultExpiry();
  input.min = toLocalInput(new Date());
  $("#exp-delete").hidden = !expiration;

  const info = $("#exp-info");
  if (expiration) {
    info.hidden = false;
    info.textContent = `Fin prévue le ${formatDateTime(expiration.expires_at)} (${
      expiration.expired ? "déjà atteinte" : `dans ${remaining(expiration.remaining_seconds)}`
    }).`;
  } else {
    info.hidden = true;
    info.textContent = "";
  }
  setExpError("");

  $("#dlg-exp").showModal();
  window.setTimeout(() => input.focus(), 60);
}

async function allowDevice(button, mac, ssid, name) {
  setBusy(button, true, "Ajout…");
  try {
    const result = await api("/api/authorize", { mac, ssid, name: name || "" });
    toast(result.status === "already_allowed" ? "Cet appareil était déjà autorisé." : "Appareil ajouté.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function startForfait(button, mac, ssid, name) {
  const confirmed = await confirmDialog({
    title: "Activer un forfait de connexion ?",
    message: `Le forfait « ${(86400 / 3600).toFixed(0)} h de connexion valable ${(172800 / 3600).toFixed(0)} h » va être appliqué à ${name || mac}. Le temps de connexion n'accumule que pendant que l'appareil est connecté, et est valable 48 h après l'activation.`,
    confirmText: "Activer le forfait",
    tone: "success",
    iconName: "clock",
  });
  if (!confirmed) return;

  setBusy(button, true, "Activation…");
  try {
    await api("/api/forfait", { mac, ssid, budget_seconds: 86400, valid_seconds: 172800 });
    toast("Forfait activé : 24 h de connexion valable 48 h.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function denyDevice(button, mac, ssid, name) {
  const confirmed = await confirmDialog({
    title: "Refuser cet appareil ?",
    message: `${name || mac} ne pourra pas se connecter au Wi-Fi tant que vous ne l'autoriserez pas.`,
    confirmText: "Refuser",
    tone: "danger",
    iconName: "ban",
  });
  if (!confirmed) return;

  setBusy(button, true, "Refus…");
  try {
    await api("/api/deny", { mac, ssid });
    toast("Appareil refusé.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function blockDevice(button, mac, ssid, name) {
  const confirmed = await confirmDialog({
    title: "Bloquer cet appareil ?",
    message: `${name || mac} sera retiré des appareils autorisés et ne pourra plus se connecter au Wi-Fi.`,
    confirmText: "Bloquer",
    tone: "danger",
    iconName: "ban",
  });
  if (!confirmed) return;

  setBusy(button, true, "Blocage…");
  try {
    await api("/api/block", { mac, ssid });
    toast("Appareil bloqué.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function removeDevice(button, mac, ssid, name) {
  const confirmed = await confirmDialog({
    title: "Retirer cet appareil ?",
    message: `${name || mac} ne sera plus autorisé à se connecter. Vous pourrez le réautoriser plus tard.`,
    confirmText: "Retirer",
    tone: "danger",
    iconName: "trash",
  });
  if (!confirmed) return;

  setBusy(button, true, "Retrait…");
  try {
    await api("/api/remove", { mac, ssid });
    toast("Appareil retiré.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function renameDevice(button, mac, ssid, name) {
  const value = await promptDialog({
    title: "Renommer l'appareil",
    message: "Choisissez un nom simple pour reconnaître cet appareil.",
    value: name || "",
    placeholder: "Ex. Téléphone de Kofi",
    confirmText: "Enregistrer",
  });
  if (value === null) return;

  setBusy(button, true, "Enregistrement…");
  try {
    await api("/api/rename", { mac, ssid, name: String(value).trim().slice(0, 32) });
    toast("Nom mis à jour.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function toggleFilter(button) {
  const enabled = store.data?.router?.filter?.enabled === true;
  if (enabled) {
    const confirmed = await confirmDialog({
      title: "Désactiver le filtrage ?",
      message: "Tous les appareils pourront se connecter au Wi-Fi, même ceux que vous n'avez pas autorisés.",
      confirmText: "Désactiver",
      tone: "danger",
      iconName: "alert-triangle",
    });
    if (!confirmed) return;
  }

  setBusy(button, true, enabled ? "Désactivation…" : "Activation…");
  try {
    await api("/api/filter", { action: enabled ? "disable" : "enable" });
    toast(enabled ? "Filtrage désactivé." : "Filtrage activé.", enabled ? "warning" : "success");
    haptic(enabled ? "warning" : "success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function togglePolicy(button) {
  const current = store.data?.router?.filter?.policy || "";
  const target = current === "whitelist" ? "blacklist" : "whitelist";
  const toBlacklist = target === "blacklist";

  const confirmed = await confirmDialog({
    title: toBlacklist ? "Passer en liste noire ?" : "Passer en liste blanche ?",
    message: toBlacklist
      ? "La box bloquera les appareils de la liste noire et autorisera les autres. La liste blanche est le mode recommandé."
      : "La box n'autorisera que les appareils de la liste blanche. C'est le mode recommandé.",
    confirmText: "Changer",
    tone: toBlacklist ? "danger" : "primary",
    iconName: "list-filter",
  });
  if (!confirmed) return;

  setBusy(button, true, "Changement…");
  try {
    await api("/api/filter", { action: target });
    toast(toBlacklist ? "La box utilise maintenant la liste noire." : "La box utilise maintenant la liste blanche.", toBlacklist ? "warning" : "success");
    haptic(toBlacklist ? "warning" : "success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function startDiscovery(button) {
  const input = $("#discovery-duration");
  const duration = Math.max(10, Math.min(600, Number.parseInt(input?.value || "90", 10) || 90));
  if (input) {
    input.value = String(duration);
    delete input.dataset.dirty;
  }

  const confirmed = await confirmDialog({
    title: "Connecter un nouvel appareil ?",
    message: `Pendant ${duration} secondes, la box acceptera tous les appareils du réseau, même ceux que vous n'avez pas autorisés. Le filtrage sera rétabli automatiquement.`,
    confirmText: "Ouvrir le Wi-Fi",
    tone: "danger",
    iconName: "wifi",
  });
  if (!confirmed) return;

  setBusy(button, true, "Ouverture…");
  try {
    await api("/api/discovery", { action: "start", duration });
    toast(`Wi-Fi ouvert pendant ${duration} secondes. Connectez maintenant l'appareil.`, "warning");
    haptic("warning");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function stopDiscovery(button) {
  setBusy(button, true, "Fermeture…");
  try {
    await api("/api/discovery", { action: "stop" });
    toast("Wi-Fi refermé, filtrage réactivé.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function saveLimit(button) {
  const field = $("#limit-input");
  const value = Number.parseInt(field?.value || "", 10);
  if (!Number.isFinite(value) || value < 1 || value > 64) {
    toast("Choisissez une limite entre 1 et 64.", "error");
    field?.focus();
    return;
  }

  setBusy(button, true, "Enregistrement…");
  try {
    await api("/api/limit", { limit: value });
    if (field) delete field.dataset.dirty;
    toast(`Limite fixée à ${value} appareil${value > 1 ? "s" : ""}.`, "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function saveThreshold(button) {
  const field = $("#threshold-input");
  const value = Number.parseInt(field?.value || "", 10);
  if (!Number.isFinite(value) || value < 1 || value > 10000) {
    toast("Choisissez un seuil entre 1 et 10000 Mo.", "error");
    field?.focus();
    return;
  }

  setBusy(button, true, "Enregistrement…");
  try {
    await api("/api/heavy-usage-threshold", { threshold_mb: value });
    if (field) delete field.dataset.dirty;
    toast(`Seuil d'alerte fixé à ${value} Mo.`, "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function routerLogin(button) {
  setBusy(button, true, "Connexion…");
  try {
    await api("/api/router/login", {});
    toast("Connexion à la box rétablie.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function routerLogout(button) {
  const confirmed = await confirmDialog({
    title: "Déconnecter la box ?",
    message: "La surveillance sera suspendue et MacGuard ne pourra plus lire ni modifier les appareils jusqu'à la prochaine connexion.",
    confirmText: "Déconnecter",
    tone: "danger",
    iconName: "logout",
  });
  if (!confirmed) return;

  setBusy(button, true, "Déconnexion…");
  try {
    await api("/api/router/logout", {});
    toast("Box déconnectée. Surveillance en pause.", "warning");
    haptic("warning");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function logout(button) {
  setBusy(button, true, "Déconnexion…");
  try {
    await api("/api/logout", {});
  } catch {
    /* On ferme la session locale même si le serveur ne répond pas. */
  } finally {
    setBusy(button, false);
  }
  showLogin();
  toast("Vous êtes déconnecté.", "info");
}

/* ------------------------------------------------------------------ secrets */

function hideCredentials() {
  const box = $("#credentials-box");
  const button = document.querySelector('[data-action="reveal-credentials"]');
  if (box) {
    box.hidden = true;
    box.textContent = "";
  }
  if (button) {
    button.setAttribute("aria-expanded", "false");
    button.innerHTML = `${icon("key")}<span>Afficher les mots de passe</span>`;
  }
  if (credentialsTimer) {
    window.clearTimeout(credentialsTimer);
    credentialsTimer = null;
  }
}

async function revealCredentials(button) {
  const box = $("#credentials-box");
  if (!box) return;

  if (!box.hidden) {
    hideCredentials();
    return;
  }

  setBusy(button, true, "Chargement…");
  try {
    const credentials = await api("/api/credentials");
    const lines = [
      credentials.web_password_hidden
        ? "Mot de passe MacGuard : masqué (interface joignable depuis le réseau)"
        : `Mot de passe MacGuard : ${credentials.web_password || "(non défini)"}`,
      `Utilisateur de la box : ${credentials.router_username || "(non défini)"}`,
      credentials.router_password_hidden
        ? "Mot de passe de la box : masqué (interface joignable depuis le réseau)"
        : `Mot de passe de la box : ${credentials.router_password || "(non défini)"}`,
    ];
    box.textContent = lines.join("\n");
    box.hidden = false;
    button.setAttribute("aria-expanded", "true");
    button.innerHTML = `${icon("eye-off")}<span>Masquer les mots de passe</span>`;
    toast("Mots de passe affichés pendant 30 secondes.", "warning");
    haptic("warning");

    if (credentialsTimer) window.clearTimeout(credentialsTimer);
    credentialsTimer = window.setTimeout(hideCredentials, 30000);
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
    if (!box.hidden) {
      button.setAttribute("aria-expanded", "true");
      button.innerHTML = `${icon("eye-off")}<span>Masquer les mots de passe</span>`;
    }
  }
}

/* ------------------------------------------------------------------ rapport */

function buildReport() {
  const data = store.data || {};
  const router = data.router || {};
  const monitor = data.monitor || {};
  const capture = data.capture || {};
  const lines = [
    "MacGuard — rapport de diagnostic",
    `Date : ${new Date().toLocaleString("fr-FR")}`,
    `Serveur : ${location.host} (${location.protocol.replace(":", "")})`,
    `Page : ${location.href}`,
    `Version : 1.4`,
    `Heure serveur : ${data.server_time || "—"}`,
    "",
    `Box : ${router.connected ? "connectée" : "non connectée"}`,
    `Session : ${router.session || "—"}`,
    `Filtrage : ${router.filter?.enabled ? "actif" : "inactif"} (${router.filter?.policy || "politique inconnue"})`,
    `Réseaux lus : ${(router.ssids || []).length}`,
    `Dernière erreur box : ${router.error || "aucune"}`,
    "",
    `Surveillance : ${monitor.enabled ? "active" : "suspendue"} (${monitor.interval || 15} s)`,
    `Dernier passage : ${monitor.last_run || "—"}`,
    `Dernière erreur surveillance : ${monitor.last_error || "aucune"}`,
    `Source du trafic : ${data.traffic_source || "—"}`,
    `Appareils en base : ${(data.devices || []).length}`,
    `Autorisés : ${(data.authorized || []).length}`,
    `En attente : ${(data.pending || []).length}`,
    `Fins d'accès : ${(data.expirations || []).length}`,
    "",
    `Capture locale : ${capture.running ? "active" : "inactive"}`,
    `Détail capture : ${JSON.stringify(capture)}`,
    "",
    `Navigateur : ${navigator.userAgent}`,
  ];
  return lines.join("\n");
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    try { return document.execCommand("copy"); } catch { return false; } finally { area.remove(); }
  }
}

/* ------------------------------------------------------------------ chrome */

function openNav() {
  document.body.classList.add("nav-open");
  $("#nav-toggle")?.setAttribute("aria-expanded", "true");
}

function closeNav() {
  document.body.classList.remove("nav-open");
  $("#nav-toggle")?.setAttribute("aria-expanded", "false");
}

function bindChrome() {
  $("#nav-toggle")?.addEventListener("click", () => {
    haptic("light");
    if (document.body.classList.contains("nav-open")) closeNav();
    else openNav();
  });
  $("#nav-backdrop")?.addEventListener("click", closeNav);
  $("#bottom-menu-btn")?.addEventListener("click", () => {
    haptic("light");
    if (document.body.classList.contains("nav-open")) closeNav();
    else openNav();
  });

  document.addEventListener("click", (event) => {
    const clickedMenu = event.target.closest("details.action-menu");
    $$("details.action-menu[open]").forEach((menu) => {
      if (menu !== clickedMenu || event.target.closest(".menu-item")) {
        menu.open = false;
      }
    });
  });

  $$(".nav-link").forEach((link) => link.addEventListener("click", closeNav));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeNav();
  });

  $("#theme-toggle")?.addEventListener("click", cycleTheme);

  $("#btn-refresh")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.classList.add("is-spinning");
    button.disabled = true;
    try {
      await refresh();
      toast("Données actualisées.", "success", { duration: 2200 });
    } catch (error) {
      if (!error.auth) toast(humanError(error.message), "error");
    } finally {
      button.classList.remove("is-spinning");
      button.disabled = false;
    }
  });

  $("#btn-add")?.addEventListener("click", () => {
    haptic("light");
    openAdd();
  });

  $("#banner-retry")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, "Réessai…");
    try {
      await refresh();
      toast("Connexion rétablie.", "success");
    } catch (error) {
      if (!error.auth) toast(humanError(error.message), "error");
    } finally {
      setBusy(button, false);
    }
  });

  $("#btn-logout-side")?.addEventListener("click", (event) => logout(event.currentTarget));

  $("#toggle-password")?.addEventListener("click", () => {
    const input = $("#login-password");
    const button = $("#toggle-password");
    const visible = input.type === "text";
    input.type = visible ? "password" : "text";
    button.innerHTML = icon(visible ? "eye" : "eye-off");
    button.setAttribute("aria-label", visible ? "Afficher le mot de passe" : "Masquer le mot de passe");
    button.title = visible ? "Afficher le mot de passe" : "Masquer le mot de passe";
    input.focus();
  });

  $("#login-password")?.addEventListener("input", () => setLoginError(""));

  $("#login-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("#login-password");
    const password = input.value;
    if (!password) {
      setLoginError("Saisissez le mot de passe de l'interface.");
      input.focus();
      return;
    }

    setLoginError("");
    const button = $("#login-submit");
    setBusy(button, true, "Connexion…");
    haptic("light");
    try {
      await api("/api/login", { password }, { authRedirect: false });
      input.value = "";
      await refresh();
      showApp();
      toast("Bienvenue sur MacGuard.", "success", { duration: 2500 });
      haptic("success");
    } catch (error) {
      setLoginError(humanError(error.message));
      input.focus();
      haptic("error");
    } finally {
      setBusy(button, false);
    }
  });

  /* Recherche et champs de saisie préservés lors des rafraîchissements. */
  document.addEventListener("input", (event) => {
    const preserved = event.target.closest("#limit-input, #threshold-input, #discovery-duration");
    if (preserved) {
      preserved.dataset.dirty = "1";
      return;
    }
    const input = event.target.closest("[data-search]");
    if (!input) return;
    const view = input.dataset.search;
    if (!store.ui[view]) return;
    store.ui[view].q = input.value;
    paint({ focusId: input.id });
  });

  /* Formulaire d'ajout. */
  $("#add-mac")?.addEventListener("input", (event) => {
    setAddError("");
    const input = event.target;
    input.value = input.value.toUpperCase();
    updateMacFeedback();
  });
  $("#add-mac")?.addEventListener("blur", () => {
    const input = $("#add-mac");
    const raw = input.value.trim();
    const digits = raw.replace(/[^0-9a-fA-F]/g, "");
    const result = validateMac(raw);
    if (result.valid) input.value = result.mac;
    else if (digits.length > 0 && digits.length <= 12 && /^[0-9a-fA-F:\-\s]+$/.test(raw)) input.value = formatMac(raw);
    updateMacFeedback();
  });
  $("#add-name")?.addEventListener("input", () => setAddError(""));
  $("#add-ssid")?.addEventListener("change", () => setAddError(""));
  $("#add-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    setAddError("");

    const macResult = validateMac($("#add-mac").value);
    if (!macResult.valid) {
      setAddError(macResult.message);
      $("#add-mac").focus();
      haptic("error");
      return;
    }
    const ssid = $("#add-ssid").value;
    if (!ssid) {
      setAddError("Choisissez un réseau Wi-Fi.");
      $("#add-ssid").focus();
      haptic("error");
      return;
    }

    const name = $("#add-name").value.trim().slice(0, 32);
    const button = $("#add-submit");
    lastSsid = ssid;
    setBusy(button, true, "Ajout…");
    haptic("light");
    try {
      const result = await api("/api/authorize", { mac: macResult.mac, ssid, name });
      $("#dlg-add").close();
      toast(result.status === "already_allowed" ? "Cet appareil était déjà autorisé." : "Appareil ajouté.", "success");
      haptic("success");
      await refresh({ silent: true });
    } catch (error) {
      if (error.auth) return;
      setAddError(humanError(error.message));
      toast(`Impossible d'ajouter l'appareil : ${humanError(error.message)}`, "error");
      haptic("error");
    } finally {
      setBusy(button, false);
    }
  });
  $("#dlg-add")?.addEventListener("close", () => {
    setAddError("");
  });

  /* Fin d'accès. */
  $("#exp-date")?.addEventListener("input", () => setExpError(""));
  $("#exp-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!expirationEditing) return;

    const value = $("#exp-date").value;
    if (!value) {
      setExpError("Renseignez la date et l'heure de fin.");
      haptic("error");
      return;
    }
    const moment = new Date(value);
    if (Number.isNaN(moment.getTime())) {
      setExpError("Date ou heure invalide.");
      haptic("error");
      return;
    }
    if (moment.getTime() <= Date.now()) {
      setExpError("La date de fin doit être dans le futur.");
      haptic("error");
      return;
    }

    const button = $("#exp-save");
    setBusy(button, true, "Enregistrement…");
    haptic("light");
    try {
      await api("/api/expiration", {
        mac: expirationEditing.mac,
        ssid: expirationEditing.ssid,
        expires_at: value,
      });
      $("#dlg-exp").close();
      toast("Fin d'accès programmée.", "success");
      haptic("success");
      await refresh({ silent: true });
    } catch (error) {
      if (!error.auth) {
        setExpError(humanError(error.message));
        haptic("error");
      }
    } finally {
      setBusy(button, false);
    }
  });
  $("#exp-delete")?.addEventListener("click", async (event) => {
    if (!expirationEditing) return;
    const confirmed = await confirmDialog({
      title: "Supprimer cette fin d'accès ?",
      message: "L'appareil restera autorisé en permanence (tant que vous ne le bloquez pas).",
      confirmText: "Supprimer",
      tone: "danger",
      iconName: "trash",
    });
    if (!confirmed) return;

    const button = event.currentTarget;
    setBusy(button, true, "Suppression…");
    try {
      await api("/api/expiration/delete", { mac: expirationEditing.mac, ssid: expirationEditing.ssid });
      $("#dlg-exp").close();
      toast("Fin d'accès supprimée.", "success");
      haptic("success");
      await refresh({ silent: true });
    } catch (error) {
      if (!error.auth) {
        setExpError(humanError(error.message));
        toast(humanError(error.message), "error");
        haptic("error");
      }
    } finally {
      setBusy(button, false);
    }
  });
  $("#dlg-exp")?.addEventListener("close", () => {
    expirationEditing = null;
    setExpError("");
  });

  /* Boutons de fermeture des dialogues. */
  document.addEventListener("click", (event) => {
    const closer = event.target.closest("[data-close]");
    if (!closer) return;
    const dialog = document.getElementById(closer.dataset.close);
    if (dialog && typeof dialog.close === "function") dialog.close("cancel");
  });

  /* Actions génériques. */
  document.addEventListener("click", async (event) => {
    const presetBtn = event.target.closest("[data-exp-preset]");
    if (presetBtn) {
      applyExpirationPreset(presetBtn.dataset.expPreset);
      haptic("light");
      return;
    }

    const authTab = event.target.closest("[data-auth-tab]");
    if (authTab) {
      store.ui.autorises.tab = authTab.dataset.authTab;
      haptic("light");
      paint();
      return;
    }

    const themeButton = event.target.closest("[data-theme-choice]");
    if (themeButton) {
      applyTheme(themeButton.dataset.themeChoice);
      if (currentView === "parametres") paint();
      return;
    }

    const filterButton = event.target.closest("[data-event-action]");
    if (filterButton) {
      store.ui.historique.action = filterButton.dataset.eventAction;
      paint();
      return;
    }

    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    const { action, mac, ssid, name, view } = button.dataset;

    haptic("light");
    switch (action) {
      case "copy-mac":
        if (mac) {
          const ok = await copyText(mac);
          toast(ok ? `Adresse MAC copiée : ${mac}` : "Copie impossible.", ok ? "success" : "error", { duration: 2200 });
        }
        break;
      case "open-add":
        openAdd();
        break;
      case "allow":
      case "restore":
        if (mac && ssid) allowDevice(button, mac, ssid, name);
        break;
      case "deny":
        if (mac && ssid) denyDevice(button, mac, ssid, name);
        break;
      case "block":
        if (mac && ssid) blockDevice(button, mac, ssid, name);
        break;
      case "remove":
        if (mac && ssid) removeDevice(button, mac, ssid, name);
        break;
      case "rename":
        if (mac && ssid) renameDevice(button, mac, ssid, name);
        break;
      case "expiration":
        if (mac && ssid) openExpiration({ mac, ssid, name });
        break;
      case "forfait":
        if (mac && ssid) startForfait(button, mac, ssid, name);
        break;
      case "expiration-delete":
        if (mac && ssid) deleteExpirationQuick(button, mac, ssid, name);
        break;
      case "clear-search":
        if (view && store.ui[view]) {
          store.ui[view].q = "";
          paint({ focusId: `search-${view}` });
        }
        break;
      case "refresh":
        await manualRefresh(button);
        break;
      case "reload-events":
        await reloadEvents(button);
        break;
      case "toggle-filter":
        await toggleFilter(button);
        break;
      case "toggle-policy":
        await togglePolicy(button);
        break;
      case "discovery-start":
        await startDiscovery(button);
        break;
      case "discovery-stop":
        await stopDiscovery(button);
        break;
      case "save-limit":
        await saveLimit(button);
        break;
      case "save-threshold":
        await saveThreshold(button);
        break;
      case "router-login":
        await routerLogin(button);
        break;
      case "router-logout":
        await routerLogout(button);
        break;
      case "logout":
        await logout(button);
        break;
      case "reveal-credentials":
        await revealCredentials(button);
        break;
      case "copy-report":
        await copyReport(button);
        break;
      case "install":
        await promptInstall(button);
        break;
      default:
        break;
    }
  });
}

async function manualRefresh(button) {
  setBusy(button, true, "Actualisation…");
  try {
    await refresh();
    toast("Données actualisées.", "success", { duration: 2200 });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
  } finally {
    setBusy(button, false);
  }
}

async function reloadEvents(button) {
  setBusy(button, true, "Chargement…");
  try {
    await loadEvents({ force: true });
    paint({ scrollTop: false });
    toast("Journal rechargé.", "success", { duration: 2200 });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
  } finally {
    setBusy(button, false);
  }
}

async function deleteExpirationQuick(button, mac, ssid, name) {
  const confirmed = await confirmDialog({
    title: "Supprimer cette fin d'accès ?",
    message: `L'appareil ${name || mac} restera autorisé en permanence (tant que vous ne le bloquez pas).`,
    confirmText: "Supprimer",
    tone: "danger",
    iconName: "trash",
  });
  if (!confirmed) return;

  setBusy(button, true, "Suppression…");
  try {
    await api("/api/expiration/delete", { mac, ssid });
    toast("Fin d'accès supprimée.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function copyReport(button) {
  const ok = await copyText(buildReport());
  if (ok) {
    toast("Rapport copié dans le presse-papiers.", "success");
    haptic("success");
  } else {
    toast("Impossible de copier le rapport automatiquement.", "error");
    haptic("error");
  }
  if (button) button.blur();
}

async function promptInstall(button) {
  if (!installPrompt) {
    toast("Utilisez le menu du navigateur pour installer MacGuard.", "info");
    return;
  }
  setBusy(button, true, "Installation…");
  try {
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    syncInstallButton();
  } catch {
    toast("L'installation n'est pas disponible. Utilisez le menu du navigateur.", "warning");
  } finally {
    setBusy(button, false);
  }
}

/* ------------------------------------------------------------------ cycle de vie */

function bindLifecycle() {
  window.addEventListener("hashchange", () => {
    const view = parseRoute();
    if (view !== currentView) setView(view);
  });

  window.addEventListener("online", () => {
    if (!appEl.hidden) refresh({ silent: true }).catch(() => {});
  });
  window.addEventListener("offline", () => {
    toast("Vous êtes hors ligne. Vérifiez votre connexion Wi-Fi.", "warning");
  });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    syncInstallButton();
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    syncInstallButton();
    toast("MacGuard a été installé.", "success");
  });

  subscribe(() => {
    if (!store.data) return;
    renderChrome();
    const signature = stateSignature(store.data);
    if (signature === lastSignature) return;
    lastSignature = signature;
    if (!appEl.hidden) {
      paint();
      if (currentView === "historique" && !store.events.length) {
        loadEvents({ force: false }).then(() => paint()).catch(() => {});
      }
    }
  });
}

/* ------------------------------------------------------------------ démarrage */

async function boot() {
  hydrateIcons();
  initTheme();
  bindChrome();
  bindLifecycle();
  closeOnBackdrop();

  store.onAuthLost = () => {
    showLogin("Votre session a expiré. Reconnectez-vous.");
  };

  try {
    await refresh({ silent: true });
  } catch {
    /* L'état est reflété par store.status. */
  }

  if (store.status === "ready" && store.data) {
    showApp();
  } else if (/session/i.test(store.error || "")) {
    showLogin();
  } else {
    showLogin("Impossible de joindre MacGuard. Vérifiez que le serveur est lancé.");
  }
}

boot();
