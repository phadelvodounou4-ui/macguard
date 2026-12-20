/* ==========================================================================
   MacGuard — composants d'interface réutilisables
   Aucune dépendance. Chargé avant app.js.
   ========================================================================== */

"use strict";

(function () {
  const $ = (id) => document.getElementById(id);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  /* ------------------------------------------------------------------ Texte */
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[char]));
  }

  function normalizeText(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  /* ------------------------------------------------------------------ Icônes */
  function icon(name, className = "") {
    const safeName = String(name || "info").replace(/[^a-z0-9-]/g, "");
    return `<svg class="icon${className ? " " + className : ""}" aria-hidden="true" focusable="false"><use href="#i-${safeName}"></use></svg>`;
  }

  /* ------------------------------------------------------------------ Haptique */
  function haptic(kind = "light") {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
      return;
    }
    const patterns = {
      light: 10,
      medium: 18,
      success: [12, 35, 12],
      error: [30, 45, 30],
    };
    try {
      navigator.vibrate(patterns[kind] || 10);
    } catch (_) {
      /* La vibration n'est pas critique. */
    }
  }

  /* ------------------------------------------------------------------ Toasts */
  function toast(message, variant = "info", options = {}) {
    const region = $("toast-region");
    if (!region) return () => {};

    const allowed = ["success", "error", "warning", "info"];
    const kind = allowed.includes(variant) ? variant : "info";
    const iconNames = {
      success: "circle-check",
      error: "circle-x",
      warning: "alert-triangle",
      info: "info",
    };

    // On garde au maximum quatre notifications visibles.
    const existing = $$(".toast", region);
    if (existing.length >= 4) existing[0].remove();

    const element = document.createElement("div");
    element.className = `toast toast-${kind}`;
    element.setAttribute("role", kind === "error" ? "alert" : "status");
    element.innerHTML = `
      <span class="toast-icon">${icon(iconNames[kind])}</span>
      <span class="toast-text">${escapeHtml(message)}</span>
      <button class="toast-close" type="button" aria-label="Fermer la notification">${icon("x")}</button>
    `;
    region.append(element);

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      element.classList.remove("is-visible");
      element.classList.add("is-leaving");
      window.setTimeout(() => element.remove(), 220);
    };

    element.querySelector(".toast-close")?.addEventListener("click", close);
    requestAnimationFrame(() => element.classList.add("is-visible"));

    const duration = Number(options.duration ?? (kind === "error" || kind === "warning" ? 7000 : 4500));
    if (duration > 0) window.setTimeout(close, duration);

    return close;
  }

  /* ------------------------------------------------------------------ Boutons occupés */
  function setBusy(button, busy, label = "Envoi…") {
    if (!button) return;

    if (busy) {
      if (button.dataset.busy === "1") return;
      button.dataset.busy = "1";
      button.dataset.originalHtml = button.innerHTML;
      button.dataset.wasDisabled = button.disabled ? "1" : "0";
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${escapeHtml(label)}</span>`;
      return;
    }

    if (button.dataset.busy !== "1") return;
    button.innerHTML = button.dataset.originalHtml || "";
    button.disabled = button.dataset.wasDisabled === "1";
    delete button.dataset.originalHtml;
    delete button.dataset.wasDisabled;
    delete button.dataset.busy;
    button.removeAttribute("aria-busy");
  }

  /* ------------------------------------------------------------------ Modale de confirmation */
  function confirmDialog({
    title = "Confirmation",
    message = "",
    confirmText = "Confirmer",
    cancelText = "Annuler",
    danger = true,
    iconName = null,
  } = {}) {
    const dialog = $("confirm-modal");
    if (!dialog) return Promise.resolve(false);

    const iconBox = $("confirm-icon");
    const ok = $("confirm-ok");
    const cancel = $("confirm-cancel");

    $("confirm-title").textContent = title;
    $("confirm-text").textContent = message;
    cancel.textContent = cancelText;
    ok.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;
    ok.innerHTML = `${icon(iconName || (danger ? "alert-triangle" : "check"))}<span>${escapeHtml(confirmText)}</span>`;
    iconBox.className = `modal-icon ${danger ? "modal-icon-danger" : "modal-icon-primary"}`;
    iconBox.innerHTML = icon(iconName || (danger ? "alert-triangle" : "check"));

    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        dialog.close();
        resolve(value);
      };

      ok.onclick = () => finish(true);
      cancel.onclick = () => finish(false);
      dialog.oncancel = (event) => {
        event.preventDefault();
        finish(false);
      };
      dialog.onclick = (event) => {
        if (event.target === dialog) finish(false);
      };
      dialog.onclose = () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      };

      dialog.showModal();
      requestAnimationFrame(() => cancel.focus());
    });
  }

  /* ------------------------------------------------------------------ Modale de saisie */
  function promptDialog({
    title = "Saisie",
    message = "",
    value = "",
    placeholder = "",
    confirmText = "Enregistrer",
    cancelText = "Annuler",
    label = "Nom",
  } = {}) {
    const dialog = $("prompt-modal");
    if (!dialog) return Promise.resolve(null);

    const form = $("prompt-form");
    const input = $("prompt-input");
    const cancel = $("prompt-cancel");

    $("prompt-title").textContent = title;
    $("prompt-text").textContent = message;
    $("prompt-ok").innerHTML = `${icon("check")}<span>${escapeHtml(confirmText)}</span>`;
    cancel.textContent = cancelText;
    const labelElement = dialog.querySelector('label[for="prompt-input"]');
    if (labelElement) labelElement.textContent = label;
    input.value = value || "";
    input.placeholder = placeholder || "";

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        dialog.close();
        resolve(result);
      };

      form.onsubmit = (event) => {
        event.preventDefault();
        finish(input.value);
      };
      cancel.onclick = () => finish(null);
      dialog.oncancel = (event) => {
        event.preventDefault();
        finish(null);
      };
      dialog.onclick = (event) => {
        if (event.target === dialog) finish(null);
      };
      dialog.onclose = () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      };

      dialog.showModal();
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    });
  }

  /* ------------------------------------------------------------------ Validation MAC */
  function validateMac(raw) {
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
      return {
        valid: false,
        message: "Adresse trop longue : elle doit contenir exactement 12 caractères.",
      };
    }

    return {
      valid: true,
      mac: digits.match(/.{2}/g).join(":"),
      message: "Adresse valide.",
    };
  }

  function formatMac(raw) {
    const digits = String(raw ?? "").replace(/[^0-9a-fA-F]/g, "").toUpperCase().slice(0, 12);
    if (digits.length === 12) return digits.match(/.{2}/g).join(":");
    if (digits.length > 2) return digits.match(/.{1,2}/g).join(":");
    return digits;
  }

  /* ------------------------------------------------------------------ Dates et volumes */
  function toDate(value) {
    if (value === null || value === undefined || value === "") return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatDate(value) {
    const date = toDate(value);
    if (!date) return String(value ?? "");
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  function formatDateTime(value) {
    const date = toDate(value);
    if (!date) return String(value ?? "");
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function formatBytes(value) {
    const number = Number(value ?? 0);
    if (!Number.isFinite(number) || number <= 0) return "0 o";
    const units = ["o", "Ko", "Mo", "Go", "To"];
    const index = Math.min(Math.floor(Math.log(number) / Math.log(1024)), units.length - 1);
    const size = number / (1024 ** index);
    const digits = size >= 100 || index === 0 ? 0 : size >= 10 ? 1 : 2;
    return `${size.toFixed(digits).replace(".", ",")} ${units[index]}`;
  }

  window.UI = {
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
  };
})();

/* --------------------------------------------------------------------------
   Disposition « bureau » : sur grand écran, les panneaux latéraux (réglages,
   consommation, journal) sont ouverts d'emblée. Un clic de l'utilisateur sur
   un panneau fait foi : on ne le rouvre plus automatiquement.
   -------------------------------------------------------------------------- */
(function () {
  const PANELS = ["settings-panel", "traffic-panel", "journal-panel"];
  const wide = window.matchMedia("(min-width: 1100px)");
  const touched = new Set();

  function openPanels() {
    if (!wide.matches) return;
    PANELS.forEach((id) => {
      const panel = document.getElementById(id);
      if (panel && !touched.has(id)) panel.open = true;
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    PANELS.forEach((id) => {
      const summary = document.querySelector(`#${id} > summary`);
      if (summary) summary.addEventListener("click", () => touched.add(id));
    });
    openPanels();
  });
  wide.addEventListener("change", openPanels);
})();
