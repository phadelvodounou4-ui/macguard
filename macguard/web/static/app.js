/* ==========================================================================
   MacGuard — logique de l'interface web
   Les appels API et la logique métier du serveur restent inchangés.
   ========================================================================== */

"use strict";

const {
  $,
  $$,
  escapeHtml,
  normalizeText,
  icon,
  haptic,
  toast,
  setBusy,
  confirmDialog,
  promptDialog,
  validateMac,
  formatMac,
  formatDate,
  formatDateTime,
  formatBytes,
} = window.UI;

const REFRESH_MS = 5000;
const CLOSED_STATUSES = new Set(["blocked", "denied", "removed"]);

const STATUS_INFO = {
  pending: { label: "En attente", badge: "badge-warning", avatar: "avatar-warning", icon: "clock" },
  allowed: { label: "Autorisé", badge: "badge-success", avatar: "avatar-success", icon: "check" },
  expired: { label: "Fin d'accès", badge: "badge-warning", avatar: "avatar-warning", icon: "clock" },
  blocked: { label: "Bloqué", badge: "badge-danger", avatar: "avatar-danger", icon: "ban" },
  denied: { label: "Refusé", badge: "badge-danger", avatar: "avatar-danger", icon: "circle-x" },
  removed: { label: "Retiré", badge: "badge-neutral", avatar: "avatar-neutral", icon: "rotate-ccw" },
};

const ACTION_INFO = {
  detected: { label: "Appareil détecté", icon: "search", variant: "warning" },
  allowed: { label: "Appareil autorisé", icon: "check", variant: "success" },
  denied: { label: "Appareil refusé", icon: "x", variant: "danger" },
  removed: { label: "Appareil retiré", icon: "trash", variant: "danger" },
  blocked: { label: "Appareil bloqué", icon: "ban", variant: "danger" },
  limit_reached: { label: "Limite atteinte", icon: "alert-triangle", variant: "warning" },
  error: { label: "Erreur", icon: "alert-triangle", variant: "danger" },
  info: { label: "Information", icon: "info", variant: "primary" },
  tethering: { label: "Partage de connexion", icon: "zap", variant: "warning" },
};

const state = {
  data: null,
  filter: "all",
  query: "",
  refreshInFlight: false,
  pollTimer: null,
  signatures: {},
  seenPending: new Set(),
  seenTethering: null,
  firstStateLoaded: false,
  credentialsTimer: null,
  installPrompt: null,
  lastSsid: "",
  expirationEditing: null,
};

/* ------------------------------------------------------------------ API */

async function api(path, body, options = {}) {
  const { authRedirect = true } = options;
  const request = {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
  };

  if (body !== undefined) {
    request.headers["Content-Type"] = "application/json";
    request.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, request);
  } catch (_) {
    throw new Error("Impossible de joindre le serveur. Vérifiez que MacGuard est bien lancé.");
  }

  let data = null;
  try {
    data = await response.json();
  } catch (_) {
    data = null;
  }

  if (response.status === 401 && authRedirect) {
    showLogin();
    const error = new Error((data && data.error) || "Session expirée. Reconnectez-vous.");
    error.auth = true;
    throw error;
  }

  if (!response.ok) {
    throw new Error((data && data.error) || `Erreur ${response.status}.`);
  }

  return data || {};
}

function humanError(message) {
  const text = String(message || "").trim();
  if (/injoignable|impossible de joindre|connexion refus|connection|timed out|timeout/i.test(text)) {
    return "Impossible de joindre la box. Vérifiez qu'elle est allumée et connectée.";
  }
  return text || "Une erreur est survenue.";
}

/* ------------------------------------------------------------------ Navigation */

function startPolling() {
  stopPolling();
  state.pollTimer = window.setInterval(() => {
    if (document.visibilityState !== "visible") return;
    if (document.querySelector("dialog[open]")) return;
    refresh({ silent: true }).catch(() => {});
  }, REFRESH_MS);
}

function stopPolling() {
  if (state.pollTimer) {
    window.clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

function showApp() {
  $("splash").hidden = true;
  $("login-screen").hidden = true;
  $("app").hidden = false;
  startPolling();
}

function setLoginError(message) {
  const box = $("login-error");
  if (!box) return;
  box.textContent = message || "";
  box.hidden = !message;
}

function showLogin(message = "") {
  stopPolling();
  $("splash").hidden = true;
  $("app").hidden = true;
  $("login-screen").hidden = false;
  setLoginError(message);
  state.data = null;
  state.signatures = {};
  state.seenPending = new Set();
  state.seenTethering = null;
  state.firstStateLoaded = false;
}

/* ------------------------------------------------------------------ Chargement de l'état */

async function refresh(options = {}) {
  const { silent = false } = options;
  if (state.refreshInFlight) return state.data;

  state.refreshInFlight = true;
  try {
    const data = await api("/api/state");
    state.data = data;
    renderAll(data);
    return data;
  } catch (error) {
    if (error.auth) {
      showLogin();
    } else {
      renderConnectionError(error);
      if (!silent) toast(humanError(error.message), "error");
    }
    throw error;
  } finally {
    state.refreshInFlight = false;
  }
}

function renderAll(data) {
  renderConnection(data);
  renderDashboard(data);
  renderTethering(data);
  renderDevices(data);
  renderSettings(data);
  renderTraffic(data);
  renderJournal(data);
  notifyPending(data.pending || []);
  state.firstStateLoaded = true;
}

/* ------------------------------------------------------------------ En-tête / connexion */

function renderConnection(data) {
  const router = data.router || {};
  const monitor = data.monitor || {};
  const chip = $("connection-status");
  const label = $("connection-label");
  const banner = $("banner");

  let text = "Box injoignable";
  let variant = "danger";
  let title = router.error || "Vérifiez que la box est allumée et connectée au réseau.";

  if (router.connected) {
    text = "Box connectée";
    variant = "success";
    title = "La box répond normalement.";
  } else if (monitor.enabled === false) {
    text = "Box déconnectée";
    variant = "warning";
    title = "La surveillance est en pause. Utilisez « Connecter » dans les réglages.";
  }

  chip.className = `status-chip status-${variant}`;
  label.textContent = text;
  chip.title = title;

  if (!router.connected) {
    banner.hidden = false;
    $("banner-title").textContent = monitor.enabled === false ? "Box déconnectée" : "Impossible de joindre la box";
    $("banner-text").textContent = monitor.enabled === false
      ? "La surveillance est en pause. Utilisez « Connecter » dans les réglages pour reprendre."
      : (router.error || "Vérifiez qu'elle est allumée et connectée au réseau.");
    $("banner-retry").hidden = monitor.enabled === false;
  } else {
    banner.hidden = true;
  }

  $("footer-status").textContent = monitor.last_error
    ? `Attention : ${monitor.last_error}`
    : router.connected
      ? "Surveillance active"
      : "Surveillance en pause";
}

function renderConnectionError(error) {
  const chip = $("connection-status");
  chip.className = "status-chip status-danger";
  $("connection-label").textContent = "Serveur injoignable";
  chip.title = error.message || "MacGuard ne répond pas.";

  const banner = $("banner");
  banner.hidden = false;
  $("banner-title").textContent = "Impossible de joindre MacGuard";
  $("banner-text").textContent = error.message || "Vérifiez que le serveur est bien lancé.";
  $("banner-retry").hidden = false;
  $("footer-status").textContent = "Connexion perdue";
}

/* ------------------------------------------------------------------ Vue d'ensemble */

function renderDashboard(data) {
  const authorized = data.authorized || [];
  const pending = data.pending || [];
  const closed = (data.devices || []).filter((device) => CLOSED_STATUSES.has(device.status));
  const limit = data.limit || {};
  const used = Number(limit.used ?? new Set(authorized.map((device) => device.mac)).size);
  const max = Number(limit.value || 0);
  const blocked = new Set(closed.map((device) => device.mac)).size;

  $("stat-allowed").textContent = String(used);
  $("stat-blocked").textContent = String(blocked);
  $("stat-pending").textContent = String(pending.length);
  $("stat-limit").textContent = max > 0 ? `sur ${max}` : "limite inconnue";

  const percent = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const bar = $("capacity-bar");
  $("capacity-fill").style.width = `${percent}%`;
  $("capacity-text").textContent = max > 0 ? "Places autorisées utilisées" : "Appareils autorisés";
  $("capacity-value").textContent = max > 0 ? `${used} / ${max}` : String(used);
  bar.classList.toggle("is-full", max > 0 && used === max);
  bar.classList.toggle("is-over", max > 0 && used > max);
  bar.setAttribute("aria-valuenow", String(percent));
  bar.setAttribute("aria-valuetext", max > 0 ? `${used} places sur ${max} utilisées` : `${used} appareils autorisés`);

  const known = authorized.length + pending.length + closed.length;
  $("devices-subtitle").textContent = known > 0
    ? `${known} appareil${known > 1 ? "s" : ""} connu${known > 1 ? "s" : ""} · ${pending.length} en attente`
    : "Retrouvez tous les appareils connus de votre box.";
}

/* ------------------------------------------------------------------ Recherche et filtres */

function setFilter(filter) {
  state.filter = filter;
  $$(".chip").forEach((chip) => {
    const active = chip.dataset.filter === filter;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  });
  haptic("light");
  renderDevices(state.data);
}

function setQuery(query, { focus = false } = {}) {
  state.query = query;
  const input = $("search-input");
  input.value = query;
  $("search-clear").hidden = !query;
  renderDevices(state.data);
  if (focus) input.focus();
}

/* ------------------------------------------------------------------ Appareils */

function deviceKey(device) {
  return `${device.mac || ""}|${device.ssid || ""}`;
}

function ssidName(data, ssid) {
  const found = (data.router && data.router.ssids ? data.router.ssids : [])
    .find((item) => item.internal === ssid);
  return (found && found.name) || ssid || "Réseau inconnu";
}

function formatBand(band) {
  const text = String(band || "").toLowerCase();
  if (text.includes("2.4") || text.includes("2,4")) return "2,4 GHz";
  if (text.includes("5")) return "5 GHz";
  return band || "";
}

function ssidLabel(data, ssid) {
  const found = (data.router && data.router.ssids ? data.router.ssids : [])
    .find((item) => item.internal === ssid);
  const name = (found && found.name) || ssid || "Réseau inconnu";
  const band = found ? formatBand(found.band) : "";
  return band ? `${name} · ${band}` : name;
}

function makeDeviceItem(data, device, status, databaseRecord) {
  const rawStatus = String(device.status || "").toLowerCase();
  return {
    key: deviceKey(device),
    mac: device.mac || "",
    ssid: device.ssid || "",
    name: String(device.name || device.hostname || "").trim(),
    vendor: String(device.vendor || "").trim(),
    ip: String(device.ip_address || "").trim(),
    status,
    online: device.connected === true || rawStatus === "online",
    firstSeen: (databaseRecord && databaseRecord.first_seen) || device.first_seen || "",
    lastSeen: (databaseRecord && databaseRecord.last_seen) || device.last_seen || "",
    isPrivateMac: Boolean(device.is_private_mac),
    isRoaming: Boolean(device.is_roaming),
    authorizedBands: Array.isArray(device.authorized_bands) ? device.authorized_bands : [],
    ssidText: ssidLabel(data, device.ssid || ""),
    expiration: null,
  };
}

function buildDeviceItems(data) {
  const dbIndex = new Map((data.devices || []).map((device) => [deviceKey(device), device]));
  const expirationIndex = new Map(
    (data.expirations || []).map((expiration) => [deviceKey(expiration), expiration]),
  );
  const items = [];
  const seen = new Set();

  const push = (device, status, record) => {
    const item = makeDeviceItem(data, device, status, record);
    if (seen.has(item.key)) return;
    // Une fin d'accès ne concerne que les appareils autorisés ou expirés.
    item.expiration = status === "allowed" || status === "expired"
      ? (expirationIndex.get(item.key) || null)
      : null;
    seen.add(item.key);
    items.push(item);
  };

  for (const device of data.pending || []) {
    push(device, "pending", dbIndex.get(deviceKey(device)));
  }
  for (const device of data.authorized || []) {
    push(device, "allowed", dbIndex.get(deviceKey(device)));
  }
  for (const device of data.devices || []) {
    if (CLOSED_STATUSES.has(device.status) || device.status === "expired") {
      push(device, device.status, device);
    }
  }
  // Appareils programmés : visibles même hors liste blanche (coupés par leur
  // fin d'accès ou box injoignable), afin de pouvoir modifier la date.
  for (const expiration of data.expirations || []) {
    const key = deviceKey(expiration);
    if (seen.has(key)) continue;
    const record = dbIndex.get(key);
    push(
      {
        mac: expiration.mac,
        ssid: expiration.ssid,
        name: expiration.name || (record && record.name) || "",
        vendor: expiration.vendor || (record && record.vendor) || "",
        ip_address: "",
        status: "",
      },
      expiration.expired ? "expired" : "allowed",
      record,
    );
  }

  const order = { pending: 0, allowed: 1, expired: 2, blocked: 3, denied: 4, removed: 5 };
  items.sort((a, b) => {
    const statusDiff = (order[a.status] ?? 9) - (order[b.status] ?? 9);
    if (statusDiff !== 0) return statusDiff;
    if (a.status === "allowed" && a.online !== b.online) return a.online ? -1 : 1;
    return (a.name || a.mac).localeCompare(b.name || b.mac, "fr", { sensitivity: "base" });
  });

  return items;
}

function deviceIcon(item) {
  const name = normalizeText(item.name);
  if (/television|tv|ecran|console|playstation|xbox|nintendo|chromecast|fire ?stick|apple ?tv|decodeur/.test(name)) {
    return "tv";
  }

  const haystack = normalizeText(`${item.name} ${item.vendor}`);
  if (/iphone|android|samsung|phone|mobile|telephone|tecno|xiaomi|huawei|oppo|vivo|redmi|pixel/.test(haystack)) {
    return "smartphone";
  }
  if (/\bpc\b|desktop|windows|intel|ordinateur|laptop|macbook|lenovo|asus|dell|imac|\bhp\b/.test(haystack)) {
    return "monitor";
  }
  return "wifi";
}

function formatExpiration(expiration) {
  if (!expiration) return "";
  return formatDateTime(expiration.expires_at);
}

function formatRemaining(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  if (total <= 0) return "maintenant";
  const minutes = Math.floor(total / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) {
    const rest = hours % 24;
    return rest ? `${days} j ${rest} h` : `${days} j`;
  }
  if (hours >= 1) {
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  return `${Math.max(1, minutes)} min`;
}

function actionButton(action, label, iconName, className, item) {
  const accessible = `${label} ${item.name || item.mac}`;
  return `<button class="btn btn-sm ${className}" type="button"
    data-action="${action}"
    data-mac="${escapeHtml(item.mac)}"
    data-ssid="${escapeHtml(item.ssid)}"
    data-name="${escapeHtml(item.name)}"
    aria-label="${escapeHtml(accessible)}">
    ${icon(iconName)}<span>${escapeHtml(label)}</span>
  </button>`;
}

function deviceActions(item) {
  if (item.status === "pending") {
    return actionButton("allow", "Autoriser", "check", "btn-success", item)
      + actionButton("deny", "Refuser", "x", "btn-danger-soft", item);
  }
  if (item.status === "allowed") {
    return actionButton("expiration", "Fin d'accès", "clock", "btn-secondary", item)
      + actionButton("rename", "Renommer", "pencil", "btn-secondary", item)
      + actionButton("block", "Bloquer", "ban", "btn-warning-soft", item)
      + actionButton("remove", "Retirer", "trash", "btn-danger-soft", item);
  }
  if (item.status === "expired") {
    return actionButton("expiration", "Fin d'accès", "clock", "btn-secondary", item)
      + actionButton("restore", "Réautoriser", "rotate-ccw", "btn-secondary", item)
      + actionButton("block", "Bloquer", "ban", "btn-warning-soft", item);
  }
  return actionButton("restore", "Réautoriser", "rotate-ccw", "btn-secondary", item);
}

function deviceCard(item, index) {
  const info = STATUS_INFO[item.status] || STATUS_INFO.removed;
  const name = item.name || "Appareil sans nom";
  const datePrefix = item.status === "pending" ? "Détecté" : item.status === "allowed" ? "Ajouté" : "Modifié";
  const dateValue = item.firstSeen || item.lastSeen;
  const dateText = dateValue ? `${datePrefix} le ${formatDate(dateValue)}` : "";

  const bands = item.authorizedBands
    .map((ssid) => {
      const found = (state.data && state.data.router && state.data.router.ssids ? state.data.router.ssids : [])
        .find((entry) => entry.internal === ssid);
      return found ? formatBand(found.band) || ssidLabel(state.data, ssid) : ssid;
    })
    .filter(Boolean)
    .join(", ");

  const notes = [];
  if (item.isPrivateMac) {
    notes.push(`${icon("alert-triangle")}<span>Adresse privée : elle peut changer après une mise à jour du téléphone.</span>`);
  }
  if (item.isRoaming && bands) {
    notes.push(`${icon("info")}<span>Déjà autorisé sur ${escapeHtml(bands)}.</span>`);
  }
  const expiration = item.expiration;
  if (expiration) {
    if (expiration.expired) {
      notes.push(`${icon("clock")}<span>Fin d'accès atteinte le ${escapeHtml(formatExpiration(expiration))} : l'autorisation a été retirée.</span>`);
    } else {
      notes.push(`${icon("clock")}<span>Accès coupé automatiquement dans ${escapeHtml(formatRemaining(expiration.remaining_seconds))} (${escapeHtml(formatExpiration(expiration))}).</span>`);
    }
  }
  const expirationChip = expiration
    ? `<span class="meta-chip meta-expiration${expiration.expired ? " is-off" : ""}">${icon("clock")}${escapeHtml(expiration.expired ? "Expiré" : `Fin ${formatExpiration(expiration)}`)}</span>`
    : "";

  const onlineChip = item.status === "allowed"
    ? (item.online
      ? '<span class="meta-chip meta-online"><span class="dot"></span>Connecté</span>'
      : '<span class="meta-chip">Déconnecté</span>')
    : (item.online
      ? '<span class="meta-chip meta-online"><span class="dot"></span>Connecté</span>'
      : "");

  const secondaryParts = [item.vendor, item.ip, dateText].filter(Boolean);
  const secondaryLine = secondaryParts.length
    ? `<p class="device-secondary">${escapeHtml(secondaryParts.join(" ? "))}</p>`
    : "";

  return `<article class="device-card status-${escapeHtml(item.status)}" style="--i:${index}">
    <div class="device-main">
      <span class="device-avatar ${info.avatar}">${icon(deviceIcon(item))}</span>
      <div class="device-identity">
        <div class="device-name-row">
          <h3 class="device-name">${escapeHtml(name)}</h3>
          <span class="badge ${info.badge}">${icon(info.icon)}${escapeHtml(info.label)}</span>
        </div>
        <p class="device-mac" title="Adresse MAC">${escapeHtml(item.mac)}</p>
        <div class="device-meta">
          <span class="meta-chip">${icon("wifi")}${escapeHtml(item.ssidText)}</span>
          ${expirationChip}
          ${onlineChip}
        </div>
        ${secondaryLine}
        ${notes.map((note) => `<p class="device-note">${note}</p>`).join("")}
      </div>
    </div>
    <div class="device-actions">${deviceActions(item)}</div>
  </article>`;
}

function setEmptyState({ title, text, actionLabel, actionMode, actionIcon }) {
  $("empty-title").textContent = title;
  $("empty-text").textContent = text;
  const button = $("empty-action");
  button.dataset.mode = actionMode || "";
  button.hidden = !actionLabel;
  if (actionLabel) {
    button.innerHTML = `${icon(actionIcon || "plus")}<span>${escapeHtml(actionLabel)}</span>`;
  }
}

function renderDevices(data) {
  if (!data) return;

  const items = buildDeviceItems(data);
  $("count-all").textContent = String(items.length);
  $("count-allowed").textContent = String(items.filter((item) => item.status === "allowed").length);
  $("count-blocked").textContent = String(items.filter((item) => CLOSED_STATUSES.has(item.status)).length);
  $("count-pending").textContent = String(items.filter((item) => item.status === "pending").length);
  $("count-scheduled").textContent = String(
    items.filter((item) => item.expiration).length,
  );

  const query = normalizeText(state.query);
  const filtered = items.filter((item) => {
    if (state.filter === "allowed" && item.status !== "allowed") return false;
    if (state.filter === "blocked" && !CLOSED_STATUSES.has(item.status)) return false;
    if (state.filter === "pending" && item.status !== "pending") return false;
    if (state.filter === "scheduled" && !item.expiration) return false;
    if (!query) return true;
    const haystack = normalizeText(`${item.name} ${item.mac} ${item.vendor} ${item.ssidText} ${item.ip}`);
    return haystack.includes(query);
  });

  const signature = JSON.stringify({
    filter: state.filter,
    query: state.query,
    items: items.map((item) => [
      item.key,
      item.name,
      item.status,
      item.online,
      item.vendor,
      item.ip,
      item.firstSeen,
      item.ssidText,
      item.isPrivateMac ? 1 : 0,
      item.isRoaming ? 1 : 0,
      item.authorizedBands.join("|"),
      item.expiration
        ? [
          item.expiration.expired ? 1 : 0,
          item.expiration.expires_at,
          item.expiration.remaining_seconds,
        ].join("|")
        : "",
    ]),
  });

  if (state.signatures.devices === signature) return;
  state.signatures.devices = signature;

  const list = $("devices-list");
  const empty = $("devices-empty");
  list.innerHTML = filtered.map((item, index) => deviceCard(item, index)).join("");
  empty.hidden = filtered.length > 0;

  if (!filtered.length) {
    if (!items.length) {
      setEmptyState({
        title: "Aucun appareil pour l'instant",
        text: "Ajoutez votre premier appareil pour l'autoriser à se connecter au Wi-Fi.",
        actionLabel: "Ajouter un appareil",
        actionMode: "add",
        actionIcon: "plus",
      });
    } else if (state.query) {
      setEmptyState({
        title: "Aucun résultat",
        text: `Aucun appareil ne correspond à « ${state.query} ».`,
        actionLabel: "Effacer la recherche",
        actionMode: "clear",
        actionIcon: "x",
      });
    } else {
      setEmptyState({
        title: "Aucun appareil dans cette catégorie",
        text: "Essayez un autre filtre pour retrouver vos appareils.",
        actionLabel: "Voir tous les appareils",
        actionMode: "all",
        actionIcon: "list-filter",
      });
    }
  }
}

/* ------------------------------------------------------------------ Réglages */

function setButtonContent(button, key, iconName, label) {
  if (!button || button.dataset.busy === "1") return;
  if (button.dataset.uiKey === key) return;
  button.dataset.uiKey = key;
  button.innerHTML = `${icon(iconName)}<span>${escapeHtml(label)}</span>`;
}

function renderSettings(data) {
  const limit = data.limit || {};
  const filter = (data.router && data.router.filter) || {};
  const router = data.router || {};
  const connected = Boolean(router.connected);

  const limitInput = $("limit-input");
  if (document.activeElement !== limitInput) {
    limitInput.value = String(limit.value || 1);
  }

  const maxPerSsid = Number(limit.router_max_per_ssid || 8);
  $("limit-hint").textContent =
    `La box accepte au maximum ${maxPerSsid} entrées par réseau Wi-Fi. ` +
    "Un appareil autorisé sur deux réseaux compte pour deux entrées.";

  const bySsid = limit.entries_by_ssid || {};
  const ssids = (data.router && data.router.ssids ? data.router.ssids : []).filter((ssid) => ssid.enabled);
  $("band-usage").innerHTML = ssids.length
    ? ssids.map((ssid) => {
      const used = Number(bySsid[ssid.internal] || 0);
      const full = used >= maxPerSsid;
      return `${escapeHtml(ssid.name || ssid.internal)} (${escapeHtml(formatBand(ssid.band) || "Wi-Fi")}) : `
        + `<strong>${used}/${maxPerSsid}</strong> entrée${used > 1 ? "s" : ""}${full ? " · complet" : ""}`;
    }).join("<br>")
    : "Aucun réseau Wi-Fi détecté.";

  const heavyInput = $("heavy-threshold-input");
  if (heavyInput && document.activeElement !== heavyInput) {
    heavyInput.value = String(Number(data.heavy_usage_threshold_mb) || 10);
  }
  const heavyHint = $("heavy-threshold-hint");
  if (heavyHint) {
    heavyHint.textContent = `Alerte si un appareil consomme plus de ${Number(data.heavy_usage_threshold_mb) || 10} Mo pendant un intervalle de surveillance.`;
  }

  const filterState = $("filter-state");
  if (filter.enabled === undefined) {
    filterState.textContent = "Filtrage inconnu";
    filterState.className = "pill pill-danger";
  } else if (filter.enabled) {
    filterState.textContent = `Filtrage actif · ${filter.policy === "blacklist" ? "liste noire" : "liste blanche"}`;
    filterState.className = "pill pill-success";
  } else {
    filterState.textContent = "Filtrage désactivé";
    filterState.className = "pill pill-warning";
  }

  const filterButton = $("filter-toggle");
  filterButton.className = `btn ${filter.enabled ? "btn-warning-soft" : "btn-secondary"}`;
  filterButton.disabled = !connected || filter.enabled === undefined;
  setButtonContent(
    filterButton,
    filter.enabled ? "disable" : "enable",
    "shield",
    filter.enabled ? "Désactiver le filtrage" : "Activer le filtrage",
  );

  const policyButton = $("policy-toggle");
  policyButton.disabled = !connected || !filter.policy;
  setButtonContent(
    policyButton,
    filter.policy || "unknown",
    "list-filter",
    filter.policy === "whitelist"
      ? "Passer en liste noire"
      : filter.policy === "blacklist"
        ? "Passer en liste blanche"
        : "Politique inconnue",
  );

  const discovery = data.discovery || {};
  $("discovery-start").hidden = Boolean(discovery.active);
  $("discovery-stop").hidden = !discovery.active;
  $("discovery-start").disabled = !connected;
  $("discovery-stop").disabled = false;
  $("discovery-status").textContent = discovery.active
    ? `Wi-Fi ouvert pour connecter un appareil — ${Number(discovery.remaining || 0)} seconde(s) restante(s).`
    : "Wi-Fi fermé : aucun appareil supplémentaire ne peut se connecter.";

  const sessionPill = $("router-session-state");
  if (router.session === "ouverte") {
    sessionPill.textContent = "Session ouverte";
    sessionPill.className = "pill pill-success";
  } else if (router.session === "erreur") {
    sessionPill.textContent = "Session en erreur";
    sessionPill.className = "pill pill-warning";
  } else {
    sessionPill.textContent = "Session fermée";
    sessionPill.className = "pill pill-danger";
  }

  $("router-login").disabled = connected;
  $("router-logout").disabled = !connected;
}

/* Le rendu peut passer pendant qu'un bouton est occupé : on resynchronise
   les libellés et les états dès que l'action est terminée. */
function syncSettingsUi() {
  if (state.data) renderSettings(state.data);
}

/* ------------------------------------------------------------------ Consommation */

function renderTraffic(data) {
  const traffic = data.traffic || {};
  const names = new Map();

  for (const device of data.authorized || []) {
    if (device.mac) names.set(device.mac, device.name || "");
  }
  for (const device of data.devices || []) {
    if (device.mac && !names.get(device.mac)) names.set(device.mac, device.name || "");
  }

  const rows = new Map();
  for (const entry of Object.values(traffic)) {
    if (!entry || !entry.mac) continue;
    rows.set(entry.mac, {
      mac: entry.mac,
      rx_bytes: Number(entry.rx_bytes || 0),
      tx_bytes: Number(entry.tx_bytes || 0),
      total_bytes: Number(entry.total_bytes || 0),
    });
  }

  for (const device of data.authorized || []) {
    if (device.mac && !rows.has(device.mac)) {
      rows.set(device.mac, { mac: device.mac, rx_bytes: 0, tx_bytes: 0, total_bytes: 0 });
    }
  }

  const sorted = [...rows.values()].sort((a, b) => b.total_bytes - a.total_bytes);
  const maxTotal = Math.max(1, ...sorted.map((row) => row.total_bytes));

  const sourceLabels = {
    capture: "capture locale",
    routeur: "compteurs de la box",
    indisponible: "indisponible",
  };
  $("traffic-source").textContent = `source : ${sourceLabels[data.traffic_source] || "indisponible"}`;
  $("traffic-count").textContent = String(sorted.length);
  $("traffic-empty").hidden = sorted.length > 0;

  const capture = data.capture;
  const captureStatus = $("capture-status");
  if (capture && capture.running) {
    const packets = Number(capture.packets || 0);
    const resolved = Number(capture.resolved || 0);
    captureStatus.hidden = false;
    captureStatus.textContent = `Mesure locale active — ${packets} paquet(s) analysé(s), ${resolved} adresse(s) reconnue(s).`;
  } else {
    captureStatus.hidden = true;
    captureStatus.textContent = "";
  }

  $("traffic-list").innerHTML = sorted.map((row) => {
    const name = names.get(row.mac) || row.mac;
    const width = Math.max(2, Math.round((row.total_bytes / maxTotal) * 100));
    return `<div class="traffic-row">
      <div class="traffic-top">
        <div>
          <span class="traffic-name">${escapeHtml(name)}</span>
          <span class="traffic-mac">${escapeHtml(row.mac)}</span>
        </div>
        <div class="traffic-values">
          <span>RX <strong>${escapeHtml(formatBytes(row.rx_bytes))}</strong></span>
          <span>TX <strong>${escapeHtml(formatBytes(row.tx_bytes))}</strong></span>
          <span>Total <strong>${escapeHtml(formatBytes(row.total_bytes))}</strong></span>
        </div>
      </div>
      <div class="traffic-bar" role="img" aria-label="Consommation relative de ${escapeHtml(name)}">
        <span style="width:${width}%"></span>
      </div>
    </div>`;
  }).join("");
}

/* ------------------------------------------------------------------ Journal */

function renderJournal(data) {
  const events = data.events || [];
  const list = $("events-list");
  $("events-empty").hidden = events.length > 0;

  list.innerHTML = events.map((event) => {
    const info = ACTION_INFO[event.action] || {
      label: event.action || "Action",
      icon: "info",
      variant: "primary",
    };
    const detail = event.detail || [event.name, event.mac, event.ssid].filter(Boolean).join(" · ");
    const meta = [formatDateTime(event.ts), event.ssid].filter(Boolean).join(" · ");
    return `<div class="event">
      <span class="event-icon ${info.variant}">${icon(info.icon)}</span>
      <div class="event-body">
        <p class="event-title">${escapeHtml(info.label)}</p>
        ${detail ? `<p class="event-detail">${escapeHtml(detail)}</p>` : ""}
        ${meta ? `<p class="event-meta">${escapeHtml(meta)}</p>` : ""}
      </div>
    </div>`;
  }).join("");
}

/* ------------------------------------------------------------------ Alertes */

function renderTethering(data) {
  const banner = $("tethering-banner");
  const alert = data.tethering;
  if (!alert || !alert.active) {
    banner.hidden = true;
    state.seenTethering = null;
    return;
  }

  const name = alert.name || alert.mac || "Un appareil";
  const mac = alert.mac ? ` (${alert.mac})` : "";
  const detail = alert.detail || "Consommation élevée détectée.";
  $("tethering-text").textContent =
    `${name}${mac} : consommation élevée. ${detail}`;
  banner.hidden = false;

  if (state.seenTethering !== alert.mac) {
    state.seenTethering = alert.mac;
    toast(`Consommation élevée : ${name}${mac}.`, "warning");
    haptic("error");
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Consommation élevée détectée", {
        body: `${name}${mac} consomme beaucoup de bande passante.`,
      });
    }
  }
}

function notifyPending(pending) {
  const keys = pending.map((device) => `${device.mac}|${device.ssid}`);

  if (!state.firstStateLoaded) {
    state.seenPending = new Set(keys);
    return;
  }

  const fresh = pending.filter((device) => !state.seenPending.has(`${device.mac}|${device.ssid}`));
  state.seenPending = new Set(keys);
  if (!fresh.length) return;

  const names = fresh.slice(0, 3).map((device) => device.name || device.mac);
  toast(`Nouvel appareil détecté : ${names.join(", ")}.`, "warning");
  haptic("medium");

  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("Nouvel appareil détecté", { body: names.join(", ") });
  }
}

/* ------------------------------------------------------------------ Actions appareils */

async function allowDevice(mac, ssid, name, button) {
  setBusy(button, true, "Ajout…");
  try {
    const result = await api("/api/authorize", { mac, ssid, name: name || "" });
    if (result.status === "already_allowed") {
      toast("Cet appareil était déjà autorisé ✅", "success");
    } else {
      toast("Appareil ajouté ✅", "success");
    }
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

async function denyDevice(mac, ssid, name, button) {
  const label = name || mac;
  const confirmed = await confirmDialog({
    title: "Refuser cet appareil ?",
    message: `${label} ne pourra pas se connecter au Wi-Fi tant que vous ne l'autoriserez pas.`,
    confirmText: "Refuser",
    danger: true,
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

async function blockDevice(mac, ssid, name, button) {
  const label = name || mac;
  const confirmed = await confirmDialog({
    title: "Bloquer cet appareil ?",
    message: `${label} sera retiré des appareils autorisés et ne pourra plus se connecter au Wi-Fi.`,
    confirmText: "Bloquer",
    danger: true,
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

async function removeDevice(mac, ssid, name, button) {
  const label = name || mac;
  const confirmed = await confirmDialog({
    title: "Retirer cet appareil ?",
    message: `${label} ne sera plus autorisé à se connecter. Vous pourrez le réautoriser plus tard.`,
    confirmText: "Retirer",
    danger: true,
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

async function renameDevice(mac, ssid, name, button) {
  const newName = await promptDialog({
    title: "Renommer l'appareil",
    message: "Choisissez un nom simple pour reconnaître cet appareil.",
    value: name || "",
    placeholder: "Ex. Téléphone de Kofi",
    label: "Nom de l'appareil",
    confirmText: "Enregistrer",
  });
  if (newName === null) return;

  setBusy(button, true, "Enregistrement…");
  try {
    await api("/api/rename", { mac, ssid, name: String(newName).trim().slice(0, 32) });
    toast("Nom mis à jour ✅", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
}

/* ------------------------------------------------------------------ Formulaire d'ajout */

function getSsidOptions(data) {
  const all = (data.router && data.router.ssids ? data.router.ssids : []).filter((ssid) => ssid.enabled);
  if (all.length) {
    return all.map((ssid) => ({
      value: ssid.internal,
      label: `${ssid.name || ssid.internal}${ssid.band ? ` · ${formatBand(ssid.band)}` : ""}`,
    }));
  }

  const known = new Set();
  for (const device of [...(data.authorized || []), ...(data.pending || [])]) {
    if (device.ssid) known.add(device.ssid);
  }
  return [...known].map((ssid) => ({ value: ssid, label: ssidLabel(data, ssid) }));
}

function populateSsidOptions() {
  const select = $("add-ssid");
  const options = state.data ? getSsidOptions(state.data) : [];
  const previous = state.lastSsid;

  select.innerHTML = options.length
    ? options.map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")
    : '<option value="">Aucun réseau disponible</option>';
  select.disabled = options.length === 0;
  $("add-submit").disabled = options.length === 0;

  if (options.length && previous && options.some((option) => option.value === previous)) {
    select.value = previous;
  }

  $("ssid-help").textContent = options.length
    ? "Choisissez le réseau sur lequel l'appareil doit se connecter."
    : "Aucun réseau détecté. Connectez la box pour pouvoir ajouter un appareil.";
}

function setAddError(message) {
  const box = $("add-error");
  box.textContent = message || "";
  box.hidden = !message;
}

function resetAddForm() {
  $("add-name").value = "";
  const macInput = $("add-mac");
  macInput.value = "";
  macInput.removeAttribute("aria-invalid");
  const feedback = $("mac-feedback");
  feedback.textContent = "";
  feedback.className = "mac-feedback";
  setAddError("");
}

function updateMacFeedback() {
  const input = $("add-mac");
  const feedback = $("mac-feedback");
  const result = validateMac(input.value);

  if (!input.value.trim()) {
    feedback.textContent = "";
    feedback.className = "mac-feedback";
    input.removeAttribute("aria-invalid");
    return result;
  }

  feedback.textContent = result.message;
  feedback.className = `mac-feedback ${result.valid ? "is-valid" : "is-invalid"}`;
  if (result.valid) {
    input.removeAttribute("aria-invalid");
  } else {
    input.setAttribute("aria-invalid", "true");
  }
  return result;
}

function openAddModal() {
  if (!state.data) {
    toast("Les données ne sont pas encore chargées. Réessayez dans un instant.", "warning");
    return;
  }
  resetAddForm();
  populateSsidOptions();
  const dialog = $("add-modal");
  if (!dialog.open) dialog.showModal();
  window.setTimeout(() => $("add-name").focus(), 60);
}

/* ------------------------------------------------------------------ Fins d'accès */

function toDateTimeLocal(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultExpirationValue() {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return toDateTimeLocal(date);
}

function setExpirationError(message) {
  const box = $("expiration-error");
  if (!box) return;
  box.textContent = message || "";
  box.hidden = !message;
}

function updateExpirationInfo(expiration) {
  const box = $("expiration-info");
  if (!box) return;
  if (!expiration) {
    box.hidden = true;
    box.textContent = "";
    return;
  }
  const remaining = expiration.expired
    ? "déjà atteinte"
    : `dans ${formatRemaining(expiration.remaining_seconds)}`;
  box.textContent = `Fin prévue le ${formatExpiration(expiration)} (${remaining}).`;
  box.hidden = false;
}

function openExpirationModal(item) {
  if (!state.data) {
    toast("Les données ne sont pas encore chargées. Réessayez dans un instant.", "warning");
    return;
  }
  const expiration = (state.data.expirations || []).find(
    (entry) => entry.mac === item.mac && entry.ssid === item.ssid,
  );

  state.expirationEditing = { mac: item.mac, ssid: item.ssid, name: item.name || "" };
  $("expiration-title").textContent = expiration
    ? "Modifier la fin d'accès"
    : "Programmer une fin d'accès";
  $("expiration-device").textContent =
    `${item.name || item.mac} · ${item.mac} · ${ssidLabel(state.data, item.ssid)}`;
  $("expiration-date").value = expiration
    ? toDateTimeLocal(new Date(expiration.expires_at))
    : defaultExpirationValue();
  $("expiration-date").min = toDateTimeLocal(new Date());
  updateExpirationInfo(expiration);
  $("expiration-delete").hidden = !expiration;
  setExpirationError("");

  const dialog = $("expiration-modal");
  if (!dialog.open) dialog.showModal();
  window.setTimeout(() => $("expiration-date").focus(), 60);
}

/* ------------------------------------------------------------------ Événements */

$("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = $("login-password").value;
  if (!password) {
    setLoginError("Saisissez le mot de passe de l'interface.");
    $("login-password").focus();
    return;
  }

  setLoginError("");
  const button = $("login-submit");
  setBusy(button, true, "Connexion…");
  haptic("light");

  try {
    await api("/api/login", { password }, { authRedirect: false });
    $("login-password").value = "";
    await refresh({ silent: true });
    showApp();
    toast("Bienvenue sur MacGuard ✅", "success", { duration: 2500 });
    haptic("success");
  } catch (error) {
    setLoginError(humanError(error.message));
    $("login-password").focus();
    haptic("error");
  } finally {
    setBusy(button, false);
  }
});

$("login-password").addEventListener("input", () => setLoginError(""));

$("toggle-password").addEventListener("click", () => {
  const input = $("login-password");
  const button = $("toggle-password");
  const visible = input.type === "text";
  input.type = visible ? "password" : "text";
  button.innerHTML = icon(visible ? "eye" : "eye-off");
  button.setAttribute("aria-label", visible ? "Afficher le mot de passe" : "Masquer le mot de passe");
  button.title = visible ? "Afficher le mot de passe" : "Masquer le mot de passe";
  input.focus();
});

$("refresh-button").addEventListener("click", async () => {
  const button = $("refresh-button");
  button.classList.add("is-spinning");
  button.disabled = true;
  haptic("light");
  try {
    await refresh();
    toast("Données actualisées ✅", "success", { duration: 2200 });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
  } finally {
    button.classList.remove("is-spinning");
    button.disabled = false;
  }
});

$("banner-retry").addEventListener("click", async () => {
  const button = $("banner-retry");
  setBusy(button, true, "Réessai…");
  try {
    await refresh();
    toast("Connexion rétablie ✅", "success");
    haptic("success");
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
});

$("logout-button").addEventListener("click", async () => {
  const button = $("logout-button");
  setBusy(button, true, "");
  haptic("light");
  try {
    await api("/api/logout", {});
  } catch (_) {
    /* On ferme la session locale même si le serveur ne répond pas. */
  } finally {
    setBusy(button, false);
  }
  showLogin();
  toast("Vous êtes déconnecté.", "info");
});

$("search-input").addEventListener("input", (event) => {
  setQuery(event.target.value);
});

$("search-clear").addEventListener("click", () => {
  haptic("light");
  setQuery("", { focus: true });
});

$$(".chip").forEach((chip) => {
  chip.addEventListener("click", () => setFilter(chip.dataset.filter));
});

$("empty-action").addEventListener("click", () => {
  const mode = $("empty-action").dataset.mode;
  haptic("light");
  if (mode === "add") {
    openAddModal();
  } else if (mode === "clear") {
    setQuery("", { focus: true });
  } else if (mode === "all") {
    setFilter("all");
  }
});

$("devices-list").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const { action, mac, ssid, name } = button.dataset;
  if (!action || !mac || !ssid) return;
  if (button.dataset.busy === "1") return;
  haptic("light");

  if (action === "allow" || action === "restore") {
    allowDevice(mac, ssid, name, button);
  } else if (action === "deny") {
    denyDevice(mac, ssid, name, button);
  } else if (action === "block") {
    blockDevice(mac, ssid, name, button);
  } else if (action === "remove") {
    removeDevice(mac, ssid, name, button);
  } else if (action === "rename") {
    renameDevice(mac, ssid, name, button);
  } else if (action === "expiration") {
    openExpirationModal({ mac, ssid, name });
  }
});

["add-device-top", "add-device-inline", "floating-add"].forEach((id) => {
  const button = $(id);
  if (button) {
    button.addEventListener("click", () => {
      haptic("light");
      openAddModal();
    });
  }
});

$("add-cancel").addEventListener("click", () => $("add-modal").close());

$("add-modal").addEventListener("close", () => {
  resetAddForm();
});

$("add-name").addEventListener("input", () => setAddError(""));

$("add-mac").addEventListener("input", (event) => {
  setAddError("");
  const input = event.target;
  input.value = input.value.toUpperCase();
  updateMacFeedback();
});

$("add-mac").addEventListener("blur", () => {
  const input = $("add-mac");
  const raw = input.value.trim();
  const digits = raw.replace(/[^0-9a-fA-F]/g, "");
  const result = validateMac(raw);

  if (result.valid) {
    input.value = result.mac;
  } else if (digits.length > 0 && digits.length <= 12 && /^[0-9a-fA-F:\-\s]+$/.test(raw)) {
    // Adresse encore incomplète : on ajoute seulement les séparateurs.
    input.value = formatMac(raw);
  }
  updateMacFeedback();
});

$("add-ssid").addEventListener("change", () => setAddError(""));

$("add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  setAddError("");

  const macResult = validateMac($("add-mac").value);
  if (!macResult.valid) {
    setAddError(macResult.message);
    $("add-mac").focus();
    haptic("error");
    return;
  }

  const ssid = $("add-ssid").value;
  if (!ssid) {
    setAddError("Choisissez un réseau Wi-Fi.");
    $("add-ssid").focus();
    haptic("error");
    return;
  }

  const name = $("add-name").value.trim().slice(0, 32);
  const button = $("add-submit");
  state.lastSsid = ssid;

  setBusy(button, true, "Ajout…");
  haptic("light");
  try {
    const result = await api("/api/authorize", { mac: macResult.mac, ssid, name });
    $("add-modal").close();
    if (result.status === "already_allowed") {
      toast("Cet appareil était déjà autorisé ✅", "success");
    } else {
      toast("Appareil ajouté ✅", "success");
    }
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

/* ------------------------------------------------------------------ Fins d'accès : actions */

$("expiration-cancel").addEventListener("click", () => $("expiration-modal").close());

$("expiration-modal").addEventListener("close", () => {
  state.expirationEditing = null;
  setExpirationError("");
});

$("expiration-date").addEventListener("input", () => setExpirationError(""));

$("expiration-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const editing = state.expirationEditing;
  if (!editing) return;

  const value = $("expiration-date").value;
  if (!value) {
    setExpirationError("Renseignez la date et l'heure de fin.");
    haptic("error");
    return;
  }
  const moment = new Date(value);
  if (Number.isNaN(moment.getTime())) {
    setExpirationError("Date ou heure invalide.");
    haptic("error");
    return;
  }
  if (moment.getTime() <= Date.now()) {
    setExpirationError("La date de fin doit être dans le futur.");
    haptic("error");
    return;
  }

  const button = $("expiration-save");
  setBusy(button, true, "Enregistrement…");
  haptic("light");
  try {
    await api("/api/expiration", {
      mac: editing.mac,
      ssid: editing.ssid,
      expires_at: value,
    });
    $("expiration-modal").close();
    toast("Fin d'accès programmée ✅", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (error.auth) return;
    setExpirationError(humanError(error.message));
    haptic("error");
  } finally {
    setBusy(button, false);
  }
});

$("expiration-delete").addEventListener("click", async () => {
  const editing = state.expirationEditing;
  if (!editing) return;

  const confirmed = await confirmDialog({
    title: "Supprimer cette fin d'accès ?",
    message: "L'appareil restera autorisé en permanence (tant que vous ne le bloquez pas).",
    confirmText: "Supprimer",
    danger: true,
    iconName: "trash",
  });
  if (!confirmed) return;

  const button = $("expiration-delete");
  setBusy(button, true, "Suppression…");
  try {
    await api("/api/expiration/delete", { mac: editing.mac, ssid: editing.ssid });
    $("expiration-modal").close();
    toast("Fin d'accès supprimée.", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) {
      setExpirationError(humanError(error.message));
      toast(humanError(error.message), "error");
    }
    haptic("error");
  } finally {
    setBusy(button, false);
  }
});

/* ------------------------------------------------------------------ Réglages : actions */

$("limit-save").addEventListener("click", async () => {
  const value = Number.parseInt($("limit-input").value, 10);
  if (!Number.isFinite(value) || value < 1 || value > 64) {
    toast("Choisissez une limite entre 1 et 64.", "error");
    $("limit-input").focus();
    return;
  }

  const button = $("limit-save");
  setBusy(button, true, "Enregistrement…");
  try {
    await api("/api/limit", { limit: value });
    toast(`Limite fixée à ${value} appareil${value > 1 ? "s" : ""} ✅`, "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
  }
});


const heavySave = $("heavy-threshold-save");
if (heavySave) {
  heavySave.addEventListener("click", async () => {
    const value = Number.parseInt($("heavy-threshold-input").value, 10);
    if (!Number.isFinite(value) || value < 1 || value > 10000) {
      toast("Choisissez un seuil entre 1 et 10000 Mo.", "error");
      $("heavy-threshold-input").focus();
      return;
    }
    setBusy(heavySave, true, "Enregistrement…");
    try {
      await api("/api/heavy-usage-threshold", { threshold_mb: value });
      toast(`Seuil d'alerte fixé à ${value} Mo ✅.`, "success");
      haptic("success");
      await refresh({ silent: true });
    } catch (error) {
      if (!error.auth) toast(humanError(error.message), "error");
      haptic("error");
    } finally {
      setBusy(heavySave, false);
    }
  });
}

$("filter-toggle").addEventListener("click", async () => {
  const current = Boolean(state.data && state.data.router && state.data.router.filter && state.data.router.filter.enabled);
  const disabling = current;

  if (disabling) {
    const confirmed = await confirmDialog({
      title: "Désactiver le filtrage ?",
      message: "Tous les appareils pourront se connecter au Wi-Fi, même ceux que vous n'avez pas autorisés.",
      confirmText: "Désactiver",
      danger: true,
      iconName: "alert-triangle",
    });
    if (!confirmed) return;
  }

  const button = $("filter-toggle");
  setBusy(button, true, disabling ? "Désactivation…" : "Activation…");
  try {
    await api("/api/filter", { action: disabling ? "disable" : "enable" });
    toast(disabling ? "Filtrage désactivé." : "Filtrage activé ✅", disabling ? "warning" : "success");
    haptic(disabling ? "warning" : "success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
    syncSettingsUi();
  }
});

$("policy-toggle").addEventListener("click", async () => {
  const current = state.data && state.data.router && state.data.router.filter
    ? state.data.router.filter.policy
    : "";
  const target = current === "whitelist" ? "blacklist" : "whitelist";
  const toBlacklist = target === "blacklist";

  const confirmed = await confirmDialog({
    title: toBlacklist ? "Passer en liste noire ?" : "Passer en liste blanche ?",
    message: toBlacklist
      ? "La box bloquera les appareils de la liste noire et autorisera les autres. La liste blanche est le mode recommandé."
      : "La box n'autorisera que les appareils de la liste blanche. C'est le mode recommandé.",
    confirmText: "Changer",
    danger: toBlacklist,
    iconName: "list-filter",
  });
  if (!confirmed) return;

  const button = $("policy-toggle");
  setBusy(button, true, "Changement…");
  try {
    await api("/api/filter", { action: target });
    toast(toBlacklist ? "La box utilise maintenant la liste noire." : "La box utilise maintenant la liste blanche ✅", toBlacklist ? "warning" : "success");
    haptic(toBlacklist ? "warning" : "success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
    syncSettingsUi();
  }
});

$("discovery-start").addEventListener("click", async () => {
  const duration = Math.max(10, Math.min(600, Number.parseInt($("discovery-duration").value, 10) || 90));
  $("discovery-duration").value = String(duration);

  const confirmed = await confirmDialog({
    title: "Connecter un nouvel appareil ?",
    message: `Pendant ${duration} secondes, la box acceptera tous les appareils du réseau, même ceux que vous n'avez pas autorisés. Le filtrage sera rétabli automatiquement.`,
    confirmText: "Ouvrir le Wi-Fi",
    danger: true,
    iconName: "wifi",
  });
  if (!confirmed) return;

  const button = $("discovery-start");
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
    syncSettingsUi();
  }
});

$("discovery-stop").addEventListener("click", async () => {
  const button = $("discovery-stop");
  setBusy(button, true, "Fermeture…");
  try {
    await api("/api/discovery", { action: "stop" });
    toast("Wi-Fi refermé, filtrage réactivé ✅", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
    syncSettingsUi();
  }
});

$("router-login").addEventListener("click", async () => {
  const button = $("router-login");
  setBusy(button, true, "Connexion…");
  try {
    await api("/api/router/login", {});
    toast("Connexion à la box rétablie ✅", "success");
    haptic("success");
    await refresh({ silent: true });
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
    syncSettingsUi();
  }
});

$("router-logout").addEventListener("click", async () => {
  const confirmed = await confirmDialog({
    title: "Déconnecter la box ?",
    message: "La surveillance sera suspendue et MacGuard ne pourra plus lire ni modifier les appareils jusqu'à la prochaine connexion.",
    confirmText: "Déconnecter",
    danger: true,
    iconName: "logout",
  });
  if (!confirmed) return;

  const button = $("router-logout");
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
    syncSettingsUi();
  }
});

/* ------------------------------------------------------------------ Mots de passe */

function hideCredentials() {
  $("credentials").hidden = true;
  $("credentials").textContent = "";
  const button = $("reveal-credentials");
  button.setAttribute("aria-expanded", "false");
  setButtonContent(button, "show", "key", "Afficher les mots de passe");
  if (state.credentialsTimer) {
    window.clearTimeout(state.credentialsTimer);
    state.credentialsTimer = null;
  }
}

$("reveal-credentials").addEventListener("click", async () => {
  const box = $("credentials");
  const button = $("reveal-credentials");

  if (!box.hidden) {
    hideCredentials();
    return;
  }

  setBusy(button, true, "Chargement…");
  try {
    const credentials = await api("/api/credentials");
    const lines = [
      credentials.web_password_hidden
        ? "Mot de passe MacGuard : masqué (interface accessible depuis le réseau)"
        : `Interface MacGuard : ${credentials.web_password || "(non défini)"}`,
      `Utilisateur de la box : ${credentials.router_username || "(non défini)"}`,
      credentials.router_password_hidden
        ? "Mot de passe de la box : masqué (interface accessible depuis le réseau)"
        : `Mot de passe de la box : ${credentials.router_password || "(non défini)"}`,
    ];
    box.textContent = lines.join("\n");
    box.hidden = false;
    button.setAttribute("aria-expanded", "true");
    setButtonContent(button, "hide", "eye-off", "Masquer les mots de passe");
    toast("Mots de passe affichés pendant 30 secondes.", "warning");
    haptic("warning");

    if (state.credentialsTimer) window.clearTimeout(state.credentialsTimer);
    state.credentialsTimer = window.setTimeout(hideCredentials, 30000);
  } catch (error) {
    if (!error.auth) toast(humanError(error.message), "error");
    haptic("error");
  } finally {
    setBusy(button, false);
    if (!box.hidden) {
      button.setAttribute("aria-expanded", "true");
      setButtonContent(button, "hide", "eye-off", "Masquer les mots de passe");
    }
  }
});

/* ------------------------------------------------------------------ Installation PWA */

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.installPrompt = event;
  const button = $("install-button-2");
  if (button) button.hidden = false;
});

$("install-button-2").addEventListener("click", async () => {
  if (!state.installPrompt) return;
  const button = $("install-button-2");
  setBusy(button, true, "Installation…");
  try {
    state.installPrompt.prompt();
    await state.installPrompt.userChoice;
    state.installPrompt = null;
    button.hidden = true;
  } catch (_) {
    toast("L'installation n'a pas pu démarrer. Utilisez le menu du navigateur.", "warning");
  } finally {
    setBusy(button, false);
  }
});

window.addEventListener("appinstalled", () => {
  state.installPrompt = null;
  const button = $("install-button-2");
  if (button) button.hidden = true;
  toast("MacGuard a été installé ✅", "success");
});

/* ------------------------------------------------------------------ Cycle de vie */

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && !$("app").hidden) {
    refresh({ silent: true }).catch(() => {});
  }
});

window.addEventListener("online", () => {
  if (!$("app").hidden) refresh({ silent: true }).catch(() => {});
});

window.addEventListener("offline", () => {
  toast("Vous êtes hors ligne. Vérifiez votre connexion Wi-Fi.", "warning");
});

/* ------------------------------------------------------------------ Démarrage */

function applyInitialView() {
  const view = String(new URLSearchParams(window.location.search).get("vue") || "").toLowerCase();
  const filters = {
    tous: "all",
    autorises: "allowed",
    bloques: "blocked",
    attente: "pending",
  };
  const filter = filters[view];
  if (!filter) return;

  state.filter = filter;
  $$(".chip").forEach((chip) => {
    const active = chip.dataset.filter === filter;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  });
}

async function boot() {
  applyInitialView();
  try {
    await refresh();
    showApp();
  } catch (error) {
    if (error && error.auth) {
      showLogin();
    } else {
      showLogin("Impossible de contacter MacGuard. Vérifiez que le serveur est lancé.");
    }
  }
}
boot();


