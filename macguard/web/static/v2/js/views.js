/* MacGuard — rendu des douze vues (accessible, lisible, mobile-friendly). */

import { esc, icon, norm, formatDate, formatDateTime, formatTime, ago, remaining, formatBytes } from "./core.js";
import { store } from "./store.js";

const CLOSED = new Set(["blocked", "denied", "removed"]);

const STATUS = {
  pending: { label: "En attente", tone: "warning", icon: "clock" },
  allowed: { label: "Autorisé", tone: "success", icon: "check" },
  expired: { label: "Fin d'accès", tone: "warning", icon: "clock" },
  blocked: { label: "Bloqué", tone: "danger", icon: "ban" },
  denied: { label: "Refusé", tone: "danger", icon: "circle-x" },
  removed: { label: "Retiré", tone: "neutral", icon: "rotate-ccw" },
};

const EVENTS = {
  detected: { label: "Appareil détecté", icon: "search", tone: "warning" },
  allowed: { label: "Appareil autorisé", icon: "check", tone: "success" },
  denied: { label: "Appareil refusé", icon: "x", tone: "danger" },
  removed: { label: "Appareil retiré", icon: "trash", tone: "danger" },
  blocked: { label: "Appareil bloqué", icon: "ban", tone: "danger" },
  expired: { label: "Fin d'accès atteinte", icon: "clock", tone: "warning" },
  limit_reached: { label: "Limite atteinte", icon: "alert-triangle", tone: "warning" },
  error: { label: "Erreur", icon: "alert-triangle", tone: "danger" },
  info: { label: "Information", icon: "info", tone: "info" },
  tethering: { label: "Partage de connexion", icon: "zap", tone: "warning" },
};

/* ------------------------------------------------------------------ outils */

function ssidFound(data, ssid) {
  return (data?.router?.ssids || []).find((item) => item.internal === ssid);
}

function ssidName(data, ssid) {
  return ssidFound(data, ssid)?.name || ssid || "Réseau inconnu";
}

function bandLabel(band) {
  const text = String(band || "").toLowerCase();
  if (text.includes("2.4") || text.includes("2,4")) return "2,4 GHz";
  if (text.includes("5")) return "5 GHz";
  return band || "";
}

function ssidLabel(data, ssid) {
  const found = ssidFound(data, ssid);
  const name = found?.name || ssid || "Réseau inconnu";
  const band = found ? bandLabel(found.band) : "";
  return band ? `${name} · ${band}` : name;
}

function deviceKey(device) {
  return `${device?.mac || ""}|${device?.ssid || ""}`;
}

function buildItems(data) {
  const dbIndex = new Map((data?.devices || []).map((device) => [deviceKey(device), device]));
  const expirationIndex = new Map((data?.expirations || []).map((item) => [deviceKey(item), item]));
  const items = [];
  const seen = new Set();

  const push = (device, status, record) => {
    const key = deviceKey(device);
    if (seen.has(key)) return;
    const rawStatus = String(device.status || "").toLowerCase();
    const item = {
      key,
      mac: device.mac || "",
      ssid: device.ssid || "",
      name: String(device.name || "").trim(),
      vendor: String(device.vendor || "").trim(),
      ip: String(device.ip_address || "").trim(),
      status,
      online: device.connected === true || rawStatus === "online",
      firstSeen: record?.first_seen || device.first_seen || "",
      lastSeen: record?.last_seen || device.last_seen || "",
      isPrivateMac: Boolean(device.is_private_mac),
      isRoaming: Boolean(device.is_roaming),
      authorizedBands: Array.isArray(device.authorized_bands) ? device.authorized_bands : [],
      ssidText: ssidLabel(data, device.ssid || ""),
      expiration: status === "allowed" || status === "expired" ? expirationIndex.get(key) || null : null,
    };
    seen.add(key);
    items.push(item);
  };

  for (const device of data?.pending || []) push(device, "pending", dbIndex.get(deviceKey(device)));
  for (const device of data?.authorized || []) push(device, "allowed", dbIndex.get(deviceKey(device)));
  for (const device of data?.devices || []) {
    if (CLOSED.has(device.status) || device.status === "expired") push(device, device.status, device);
  }
  for (const expiration of data?.expirations || []) {
    const key = deviceKey(expiration);
    if (seen.has(key)) continue;
    const record = dbIndex.get(key);
    push({
      mac: expiration.mac,
      ssid: expiration.ssid,
      name: expiration.name || record?.name || "",
      vendor: expiration.vendor || record?.vendor || "",
      status: "",
    }, expiration.expired ? "expired" : "allowed", record);
  }

  const order = { pending: 0, allowed: 1, expired: 2, blocked: 3, denied: 4, removed: 5 };
  items.sort((a, b) => {
    const diff = (order[a.status] ?? 9) - (order[b.status] ?? 9);
    if (diff !== 0) return diff;
    if (a.status === "allowed" && a.online !== b.online) return a.online ? -1 : 1;
    return (a.name || a.mac).localeCompare(b.name || b.mac, "fr", { sensitivity: "base" });
  });
  return items;
}

function filtered(items, query, extra = () => true) {
  const needle = norm(query);
  return items.filter((item) => {
    if (!extra(item)) return false;
    if (!needle) return true;
    return norm(`${item.name} ${item.mac} ${item.vendor} ${item.ssidText} ${item.ip}`).includes(needle);
  });
}

function deviceIcon(item) {
  const name = norm(item.name);
  if (/television|tv|ecran|console|playstation|xbox|nintendo|chromecast|fire ?stick|apple ?tv|decodeur/.test(name)) return "tv";
  const haystack = norm(`${item.name} ${item.vendor}`);
  if (/iphone|android|samsung|phone|mobile|telephone|tecno|xiaomi|huawei|oppo|vivo|redmi|pixel/.test(haystack)) return "smartphone";
  if (/\bpc\b|desktop|windows|intel|ordinateur|laptop|macbook|lenovo|asus|dell|imac|\bhp\b/.test(haystack)) return "monitor";
  return "wifi";
}

function statusBadge(status) {
  const info = STATUS[status] || STATUS.removed;
  return `<span class="badge ${info.tone}">${icon(info.icon)}${esc(info.label)}</span>`;
}

function actionBtn(action, item, label, iconName, variant = "ghost") {
  return `<button class="btn ${variant} sm" type="button" data-action="${action}"
    data-mac="${esc(item.mac)}" data-ssid="${esc(item.ssid)}" data-name="${esc(item.name)}"
    aria-label="${esc(label)} ${esc(item.name || item.mac)}">
    ${icon(iconName)}<span>${esc(label)}</span></button>`;
}

function menuItem(action, item, label, iconName, tone = "") {
  return `<button class="menu-item ${tone}" type="button" role="menuitem" data-action="${action}"
    data-mac="${esc(item.mac)}" data-ssid="${esc(item.ssid)}" data-name="${esc(item.name)}">
    ${icon(iconName)}<span>${esc(label)}</span></button>`;
}

function actionMenu(item, bodyHtml) {
  return `<details class="action-menu">
    <summary class="btn ghost sm" aria-label="Plus d'actions pour ${esc(item.name || item.mac)}" title="Plus d'actions">
      ${icon("more")}<span>Actions</span>
    </summary>
    <div class="menu-pop" role="menu">${bodyHtml}</div>
  </details>`;
}

function deviceActions(item) {
  if (item.status === "pending") {
    return `<div class="action-group">
      ${actionBtn("allow", item, "Autoriser", "check", "success-soft")}
      <span class="action-sep" aria-hidden="true"></span>
      ${actionBtn("deny", item, "Refuser", "x", "danger-soft")}
    </div>`;
  }
  if (item.status === "allowed") {
    const items = menuItem("forfait", item, "Activer un forfait 24h/48h", "clock")
      + menuItem("rename", item, "Renommer", "pencil")
      + '<hr class="menu-sep">'
      + menuItem("block", item, "Bloquer cet appareil", "ban", "warn")
      + menuItem("remove", item, "Retirer de la liste", "trash", "danger");
    return `<div class="action-group">
      ${actionBtn("expiration", item, "Fin d'accès", "clock", "ghost")}
      ${actionMenu(item, items)}
    </div>`;
  }
  if (item.status === "expired") {
    const items = menuItem("expiration", item, "Modifier la fin d'accès", "clock")
      + menuItem("forfait", item, "Nouveau forfait 24h/48h", "clock")
      + '<hr class="menu-sep">'
      + menuItem("block", item, "Bloquer cet appareil", "ban", "danger");
    return `<div class="action-group">
      ${actionBtn("restore", item, "Réautoriser", "rotate-ccw", "success-soft")}
      ${actionMenu(item, items)}
    </div>`;
  }
  return actionBtn("restore", item, "Réautoriser", "rotate-ccw", "ghost");
}

function avatar(item) {
  const tone = item.status === "allowed" ? "success" : item.status === "pending" ? "warning" : CLOSED.has(item.status) ? "danger" : "neutral";
  return `<span class="avatar ${tone}">${icon(deviceIcon(item))}</span>`;
}

function deviceCell(item) {
  const extra = [item.vendor, item.ip].filter(Boolean).join(" · ");
  return `<div class="device-line">${avatar(item)}<div>
    <div class="cell-main">${esc(item.name || "Appareil sans nom")}</div>
    <div class="cell-sub mono">${esc(item.mac)}<button class="copy-mini" type="button" data-action="copy-mac" data-mac="${esc(item.mac)}" title="Copier l'adresse MAC" aria-label="Copier l'adresse MAC ${esc(item.mac)}">${icon("copy")}</button>${extra ? ` · ${esc(extra)}` : ""}</div>
  </div></div>`;
}

function expirationCell(item) {
  const expiration = item.expiration;
  if (!expiration) return '<span class="muted">Permanent</span>';
  const forfait = Boolean(expiration.forfait);
  const when = forfait
    ? `valable jusqu'au ${formatDateTime(expiration.expires_at)}`
    : formatDateTime(expiration.expires_at);
  const label = forfait
    ? `${icon("clock")}Reste ${esc(remaining(expiration.remaining_seconds))}`
    : `${icon("clock")}${esc(remaining(expiration.remaining_seconds))}`;
  const sub = forfait
    ? `Forfait ${(Number(expiration.budget_seconds || 0) / 3600).toFixed(0)} h · ${esc(when)}`
    : `${esc(when)}`;
  if (expiration.expired || expiration.consumed) {
    return `<span class="badge warning">${icon("clock")}Expirée</span>
      <div class="cell-sub">${esc(when)}</div>`;
  }
  return `<span class="badge outline">${label}</span>
    <div class="cell-sub">${sub}</div>`;
}

function searchBar(view, value, placeholder = "Rechercher un appareil…") {
  return `<div class="search">
    ${icon("search")}
    <input type="search" id="search-${view}" data-search="${view}" value="${esc(value)}"
      placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off">
    ${value ? `<button class="icon-btn clear" type="button" data-action="clear-search" data-view="${view}" aria-label="Effacer la recherche">${icon("x")}</button>` : ""}
  </div>`;
}

function empty(text, title = "Rien à afficher", action = "") {
  return `<div class="empty">
    <span class="empty-icon">${icon("inbox")}</span>
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${action}
  </div>`;
}

function kpi(label, value, note, iconName, tone = "", href = "", linkLabel = "") {
  return `<article class="kpi">
    <div class="kpi-top">
      <span class="kpi-icon ${tone}">${icon(iconName)}</span>
      ${href ? `<a class="kpi-link" href="${href}">${esc(linkLabel)}</a>` : ""}
    </div>
    <span class="kpi-value">${esc(value)}</span>
    <span class="kpi-label">${esc(label)}</span>
    ${note ? `<span class="kpi-note">${esc(note)}</span>` : ""}
  </article>`;
}

function kv(rows) {
  return `<div class="kv">${rows.map(([key, value]) => `<div>${esc(key)}</div><div class="mono">${value}</div>`).join("")}</div>`;
}

function eventInfo(event) {
  return EVENTS[event.action] || { label: event.action || "Événement", icon: "info", tone: "info" };
}

function eventLine(event, withDate = false) {
  const info = eventInfo(event);
  const meta = [event.name, event.mac, event.ssid ? ssidName(store.data, event.ssid) : ""].filter(Boolean).join(" · ");
  return `<div class="timeline-item">
    <span class="timeline-icon ${info.tone}">${icon(info.icon)}</span>
    <div class="timeline-body">
      <strong>${esc(info.label)}</strong>
      ${event.detail ? `<p>${esc(event.detail)}</p>` : ""}
      ${meta ? `<p class="mono">${esc(meta)}</p>` : ""}
    </div>
    <span class="timeline-time" title="${esc(formatDateTime(event.ts))}">${withDate ? esc(formatDate(event.ts)) : esc(ago(event.ts))}</span>
  </div>`;
}

function capacityBlock(data) {
  const limit = data?.limit || {};
  const used = Number(limit.used || 0);
  const max = Math.max(1, Number(limit.value || 1));
  const percent = Math.min(100, Math.round((used / max) * 100));
  const over = used > max;
  return `<div class="capacity">
    <div class="capacity-row"><span>Places utilisées dans votre limite</span><span><strong>${used}</strong> / ${max}</span></div>
    <div class="progress ${over ? "warn" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${used}" aria-label="Places autorisées utilisées">
      <span style="width:${percent}%"></span>
    </div>
    <p class="hint" style="margin-top:8px">La box accepte jusqu'à ${Number(limit.router_max_per_ssid || 0) || "?"} appareils par bande Wi-Fi (2,4 GHz et 5 GHz).</p>
  </div>`;
}

function viewHead(title, subtitle, actions = "") {
  return `<div class="view-head">
    <div><h2>${esc(title)}</h2><p>${esc(subtitle)}</p></div>
    ${actions ? `<div class="row">${actions}</div>` : ""}
  </div>`;
}

function card(title, body, { sub = "", actions = "", pad = true } = {}) {
  return `<section class="card">
    ${title ? `<div class="card-head"><div><h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ""}</div><span class="spacer"></span>${actions}</div>` : ""}
    <div class="${pad ? "card-body" : ""}">${body}</div>
  </section>`;
}

/* ------------------------------------------------------------------ tableau de bord */

function dashboard(data) {
  const items = buildItems(data);
  const allowed = items.filter((item) => item.status === "allowed");
  const pending = items.filter((item) => item.status === "pending");
  const closed = items.filter((item) => CLOSED.has(item.status));
  const online = allowed.filter((item) => item.online);
  const expirations = [...(data.expirations || [])].sort((a, b) => String(a.expires_at).localeCompare(String(b.expires_at)));
  const upcoming = expirations.filter((item) => !item.expired && !item.consumed).slice(0, 4);
  const router = data.router || {};
  const filter = router.filter || {};

  let nextStep = "";
  if (pending.length) {
    nextStep = `<div class="callout">${icon("search")}
      <p><strong>Prochaine action recommandée :</strong> ${pending.length} nouvel${pending.length > 1 ? "s" : ""} appareil${pending.length > 1 ? "s" : ""} attend${pending.length > 1 ? "ent" : ""} votre accord pour accéder au Wi-Fi.</p>
      <a class="btn primary sm" href="#/decouverte">Examiner maintenant</a></div>`;
  } else if (router.connected === false) {
    nextStep = `<div class="callout">${icon("power")}
      <p><strong>La box n'est pas connectée :</strong> reconnectez MacGuard à votre box pour reprendre la surveillance automatique.</p>
      <a class="btn primary sm" href="#/parametres">Ouvrir les paramètres</a></div>`;
  } else if (data.discovery?.active) {
    nextStep = `<div class="callout">${icon("wifi")}
      <p><strong>Wi-Fi temporairement ouvert :</strong> connectez votre nouvel appareil, puis refermez le Wi-Fi.</p>
      <a class="btn primary sm" href="#/decouverte">Suivre la connexion</a></div>`;
  }

  return `${viewHead("Tableau de bord", "Surveillez qui utilise votre Wi-Fi et gérez les accès en un coup d'œil.")}
    <div class="grid grid-4">
      ${kpi("Appareils autorisés", String(data?.limit?.used ?? allowed.length), `sur ${data?.limit?.value ?? "?"} maximum`, "circle-check", "success", "#/autorises", "Gérer")}
      ${kpi("Connectés maintenant", String(online.length), online.length ? "actifs sur le Wi-Fi" : "aucun appareil actif", "wifi", "info", "#/connectes", "Voir")}
      ${kpi("En attente", String(pending.length), pending.length ? "décision requise" : "tout est à jour", "clock", "warning", "#/decouverte", pending.length ? "Examiner" : "Connecter")}
      ${kpi("Bloqués / retirés", String(closed.length), "appareils écartés", "ban", "danger", "#/autorises", "Voir")}
    </div>

    ${nextStep ? `<div class="section">${nextStep}</div>` : ""}

    <div class="grid grid-aside section">
      <div class="stack" style="gap:16px">
        ${card("Capacité de la box", capacityBlock(data))}
        ${card("Activité récente", (data.events || []).slice(0, 6).map((event) => eventLine(event)).join("") || empty("Aucune action enregistrée pour le moment."), {
          actions: `<a class="btn ghost sm" href="#/historique">Tout voir</a>`,
          pad: true,
        })}
      </div>

      <div class="stack" style="gap:16px">
        ${card("État de la box", kv([
          ["Session", router.connected ? '<span class="badge success">Ouverte</span>' : '<span class="badge danger">Fermée</span>'],
          ["Filtrage", filter.enabled === true ? '<span class="badge success">Actif</span>' : filter.enabled === false ? '<span class="badge warning">Inactif</span>' : "—"],
          ["Mode", filter.policy === "whitelist" ? "Liste blanche (recommandé)" : filter.policy === "blacklist" ? "Liste noire" : "—"],
          ["Surveillance", data.monitor?.enabled ? `Toutes les ${data.monitor.interval || 15} s` : "Suspendue"],
        ]))}
        ${router.error ? `<div class="alert-inline">${icon("alert-triangle")}<span>${esc(router.error)}</span></div>` : ""}

        ${card("Prochaines fins d'accès", upcoming.length
          ? `<div class="list">${upcoming.map((item) => `<div class="list-item">
              <span class="avatar warning">${icon("clock")}</span>
              <div class="list-main"><strong>${esc(item.name || item.mac)}</strong>
              <span>${esc(ssidName(data, item.ssid))} · ${item.forfait ? "Forfait · " : ""}${esc(remaining(item.remaining_seconds))}</span></div>
              <span class="list-side">${esc(formatDateTime(item.expires_at))}</span>
            </div>`).join("")}</div>`
          : `<p class="muted">Aucune coupure programmée pour l'instant.</p>`, {
            actions: `<a class="btn ghost sm" href="#/programmations">Programmer</a>`,
          })}
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ connectés */

function connected(data) {
  const items = buildItems(data);
  const q = store.ui.connectes.q;
  const online = filtered(items, q, (item) => item.status === "allowed" && item.online);
  const pendingOnline = filtered(items, q, (item) => item.status === "pending" && item.online);
  const traffic = data.traffic || {};
  const hasTraffic = Object.keys(traffic).length > 0;

  const rows = [...online, ...pendingOnline];
  const table = rows.length
    ? `<div class="table-wrap"><table class="data">
        <thead><tr><th>Appareil</th><th>Réseau</th><th>État</th>${hasTraffic ? "<th>Trafic</th>" : ""}<th>Dernière activité</th><th class="right">Actions</th></tr></thead>
        <tbody>${rows.map((item) => {
          const sample = traffic[item.mac];
          const act = item.status === "pending"
            ? `<div class="action-group">${actionBtn("allow", item, "Autoriser", "check", "success-soft")}<span class="action-sep" aria-hidden="true"></span>${actionBtn("deny", item, "Refuser", "x", "danger-soft")}</div>`
            : `<div class="action-group">${actionBtn("expiration", item, "Fin d'accès", "clock", "ghost")}${actionMenu(item, menuItem("forfait", item, "Forfait 24h/48h", "clock") + '<hr class="menu-sep">' + menuItem("block", item, "Bloquer", "ban", "danger"))}</div>`;
          return `<tr>
            <td class="td-main">${deviceCell(item)}</td>
            <td data-label="Réseau">${esc(item.ssidText)}</td>
            <td data-label="État">${statusBadge(item.status)}</td>
            ${hasTraffic ? `<td data-label="Trafic" class="nowrap">${sample ? esc(formatBytes(sample.total_bytes)) : "—"}</td>` : ""}
            <td data-label="Dernière activité" class="nowrap muted">${esc(item.lastSeen ? ago(item.lastSeen) : "—")}</td>
            <td class="td-actions"><div class="actions">${act}</div></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>`
    : empty(
      q ? "Aucun appareil connecté ne correspond à votre recherche." : "Aucun appareil autorisé n'est connecté en ce moment.",
      q ? "Aucun résultat" : "Aucune connexion active",
      q ? "" : `<a class="btn ghost sm" href="#/autorises">Voir les appareils autorisés</a>`,
    );

  return `${viewHead("Appareils connectés", "Voyez quels téléphones et ordinateurs utilisent actuellement le Wi-Fi.", `<a class="btn ghost" href="#/autorises">${icon("list-filter")}Tous les autorisés</a>`)}
    <div class="toolbar">${searchBar("connectes", q, "Rechercher parmi les appareils connectés…")}</div>
    ${card("", table, { pad: false })}
    <p class="hint" style="margin-top:12px">Un appareil inconnu est bloqué par la box avant d'apparaître ici : passez par « Connecter un appareil » pour le repérer.</p>`;
}

/* ------------------------------------------------------------------ autorisés */

function authorized(data) {
  const items = buildItems(data);
  const q = store.ui.autorises.q;
  const tab = store.ui.autorises.tab || "active";

  const allowedCount = items.filter((item) => item.status === "allowed").length;
  const expiredCount = items.filter((item) => item.status === "expired").length;
  const closedCount = items.filter((item) => CLOSED.has(item.status)).length;
  const totalNonPending = items.filter((item) => item.status !== "pending").length;

  const visible = filtered(items, q, (item) => {
    if (tab === "active") return item.status === "allowed" || item.status === "expired";
    if (tab === "expired") return item.status === "expired";
    if (tab === "closed") return CLOSED.has(item.status);
    return item.status !== "pending";
  });

  const tabs = [
    ["active", `Autorisés (${allowedCount + expiredCount})`],
    ["expired", `Fin d'accès (${expiredCount})`],
    ["closed", `Bloqués / retirés (${closedCount})`],
    ["all", `Tous (${totalNonPending})`],
  ];

  const table = visible.length
    ? `<div class="table-wrap"><table class="data">
        <thead><tr><th>Appareil</th><th>Statut</th><th>Réseau</th><th>Ajouté le</th><th>Fin d'accès</th><th class="right">Actions</th></tr></thead>
        <tbody>${visible.map((item) => `<tr>
          <td class="td-main">${deviceCell(item)}</td>
          <td data-label="Statut">${statusBadge(item.status)}</td>
          <td data-label="Réseau">${esc(item.ssidText)}${item.isPrivateMac ? `<div class="cell-sub">${icon("alert-triangle")} Adresse privée</div>` : ""}</td>
          <td data-label="Ajouté le" class="nowrap muted">${esc(item.firstSeen ? formatDate(item.firstSeen) : "—")}</td>
          <td data-label="Fin d'accès">${expirationCell(item)}</td>
          <td class="td-actions"><div class="actions">${deviceActions(item)}</div></td>
        </tr>`).join("")}</tbody>
      </table></div>`
    : empty(
      q ? `Aucun appareil ne correspond à « ${q} ».` : "Aucun appareil dans cette catégorie.",
      q ? "Aucun résultat" : "Liste vide",
      q || tab !== "active" ? "" : `<button class="btn primary sm" type="button" data-action="open-add">${icon("plus")}Ajouter un appareil</button>`,
    );

  return `${viewHead("Appareils autorisés", "Gérez la liste des appareils autorisés, programmez une coupure ou débloquez un appareil retiré.",
    `<button class="btn primary" type="button" data-action="open-add">${icon("plus")}Ajouter un appareil</button>`)}
    <div class="toolbar">
      ${searchBar("autorises", q, "Rechercher par nom, adresse MAC ou réseau…")}
      <div class="segmented" role="group" aria-label="Filtrer par statut">
        ${tabs.map(([key, label]) => `<button type="button" data-auth-tab="${key}" aria-pressed="${tab === key}">${esc(label)}</button>`).join("")}
      </div>
    </div>
    ${card("", table, { pad: false })}
    <div class="grid grid-2 section">
      ${card("Limite configurée", `<p class="soft">MacGuard autorise jusqu'à <strong>${esc(data?.limit?.value ?? "?")}</strong> appareils différents. La box limite chaque bande Wi-Fi à <strong>${esc(data?.limit?.router_max_per_ssid ?? "?")}</strong> entrées.</p>
        <p class="hint" style="margin-top:6px">Modifiable à tout moment dans <a href="#/parametres">Paramètres</a>.</p>`)}
      ${card("Comprendre les actions", `<p class="soft"><strong>Fin d'accès</strong> coupe l'accès à une heure précise. <strong>Forfait</strong> donne 24 h de connexion réelle valable 48 h. Un appareil bloqué ou retiré reste visible dans l'onglet <strong>Bloqués / retirés</strong> pour être réautorisé en un clic.</p>`)}
    </div>`;
}

/* ------------------------------------------------------------------ filtrage */

function filtering(data) {
  const router = data.router || {};
  const filter = router.filter || {};
  const enabled = filter.enabled === true;
  const policy = filter.policy || "";
  const limit = data.limit || {};
  const counts = limit.entries_by_ssid || {};
  const maxPerSsid = Number(limit.router_max_per_ssid || 0);

  const ssidRows = (router.ssids || []).map((ssid) => {
    const used = Number(counts[ssid.internal] || 0);
    const percent = maxPerSsid ? Math.min(100, Math.round((used / maxPerSsid) * 100)) : 0;
    return `<tr>
      <td class="td-main"><div class="cell-main">${esc(ssid.name || ssid.internal)}</div><div class="cell-sub mono">${esc(ssid.internal)}</div></td>
      <td data-label="Bande">${esc(bandLabel(ssid.band) || "—")}</td>
      <td data-label="État">${ssid.enabled === false ? '<span class="badge neutral">Désactivé</span>' : '<span class="badge success">Actif</span>'}</td>
      <td data-label="Entrées utilisées" style="min-width:180px"><div class="meter-row"><div class="progress"><span style="width:${percent}%"></span></div><span>${used} / ${maxPerSsid || "?"}</span></div></td>
    </tr>`;
  }).join("");

  const unavailable = !router.connected;

  return `${viewHead("Filtrage MAC", "Activez la protection Wi-Fi et vérifiez le nombre de places restantes par réseau.")}
    ${unavailable ? `<div class="banner danger" style="margin:0 0 16px">${icon("alert-triangle")}<div class="banner-body"><strong>Box non connectée</strong><p>${esc(router.error || "La session d'administration est fermée. Reconnectez la box pour appliquer un changement.")}</p></div><a class="btn ghost sm" href="#/parametres">Se connecter</a></div>` : ""}

    <div class="grid grid-2">
      ${card("Protection du Wi-Fi", `
        <div class="row" style="justify-content:space-between">
          <div>
            <span class="badge ${enabled ? "success" : "warning"}">${icon(enabled ? "shield-check" : "shield")}${enabled ? "Filtrage actif" : "Filtrage désactivé"}</span>
            <p class="hint" style="margin-top:8px">${enabled ? "Seuls les appareils autorisés peuvent rejoindre votre Wi-Fi." : "Attention : n'importe qui ayant le mot de passe Wi-Fi peut se connecter."}</p>
          </div>
          <button class="btn ${enabled ? "danger-soft" : "primary"}" type="button" data-action="toggle-filter" ${unavailable ? "disabled" : ""}>
            ${icon(enabled ? "x" : "shield-check")}${enabled ? "Désactiver" : "Activer"}</button>
        </div>`, { sub: "Filtrage par adresse MAC" })}

      ${card("Mode de filtrage", `
        <div class="row" style="justify-content:space-between">
          <div>
            <span class="badge ${policy === "whitelist" ? "success" : "warning"}">${icon("list-filter")}${policy === "whitelist" ? "Liste blanche" : policy === "blacklist" ? "Liste noire" : "Inconnu"}</span>
            <p class="hint" style="margin-top:8px">${policy === "whitelist"
              ? "Recommandé : seuls vos appareils listés peuvent se connecter."
              : policy === "blacklist" ? "Mode inverse : seuls les appareils listés sont bloqués." : "Le mode n'a pas pu être lu."}</p>
          </div>
          <button class="btn ghost" type="button" data-action="toggle-policy" ${unavailable ? "disabled" : ""}>
            ${icon("rotate-ccw")}${policy === "whitelist" ? "Passer en liste noire" : "Passer en liste blanche"}</button>
        </div>`, { sub: "Liste blanche ou liste noire" })}
    </div>

    <div class="section">
      ${card("Places utilisées par réseau Wi-Fi (SSID)", (router.ssids || []).length
        ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>Réseau</th><th>Bande</th><th>État</th><th>Entrées utilisées</th></tr></thead>
            <tbody>${ssidRows}</tbody></table></div>`
        : empty("Les réseaux Wi-Fi s'afficheront dès que la box sera connectée."), { sub: "Capacité maximale imposée par la box", pad: false })}
    </div>`;
}

/* ------------------------------------------------ connecter un appareil */

function discovery(data) {
  const info = data.discovery || {};
  const active = Boolean(info.active);
  const secs = Number(info.remaining || 0);
  const items = buildItems(data);
  const q = store.ui.decouverte.q;
  const pending = filtered(items, q, (item) => item.status === "pending");

  return `${viewHead("Connecter un appareil", "Ouvrez temporairement le Wi-Fi pour détecter un nouvel appareil, puis autorisez-le en un clic.")}
    <div class="grid grid-aside">
      ${card("Étape 1 — Ouvrir le Wi-Fi temporairement", `
        <p class="soft">Normalement, la box bloque les appareils inconnus avant même de les voir. Ouvrir le Wi-Fi pendant 90 secondes permet au nouvel appareil de se présenter afin que vous puissiez l'autoriser.</p>
        <div class="inline-form" style="margin-top:14px">
          <input type="number" id="discovery-duration" min="10" max="600" step="10" value="90" aria-label="Durée en secondes">
          <span class="suffix">secondes</span>
          <button class="btn ${active ? "ghost" : "primary"}" type="button" data-action="discovery-start" ${active ? "disabled" : ""}>${icon("wifi")}Ouvrir le Wi-Fi</button>
          ${active ? `<button class="btn danger-soft" type="button" data-action="discovery-stop">${icon("x")}Fermer maintenant</button>` : ""}
        </div>
        <p class="hint" id="discovery-countdown" style="margin-top:10px">${active ? `Wi-Fi ouvert : ${esc(secs)} s restantes.` : "Wi-Fi protégé : aucun nouvel appareil inconnu ne peut se connecter."}</p>`,
    { sub: active ? '<span class="badge warning">Ouvert</span>' : '<span class="badge success">Protégé</span>' })}

      ${card("Conseils rapides", `<div class="checklist">
        <div class="check warn">${icon("alert-triangle")}<div><strong>Ouverture temporaire</strong><span>Tout appareil ayant la clé Wi-Fi peut se connecter pendant le compte à rebours.</span></div></div>
        <div class="check">${icon("check")}<div><strong>Fermeture automatique</strong><span>Le filtrage reprend tout seul à la fin, même si vous fermez la page.</span></div></div>
        <div class="check">${icon("info")}<div><strong>Adresse privée</strong><span>Sur iPhone/Android, vérifiez le nom avant d'autoriser car la MAC peut être aléatoire.</span></div></div>
      </div>`)}
    </div>

    <div class="section">
      <div class="section-head"><h3>Étape 2 — Appareils en attente de décision (${pending.length})</h3></div>
      <div class="toolbar">${searchBar("decouverte", q, "Rechercher un appareil en attente…")}</div>
      ${pending.length ? `<div class="table-wrap card"><table class="data">
        <thead><tr><th>Appareil</th><th>Réseau</th><th>Indice</th><th class="right">Décision</th></tr></thead>
        <tbody>${pending.map((item) => `<tr>
          <td class="td-main">${deviceCell(item)}</td>
          <td data-label="Réseau">${esc(item.ssidText)}</td>
          <td data-label="Indice">${item.isPrivateMac ? '<span class="badge warning">Adresse privée</span>' : item.isRoaming ? '<span class="badge info">Déjà vu</span>' : '<span class="badge neutral">Nouveau</span>'}</td>
          <td class="td-actions"><div class="actions"><div class="action-group">${actionBtn("allow", item, "Autoriser", "check", "success-soft")}<span class="action-sep" aria-hidden="true"></span>${actionBtn("deny", item, "Refuser", "x", "danger-soft")}</div></div></td>
        </tr>`).join("")}</tbody></table></div>`
        : empty("Aucun appareil en attente. Ouvrez le Wi-Fi ci-dessus puis connectez l'appareil souhaité.", "Aucun nouvel appareil")}
    </div>`;
}

/* ------------------------------------------------------------------ programmations */

function schedules(data) {
  const expirations = [...(data.expirations || [])].sort((a, b) => String(a.expires_at).localeCompare(String(b.expires_at)));
  const items = buildItems(data);
  const q = store.ui.programmations.q;
  const rows = filtered(expirations.map((expiration) => {
    const record = items.find((item) => item.key === deviceKey(expiration));
    return { ...expiration, name: expiration.name || record?.name || "", ssidText: ssidLabel(data, expiration.ssid), record };
  }), q);
  const allowed = filtered(items, q, (item) => item.status === "allowed" && !item.expiration);

  return `${viewHead("Programmations", "Planifiez l'heure de coupure d'un appareil ou activez un forfait 24 h / 48 h.", `<a class="btn ghost" href="#/autorises">${icon("list-filter")}Voir les autorisés</a>`)}
    <div class="toolbar">${searchBar("programmations", q, "Rechercher un appareil programmé…")}</div>

    ${rows.length ? `<div class="table-wrap card"><table class="data">
      <thead><tr><th>Appareil</th><th>Type</th><th>Réseau</th><th>Fin prévue</th><th>Restant</th><th class="right">Actions</th></tr></thead>
      <tbody>${rows.map((item) => {
        const isForfait = Boolean(item.forfait);
        const ended = Boolean(item.expired || item.consumed);
        const budgetH = (Number(item.budget_seconds || 0) / 3600).toFixed(0);
        const menu = (isForfait ? menuItem("forfait", item, "Réinitialiser le forfait", "rotate-ccw") : "")
          + menuItem("expiration-delete", item, "Supprimer la programmation", "trash", "danger");
        return `<tr>
        <td class="td-main"><div class="device-line"><span class="avatar ${ended ? "neutral" : "warning"}">${icon("clock")}</span>
          <div><div class="cell-main">${esc(item.name || item.mac)}</div><div class="cell-sub mono">${esc(item.mac)}</div></div></div></td>
        <td data-label="Type">${isForfait ? `<span class="badge info">Forfait ${esc(budgetH)} h</span>` : '<span class="badge outline">Date fixe</span>'}</td>
        <td data-label="Réseau">${esc(item.ssidText)}</td>
        <td data-label="Fin prévue" class="nowrap">${esc(formatDateTime(item.expires_at))}</td>
        <td data-label="Restant">${ended ? '<span class="badge neutral">Atteinte</span>' : `<span class="badge warning">${esc(remaining(item.remaining_seconds))}</span>`}</td>
        <td class="td-actions"><div class="actions"><div class="action-group">
          ${actionBtn("expiration", item, "Modifier", "pencil", "ghost")}
          ${actionMenu(item, menu)}
        </div></div></td>
      </tr>`;
      }).join("")}</tbody></table></div>`
      : empty("Aucune coupure programmée pour l'instant. Choisissez un appareil ci-dessous pour fixer une limite.", "Aucune programmation")}

    <div class="section">
      <div class="section-head"><h3>Appareils sans limite (${allowed.length})</h3></div>
      ${allowed.length ? `<div class="table-wrap card"><table class="data">
        <thead><tr><th>Appareil</th><th>Réseau</th><th class="right">Programmer</th></tr></thead>
        <tbody>${allowed.slice(0, 40).map((item) => `<tr>
          <td class="td-main">${deviceCell(item)}</td>
          <td data-label="Réseau">${esc(item.ssidText)}</td>
          <td class="td-actions"><div class="actions"><div class="action-group">
            ${actionBtn("expiration", item, "Fin d'accès", "calendar", "ghost")}
            ${actionBtn("forfait", item, "Forfait 24h/48h", "clock", "success-soft")}
          </div></div></td>
        </tr>`).join("")}</tbody></table></div>`
        : `<p class="muted">Tous les appareils autorisés ont déjà une programmation.</p>`}
    </div>`;
}

/* ------------------------------------------------------------------ surveillance */

function trafficBlock(data) {
  const traffic = data.traffic || {};
  const names = new Map();
  for (const d of data.authorized || []) if (d.mac) names.set(d.mac, d.name || "");
  for (const d of data.devices || []) if (d.mac && !names.get(d.mac)) names.set(d.mac, d.name || "");

  const rows = new Map();
  for (const entry of Object.values(traffic)) {
    if (!entry || !entry.mac) continue;
    rows.set(entry.mac, {
      mac: entry.mac,
      rx: Number(entry.rx_bytes || 0),
      tx: Number(entry.tx_bytes || 0),
      total: Number(entry.total_bytes || 0),
    });
  }
  for (const d of data.authorized || []) {
    if (d.mac && !rows.has(d.mac)) rows.set(d.mac, { mac: d.mac, rx: 0, tx: 0, total: 0 });
  }
  const sorted = [...rows.values()].sort((a, b) => b.total - a.total);
  if (!sorted.length) return `<p class="muted">Aucun appareil mesuré pour le moment.</p>`;

  const maxTotal = Math.max(1, ...sorted.map((r) => r.total));
  return `<div class="traffic-list">${sorted.map((row) => {
    const label = names.get(row.mac) || row.mac;
    const width = row.total > 0 ? Math.max(2, Math.round((row.total / maxTotal) * 100)) : 0;
    return `<div class="traffic-row">
      <div class="traffic-top">
        <div><strong>${esc(label)}</strong> <span class="muted mono" style="font-size:11.5px">${esc(row.mac)}</span></div>
        <div class="traffic-values">
          <span>Reçu <strong>${esc(formatBytes(row.rx))}</strong></span>
          <span>Envoyé <strong>${esc(formatBytes(row.tx))}</strong></span>
          <span>Total <strong>${esc(formatBytes(row.total))}</strong></span>
        </div>
      </div>
      <div class="progress"><span style="width:${width}%"></span></div>
    </div>`;
  }).join("")}</div>`;
}

function monitoring(data) {
  const monitor = data.monitor || {};
  const router = data.router || {};
  const capture = data.capture || {};
  const tethering = data.tethering || {};
  const trafficCount = Object.keys(data.traffic || {}).length;

  const monitorBadge = monitor.enabled
    ? `<span class="badge success">${icon("activity")}Active</span>`
    : `<span class="badge warning">${icon("power")}Suspendue</span>`;

  return `${viewHead("Surveillance réseau", "Vérifiez si MacGuard dialogue bien avec la box et observez la consommation.", `<button class="btn ghost" type="button" data-action="refresh">${icon("refresh")}Actualiser</button>`)}
    <div class="grid grid-2">
      ${card("Surveillance automatique", `
        <div class="row" style="justify-content:space-between;margin-bottom:12px">${monitorBadge}
          <span class="hint">${monitor.enabled ? `Cycle toutes les ${esc(monitor.interval || 15)} s` : "Aucun cycle planifié"}</span></div>
        ${kv([
          ["Dernier passage", monitor.last_run ? `${esc(ago(monitor.last_run))} <span class="muted">(${esc(formatTime(monitor.last_run))})</span>` : "—"],
          ["Intervalle", `${esc(monitor.interval || 15)} secondes`],
          ["Dernière erreur", monitor.last_error ? esc(monitor.last_error) : "Aucune"],
        ])}
        ${monitor.last_error ? `<div class="alert-inline" style="margin-top:12px">${icon("alert-triangle")}<span>${esc(monitor.last_error)}</span></div>` : ""}
        <p class="hint" style="margin-top:12px">La surveillance détecte les appareils et applique vos fins d'accès automatiquement.</p>`)}

      ${card("Session avec la box", `
        ${kv([
          ["Connexion", router.connected ? '<span class="badge success">Ouverte</span>' : '<span class="badge danger">Fermée</span>'],
          ["Session", esc(router.session || "—")],
          ["Filtrage", router.filter?.enabled ? "Actif" : router.filter ? "Inactif" : "—"],
          ["Réseaux lus", `${esc((router.ssids || []).length)}`],
        ])}
        ${router.error ? `<div class="alert-inline" style="margin-top:12px">${icon("alert-triangle")}<span>${esc(router.error)}</span></div>` : ""}
        <div class="row" style="margin-top:14px">
          <button class="btn ghost sm" type="button" data-action="router-login" ${router.connected ? "disabled" : ""}>${icon("power")}Reconnecter</button>
          <button class="btn danger-soft sm" type="button" data-action="router-logout" ${router.connected ? "" : "disabled"}>${icon("logout")}Déconnecter</button>
        </div>`)}

      ${card("Trafic", `
        ${kv([
          ["Source", esc(data.traffic_source || "indisponible")],
          ["Appareils mesurés", esc(String(trafficCount))],
          ["Capture locale", capture.running ? '<span class="badge success">Active</span>' : '<span class="badge neutral">Inactive</span>'],
        ])}
        ${capture.running ? "" : `<p class="hint" style="margin-top:10px">La capture locale sur PC nécessite les droits administrateur.</p>`}
        ${data.traffic_source === "indisponible" ? `<div class="alert-inline warn" style="margin-top:12px">${icon("info")}<span>Cette box ne publie pas ses compteurs de trafic : aucune donnée inventée n'est affichée.</span></div>` : ""}`)}

      ${card("Alerte de consommation élevée", tethering.active
        ? `<div class="alert-inline warn">${icon("zap")}<span><strong>${esc(tethering.name || tethering.mac || "Un appareil")}</strong><br>${esc(tethering.detail || "Consommation anormalement élevée détectée.")}</span></div>`
        : `<p class="soft">Aucune alerte de consommation en cours.</p>
           <p class="hint" style="margin-top:6px">Seuil actuel : ${esc(data.heavy_usage_threshold_mb ?? "—")} Mo par intervalle.</p>`)}
    </div>

    <div class="section">
      ${card("Consommation par appareil", trafficBlock(data), { sub: `Source : ${data.traffic_source || "indisponible"}` })}
    </div>`;
}

/* ------------------------------------------------------------------ historique */

function history(data) {
  const events = store.events.length ? store.events : data.events || [];
  const ui = store.ui.historique;
  const actions = ["all", "allowed", "denied", "blocked", "removed", "expired", "limit_reached", "error"];
  const needle = norm(ui.q);
  const rows = events.filter((event) => {
    if (ui.action !== "all" && event.action !== ui.action) return false;
    if (!needle) return true;
    return norm(`${event.action} ${event.detail} ${event.name} ${event.mac} ${event.ssid}`).includes(needle);
  });

  return `${viewHead("Historique et journaux", `Consultez les ${events.length} dernières actions effectuées sur votre Wi-Fi.`, `<button class="btn ghost" type="button" data-action="reload-events">${icon("refresh")}Recharger</button>`)}
    <div class="toolbar">
      ${searchBar("historique", ui.q, "Rechercher un événement, un nom ou une adresse MAC…")}
      <div class="segmented" role="group" aria-label="Filtrer par type d'événement">
        ${actions.map((action) => `<button type="button" data-event-action="${action}" aria-pressed="${ui.action === action}">${esc(action === "all" ? "Tout" : EVENTS[action]?.label || action)}</button>`).join("")}
      </div>
    </div>
    ${rows.length ? `<div class="card card-pad">${rows.map((event) => eventLine(event, true)).join("")}</div>`
      : empty("Aucun événement ne correspond à ce filtre.", "Aucun résultat")}`;
}

/* ------------------------------------------------------------------ sécurité */

function security(data) {
  const credentials = store.credentials;
  const hidden = credentials ? credentials.web_password_hidden === true : null;
  const https = location.protocol === "https:";
  const lanOnly = data.loopback_only === true;

  const checks = [
    https
      ? { tone: "ok", icon: "shield-check", title: "Connexion chiffrée", text: "L'interface est servie en HTTPS." }
      : { tone: "warn", icon: "alert-triangle", title: "Connexion locale HTTP", text: "N'utilisez l'interface que sur votre réseau Wi-Fi privé ou via un tunnel sécurisé." },
    lanOnly
      ? { tone: "ok", icon: "shield-check", title: "Accès limité à ce PC", text: "Le serveur écoute uniquement sur 127.0.0.1 sans proxy." }
      : { tone: "warn", icon: "wifi", title: "Interface joignable sur le réseau", text: "Utilisez un mot de passe robuste ; les secrets restent masqués à distance." },
    hidden === null
      ? { tone: "warn", icon: "info", title: "Mots de passe protégés", text: "Ils ne sont révélés qu'à la demande et directement depuis ce PC." }
      : hidden
        ? { tone: "ok", icon: "shield-check", title: "Mots de passe masqués à distance", text: "Impossible de les afficher depuis un autre appareil ou un proxy." }
        : { tone: "warn", icon: "eye", title: "Mots de passe affichables ici", text: "Vous êtes en accès direct sur ce PC : l'affichage temporaire est autorisé." },
    { tone: "ok", icon: "lock", title: "Session protégée", text: "Cookie sécurisé HttpOnly, SameSite=Strict, expiration automatique." },
  ];

  return `${viewHead("Utilisateurs & sécurité", "Vérifiez la protection de MacGuard et retrouvez vos mots de passe si besoin.")}
    <div class="grid grid-aside">
      <div class="stack" style="gap:16px">
        ${card("Compte administrateur", `
          <div class="device-line" style="margin-bottom:14px">
            <span class="avatar success">${icon("user")}</span>
            <div><div class="cell-main">Administrateur local</div><div class="cell-sub">Protégé par le mot de passe défini dans votre fichier de configuration.</div></div>
            <span class="spacer" style="flex:1"></span>
            <span class="badge success">${icon("check")}Actif</span>
          </div>
          ${kv([
            ["Authentification", "Mot de passe de l'interface"],
            ["Session", "Cookie HttpOnly · SameSite=Strict"],
            ["Adresse", esc(location.host)],
          ])}
          <div class="row" style="margin-top:16px">
            <button class="btn danger-soft" type="button" data-action="logout">${icon("logout")}Fermer ma session</button>
          </div>
          <p class="hint" style="margin-top:10px">Pour changer ce mot de passe, modifiez <code class="mono">WEB_PASSWORD</code> dans <code class="mono">.env</code> puis redémarrez MacGuard.</p>`)}

        ${card("Posture de sécurité", `<div class="checklist">
          ${checks.map((check) => `<div class="check ${check.tone === "ok" ? "" : check.tone}">${icon(check.icon)}<div><strong>${esc(check.title)}</strong><span>${esc(check.text)}</span></div></div>`).join("")}
        </div>`)}
      </div>

      <div class="stack" style="gap:16px">
        ${card("Mots de passe configurés", `
          <p class="soft">Affiche temporairement les identifiants pendant 30 secondes (disponible uniquement en accès direct sur le PC).</p>
          <div class="row" style="margin-top:12px">
            <button class="btn warning-soft" type="button" data-action="reveal-credentials" aria-expanded="false">${icon("key")}Afficher les mots de passe</button>
          </div>
          <pre id="credentials-box" class="copy-box" style="margin-top:12px;white-space:pre-wrap" hidden></pre>`)}

        ${card("Bonnes pratiques", `<div class="checklist">
          <div class="check">${icon("check")}<div><strong>Mot de passe solide</strong><span>Au moins 12 caractères uniques.</span></div></div>
          <div class="check">${icon("check")}<div><strong>Réseau de confiance</strong><span>N'ouvrez jamais le serveur sur un Wi-Fi public.</span></div></div>
          <div class="check warn">${icon("alert-triangle")}<div><strong>Une seule session box</strong><span>Évitez d'utiliser MacGuard sur le PC et le téléphone exactement en même temps.</span></div></div>
        </div>`)}
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ paramètres */

function settings(data) {
  const limit = Number(data?.limit?.value || 0);
  const threshold = Number(data.heavy_usage_threshold_mb || 10);
  const router = data.router || {};
  const theme = document.documentElement.dataset.theme || "auto";

  return `${viewHead("Paramètres", "Réglez la limite d'appareils, les alertes de consommation et la connexion à la box.")}
    <div class="grid grid-aside">
      <div class="stack" style="gap:16px">
        ${card("Limites et alertes", `<div class="setting-list">
          <div class="setting">
            <div class="setting-info"><h4>Limite d'appareils</h4><p>Nombre maximum d'appareils distincts autorisés (1 à 64).</p></div>
            <div class="setting-control">
              <input type="number" id="limit-input" min="1" max="64" step="1" value="${esc(limit || "")}" aria-label="Limite d'appareils">
              <button class="btn primary sm" type="button" data-action="save-limit">${icon("check")}Enregistrer</button>
            </div>
          </div>
          <div class="setting">
            <div class="setting-info"><h4>Alerte de consommation</h4><p>Prévient si un appareil dépasse ce volume sur un intervalle (sans couper son Wi-Fi).</p></div>
            <div class="setting-control">
              <input type="number" id="threshold-input" min="1" max="10000" step="1" value="${esc(threshold)}" aria-label="Seuil en Mo">
              <span class="suffix">Mo</span>
              <button class="btn primary sm" type="button" data-action="save-threshold">${icon("check")}Enregistrer</button>
            </div>
          </div>
        </div>`)}

        ${card("Connexion à la box", `<div class="setting-list">
          <div class="setting">
            <div class="setting-info"><h4>Session d'administration</h4><p>${router.connected ? "Ouverte : MacGuard peut lire et modifier vos appareils." : "Fermée : la surveillance automatique est en pause."}</p></div>
            <div class="setting-control">
              <span class="badge ${router.connected ? "success" : "danger"}">${icon(router.connected ? "check" : "power")}${router.connected ? "Connectée" : "Fermée"}</span>
              <button class="btn ghost sm" type="button" data-action="router-login" ${router.connected ? "disabled" : ""}>${icon("power")}Connecter</button>
              <button class="btn danger-soft sm" type="button" data-action="router-logout" ${router.connected ? "" : "disabled"}>${icon("logout")}Déconnecter</button>
            </div>
          </div>
          <div class="setting">
            <div class="setting-info"><h4>Surveillance automatique</h4><p>Vérification toutes les ${esc(data.monitor?.interval || 15)} secondes.</p></div>
            <div class="setting-control"><span class="badge ${data.monitor?.enabled ? "success" : "warning"}">${data.monitor?.enabled ? "Active" : "Suspendue"}</span></div>
          </div>
        </div>`)}

        ${card("Application et apparence", `<div class="setting-list">
          <div class="setting">
            <div class="setting-info"><h4>Installer comme application</h4><p>Ajoutez MacGuard à votre bureau ou écran d'accueil pour l'ouvrir en plein écran.</p></div>
            <div class="setting-control">
              <button id="install-btn" class="btn primary sm" type="button" data-action="install" hidden>${icon("download")}Installer</button>
              <span class="hint" id="install-hint">Utilisez le menu de votre navigateur pour installer l'application.</span>
            </div>
          </div>
          <div class="setting">
            <div class="setting-info"><h4>Thème visuel</h4><p>Choisissez entre clair, sombre ou suivi automatique du système.</p></div>
            <div class="setting-control">
              <div class="segmented" role="group" aria-label="Thème">
                ${[["light", "Clair"], ["dark", "Sombre"], ["auto", "Auto"]].map(([value, label]) => `<button type="button" data-theme-choice="${value}" aria-pressed="${theme === value}">${label}</button>`).join("")}
              </div>
            </div>
          </div>
        </div>`)}

        ${card("Ancienne interface", `<div class="row" style="justify-content:space-between">
          <p class="soft">Vous pouvez toujours basculer sur l'interface classique si besoin.</p>
          <a class="btn ghost sm" href="/classic">${icon("external-link")}Ouvrir l'ancienne interface</a>
        </div>`)}
      </div>

      <div class="stack" style="gap:16px">
        ${card("Limite actuelle", `
          <p class="kpi-value">${esc(limit || "?")}</p>
          <p class="kpi-label">appareils autorisés</p>
          ${capacityBlock(data)}`)}
        ${card("Bon à savoir", `<p class="soft">La box limite le nombre d'adresses par réseau Wi-Fi (8 par bande sur ce modèle) : MacGuard vous prévient automatiquement si une bande est pleine.</p>`)}
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ routeur */

function routerInfo(data) {
  const router = data.router || {};
  const filter = router.filter || {};
  const ssids = router.ssids || [];

  return `${viewHead("Informations routeur", "Consultez les réseaux Wi-Fi (SSID) et l'état du filtrage lus directement sur votre box.", `<button class="btn ghost" type="button" data-action="refresh">${icon("refresh")}Relire</button>`)}
    <div class="grid grid-2">
      ${card("Connexion", kv([
        ["État", router.connected ? '<span class="badge success">Connectée</span>' : '<span class="badge danger">Fermée</span>'],
        ["Session", esc(router.session || "—")],
        ["Dernière erreur", router.error ? esc(router.error) : "Aucune"],
      ]))}

      ${card("Filtrage", kv([
        ["Filtrage MAC", filter.enabled ? '<span class="badge success">Actif</span>' : '<span class="badge warning">Inactif</span>'],
        ["Politique", filter.policy === "whitelist" ? "Liste blanche" : filter.policy === "blacklist" ? "Liste noire" : "—"],
        ["Entrées max par SSID", esc(data?.limit?.router_max_per_ssid ?? "—")],
      ]))}
    </div>

    <div class="section">
      ${card("Réseaux Wi-Fi détectés", ssids.length ? `<div class="table-wrap"><table class="data">
        <thead><tr><th>Nom du réseau</th><th>Identifiant technique</th><th>Bande</th><th>État</th></tr></thead>
        <tbody>${ssids.map((ssid) => `<tr>
          <td class="td-main cell-main">${esc(ssid.name || ssid.internal)}</td>
          <td data-label="Identifiant" class="mono muted">${esc(ssid.internal)}</td>
          <td data-label="Bande">${esc(bandLabel(ssid.band) || "—")}</td>
          <td data-label="État">${ssid.enabled === false ? '<span class="badge neutral">Désactivé</span>' : '<span class="badge success">Actif</span>'}</td>
        </tr>`).join("")}</tbody></table></div>`
        : empty("Les réseaux seront listés dès que la box sera connectée.", "Aucun réseau lisible"), { pad: false, sub: `${ssids.length} réseau(x)` })}
    </div>

    <div class="section">
      ${card("Modèle et firmware", `<div class="alert-inline warn">${icon("info")}<span>Ces détails techniques ne sont pas publiés par l'interface de la box : MacGuard n'affiche aucune information inventée.</span></div>`)}
    </div>`;
}

/* ------------------------------------------------------------------ diagnostic */

function diagnostics(data) {
  const router = data.router || {};
  const capture = data.capture || {};
  const monitor = data.monitor || {};
  const issues = [];
  if (router.error) issues.push({ tone: "danger", title: "Box injoignable", text: router.error });
  if (monitor.last_error) issues.push({ tone: "warn", title: "Dernière erreur de surveillance", text: monitor.last_error });
  if (data.traffic_source === "indisponible") issues.push({ tone: "warn", title: "Trafic indisponible", text: "Aucune page de compteurs exploitable sur ce firmware." });
  if (capture.running === false) issues.push({ tone: "warn", title: "Capture locale inactive", text: "Nécessite les droits administrateur sur PC." });

  const captureRows = Object.entries(capture).map(([key, value]) => [key, esc(String(value))]);

  return `${viewHead("Diagnostic & dépannage", "Vérifiez la santé de MacGuard et copiez un rapport technique si besoin.", `
    <button class="btn ghost" type="button" data-action="refresh">${icon("refresh")}Actualiser</button>
    <button class="btn primary" type="button" data-action="copy-report">${icon("copy")}Copier le rapport</button>`)}

    <div class="grid grid-3">
      ${kpi("Serveur MacGuard", "En ligne", location.host, "server", "success")}
      ${kpi("Box", router.connected ? "Connectée" : "Injoignable", router.session || "—", "router", router.connected ? "info" : "danger")}
      ${kpi("Base de données", "Accessible", "données prêtes", "database", "success")}
    </div>

    <div class="grid grid-aside section">
      <div class="stack" style="gap:16px">
        ${card("Points à vérifier", issues.length
          ? `<div class="checklist">${issues.map((issue) => `<div class="check ${issue.tone === "danger" ? "block" : "warn"}">${icon("alert-triangle")}<div><strong>${esc(issue.title)}</strong><span>${esc(issue.text)}</span></div></div>`).join("")}</div>`
          : `<p class="soft">Tout fonctionne normalement.</p>`)}

        ${card("Dernière erreur connue", router.error || monitor.last_error
          ? `<div class="alert-inline">${icon("alert-triangle")}<span>${esc(router.error || monitor.last_error)}</span></div>`
          : `<p class="soft">Aucune erreur enregistrée.</p>`)}

        ${card("Capture locale", captureRows.length ? kv(captureRows) : `<p class="soft">Aucune donnée de capture disponible.</p>`,
          { sub: "Diagnostic de l'analyse réseau" })}
      </div>

      <div class="stack" style="gap:16px">
        ${card("Environnement", kv([
          ["Heure serveur", esc(data.server_time || "—")],
          ["Version", "1.4"],
          ["Protocole", esc(location.protocol.replace(":", ""))],
          ["Source trafic", esc(data.traffic_source || "—")],
          ["Intervalle", `${esc(monitor.interval || 15)} s`],
          ["Accès", data.loopback_only ? "Boucle locale" : "Réseau local / distant"],
        ]))}

        ${card("Raccourcis", `<div class="stack">
          <a class="btn ghost sm" href="#/surveillance">${icon("activity")}Voir la surveillance</a>
          <a class="btn ghost sm" href="#/routeur">${icon("router")}Voir la box</a>
          <a class="btn ghost sm" href="/classic">${icon("external-link")}Ancienne interface</a>
        </div>`)}
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ table des vues */

export const VIEWS = {
  "tableau-de-bord": { title: "Tableau de bord", subtitle: "Vue d'ensemble de votre réseau Wi-Fi", render: dashboard },
  connectes: { title: "Appareils connectés", subtitle: "Qui utilise le Wi-Fi en ce moment", render: connected },
  autorises: { title: "Appareils autorisés", subtitle: "Liste blanche de la box", render: authorized },
  filtrage: { title: "Filtrage MAC", subtitle: "Contrôlez qui peut se connecter", render: filtering },
  decouverte: { title: "Connecter un appareil", subtitle: "Ouvrez le Wi-Fi pour laisser un nouvel appareil se connecter", render: discovery },
  programmations: { title: "Programmations", subtitle: "Fins d'accès automatiques et forfaits", render: schedules },
  surveillance: { title: "Surveillance", subtitle: "État du moteur de surveillance", render: monitoring },
  historique: { title: "Historique", subtitle: "Journal des actions", render: history },
  securite: { title: "Utilisateurs & sécurité", subtitle: "Comptes, secrets et posture", render: security },
  parametres: { title: "Paramètres", subtitle: "Limites, alertes et application", render: settings },
  routeur: { title: "Informations routeur", subtitle: "Ce que MacGuard peut lire", render: routerInfo },
  diagnostic: { title: "Diagnostic", subtitle: "Santé du service et dépannage", render: diagnostics },
};

export function renderView(view, data) {
  const definition = VIEWS[view] || VIEWS["tableau-de-bord"];
  return definition.render(data);
}

export function viewMeta(view) {
  return VIEWS[view] || VIEWS["tableau-de-bord"];
}
