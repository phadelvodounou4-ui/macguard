/* MacGuard — noyau de l'interface : API, formats, retours visuels. */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function norm(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function icon(name, cls = "") {
  return `<svg class="ic ${cls}" aria-hidden="true" focusable="false"><use href="#i-${esc(name)}"></use></svg>`;
}

/* ------------------------------------------------------------------ API */

export async function api(path, body, { authRedirect = true } = {}) {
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
  } catch {
    throw new Error("Impossible de joindre le serveur. Vérifiez que MacGuard est bien lancé.");
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 401 && authRedirect) {
    const error = new Error((data && data.error) || "Session expirée. Reconnectez-vous.");
    error.auth = true;
    throw error;
  }
  if (!response.ok) {
    throw new Error((data && data.error) || `Erreur ${response.status}.`);
  }
  return data || {};
}

export function humanError(message) {
  const text = String(message || "").trim();
  if (/injoignable|impossible de joindre|connexion refus|connection|timed out|timeout/i.test(text)) {
    return "Impossible de joindre la box. Vérifiez qu'elle est allumée et connectée.";
  }
  return text || "Une erreur est survenue.";
}

/* ------------------------------------------------------------------ formats */

function toDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    const date = new Date(value > 1e12 ? value : value * 1000);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const text = String(value).trim();
  const date = new Date(text.includes("T") ? text : text.replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value) {
  const date = toDate(value);
  if (!date) return String(value ?? "");
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function formatDateTime(value) {
  const date = toDate(value);
  if (!date) return String(value ?? "");
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

export function formatTime(value) {
  const date = toDate(value);
  if (!date) return "";
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(date);
}

export function ago(value) {
  const date = toDate(value);
  if (!date) return "";
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return "à l'instant";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 31) return `il y a ${days} j`;
  return formatDate(date);
}

export function remaining(seconds) {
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

export function formatBytes(value) {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number) || number <= 0) return "0 o";
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let size = number;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  const digits = size >= 100 || index === 0 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(digits).replace(".", ",")} ${units[index]}`;
}

export function validateMac(raw) {
  const value = String(raw ?? "").trim();
  if (!value) {
    return { valid: false, message: "Saisissez l'adresse MAC de l'appareil." };
  }
  if (!/^[0-9a-fA-F:\-\s]+$/.test(value)) {
    return { valid: false, message: "Utilisez uniquement des chiffres et les lettres A à F." };
  }
  const digits = value.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (digits.length < 12) {
    return {
      valid: false,
      message: `Adresse incomplète : ${digits.length}/12 caractères. Format attendu : AA:BB:CC:DD:EE:FF.`,
    };
  }
  if (digits.length > 12) {
    return { valid: false, message: "Adresse trop longue : elle doit contenir exactement 12 caractères." };
  }
  return { valid: true, mac: digits.match(/.{2}/g).join(":"), message: "Adresse MAC valide." };
}

export function formatMac(raw) {
  const digits = String(raw ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase().slice(0, 12);
  if (digits.length === 12) return digits.match(/.{2}/g).join(":");
  if (digits.length > 2) return digits.match(/.{1,2}/g).join(":");
  return digits;
}

export function toLocalInput(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/* ------------------------------------------------------------------ retours */

export function haptic(kind = "light") {
  if (!("vibrate" in navigator)) return;
  const patterns = { light: 8, success: [10, 40, 10], warning: [16, 50, 16], error: 30 };
  try { navigator.vibrate(patterns[kind] || 8); } catch { /* ignoré */ }
}

const TOAST_ICONS = { success: "circle-check", warning: "alert-triangle", error: "circle-x", info: "info" };

export function toast(message, variant = "info", { duration = 4200 } = {}) {
  const region = $("#toasts");
  if (!region) return;
  while (region.children.length >= 4) region.firstElementChild.remove();

  const node = document.createElement("div");
  node.className = `toast ${variant}`;
  node.setAttribute("role", variant === "error" ? "alert" : "status");
  node.innerHTML = `${icon(TOAST_ICONS[variant] || "info")}<span class="toast-msg">${esc(message)}</span><button class="toast-close" type="button" aria-label="Fermer la notification">${icon("x")}</button>`;
  region.append(node);

  let closed = false;
  let timer = null;
  const dismiss = () => {
    if (closed) return;
    closed = true;
    if (timer) window.clearTimeout(timer);
    node.style.opacity = "0";
    node.style.transform = "translateY(6px)";
    node.style.transition = "opacity .2s, transform .2s";
    window.setTimeout(() => node.remove(), 220);
  };

  node.querySelector(".toast-close")?.addEventListener("click", dismiss);
  if (duration > 0) timer = window.setTimeout(dismiss, duration);
}

export function setBusy(button, busy, label = "Envoi…") {
  if (!button) return;
  if (busy) {
    if (!button.dataset.label) button.dataset.label = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner" style="width:16px;height:16px;border-width:2px"></span><span>${esc(label)}</span>`;
  } else {
    button.disabled = false;
    if (button.dataset.label) {
      button.innerHTML = button.dataset.label;
      delete button.dataset.label;
    }
  }
}

/* ------------------------------------------------------------------ modales */

let confirmResolver = null;
let promptResolver = null;

export function confirmDialog({ title, message = "", confirmText = "Confirmer", cancelText = "Annuler", tone = "danger", iconName = "alert-triangle" }) {
  const dialog = $("#dlg-confirm");
  $("#confirm-title").textContent = title;
  $("#confirm-text").textContent = message;
  $("#confirm-ok").textContent = confirmText;
  $("#confirm-cancel").textContent = cancelText;
  $("#confirm-ok").className = `btn ${tone === "danger" ? "danger" : "primary"}`;
  const badge = $("#confirm-icon");
  badge.className = `modal-icon ${tone}`;
  badge.innerHTML = icon(iconName);

  return new Promise((resolve) => {
    confirmResolver = resolve;
    $("#confirm-ok").onclick = () => dialog.close("ok");
    $("#confirm-cancel").onclick = () => dialog.close("cancel");
    dialog.addEventListener("close", () => {
      if (confirmResolver) {
        confirmResolver(dialog.returnValue === "ok");
        confirmResolver = null;
      }
    }, { once: true });
    dialog.showModal();
    $("#confirm-ok").focus();
  });
}

export function promptDialog({ title, message = "", value = "", placeholder = "", confirmText = "Enregistrer" }) {
  const dialog = $("#dlg-prompt");
  $("#prompt-title").textContent = title;
  $("#prompt-text").textContent = message;
  const input = $("#prompt-input");
  input.value = value;
  input.placeholder = placeholder;

  return new Promise((resolve) => {
    promptResolver = resolve;
    $("#prompt-form").onsubmit = (event) => {
      event.preventDefault();
      dialog.close("ok");
    };
    dialog.addEventListener("close", () => {
      if (promptResolver) {
        const accepted = dialog.returnValue === "ok";
        promptResolver(accepted ? input.value.trim() : null);
        promptResolver = null;
      }
    }, { once: true });
    dialog.showModal();
    input.focus();
    input.select();
  });
}

export function closeOnBackdrop() {
  $$("dialog.modal").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close("cancel");
    });
  });
}
