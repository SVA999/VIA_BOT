// VIA — mejoras progresivas del panel (spec 005, ADR-0002).
// Todo funciona sin este archivo; aquí solo se agrega comodidad: menú, hoja de registro, campos por tipo,
// vista previa del monto, avisos, confirmaciones y estado "Guardando…".
(() => {
  "use strict";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const focusable = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  /* ───── Menú lateral (UI-1): abrir/cerrar, Esc, tocar fuera, foco atrapado ───── */
  const nav = $("#nav");
  const scrim = $(".scrim");
  const toggle = $("[data-menu-toggle]");
  let lastFocus = null;

  function openMenu() {
    if (!nav) return;
    lastFocus = document.activeElement;
    nav.classList.add("is-open");
    scrim?.classList.add("is-visible");
    toggle?.setAttribute("aria-expanded", "true");
    $(".nav-link", nav)?.focus();
  }
  function closeMenu() {
    if (!nav?.classList.contains("is-open")) return;
    nav.classList.remove("is-open");
    scrim?.classList.remove("is-visible");
    toggle?.setAttribute("aria-expanded", "false");
    if (location.hash === "#nav") history.replaceState(null, "", location.pathname + location.search);
    (lastFocus || toggle)?.focus();
  }
  toggle?.addEventListener("click", (e) => {
    e.preventDefault();
    nav?.classList.contains("is-open") ? closeMenu() : openMenu();
  });
  $$("[data-menu-close]").forEach((el) => el.addEventListener("click", (e) => { e.preventDefault(); closeMenu(); }));
  scrim?.addEventListener("click", closeMenu);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
    if (e.key === "Tab" && nav?.classList.contains("is-open") && window.matchMedia("(max-width: 1023px)").matches) {
      const items = $$(focusable, nav);
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  if (location.hash === "#nav") openMenu(); // si llegó con #nav (sin JS), se convierte al menú con JS

  /* ───── Hoja de registro (UI-5) ───── */
  const sheet = $("#register-sheet");
  $$("[data-open-register]").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (!sheet?.showModal) return; // sin <dialog>: sigue el enlace a /registrar
      e.preventDefault();
      sheet.showModal();
      $('input[name="amount"]', sheet)?.focus();
    }),
  );
  $$("[data-close-dialog]").forEach((el) => el.addEventListener("click", () => el.closest("dialog")?.close()));
  $$("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); })); // tocar fuera cierra

  /* ───── Formulario de registro (UI-6): campos por tipo y "Hacia" sin la cuenta de "Desde" ───── */
  function syncRegister(form) {
    const type = $('input[name="type"]:checked', form)?.value || "expense";
    $$("[data-show]", form).forEach((group) => {
      const visible = group.dataset.show.split(" ").includes(type);
      $$("input, select, textarea", group).forEach((el) => { el.disabled = !visible; });
    });
    const from = $("[data-from]", form);
    const to = $("[data-to]", form);
    if (from && to) {
      $$("option", to).forEach((opt) => {
        const same = opt.value && opt.value === from.value;
        opt.hidden = same;
        opt.disabled = same;
      });
      if (to.value && to.value === from.value) to.value = "";
    }
  }
  $$("form.register").forEach((form) => {
    form.addEventListener("change", () => syncRegister(form));
    syncRegister(form);
  });

  /* ───── Vista previa del monto (UI-7) ───── */
  const fmt = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
  function parseAmount(text) {
    const t = String(text).toLowerCase().replace(/\s+/g, "").replace(/^\$/, "");
    const m = t.match(/^(\d+(?:[.,]\d+)*)(mil|k|m|millones|millon|millón)?$/);
    if (!m) return null;
    let num = m[1];
    const parts = num.split(/[.,]/);
    const last = parts[parts.length - 1];
    num = parts.length > 1 && (last.length !== 3 || m[2]) ? parts.slice(0, -1).join("") + "." + last : parts.join("");
    let value = Number(num);
    if (m[2] === "mil" || m[2] === "k") value *= 1e3;
    if (m[2] && m[2].startsWith("m")) value *= 1e6;
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  /** Pone los puntos de miles mientras se escribe (12500 -> 12.500) sin mover el cursor de su dígito. */
  function groupDigits(input) {
    const raw = input.value;
    const clean = raw.replace(/[\s$]/g, "");
    if (!/^[\d.]*(,\d*)?$/.test(clean)) return; // "45mil", "-200.000": se deja como lo escribió
    const caretDigits = raw.slice(0, input.selectionStart ?? raw.length).replace(/\D/g, "").length;
    const [intPart, dec] = clean.split(",");
    const grouped = intPart.replace(/\./g, "").replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    const next = dec === undefined ? grouped : `${grouped},${dec.slice(0, 2)}`;
    if (next === raw) return;
    input.value = next;
    let pos = 0;
    for (let seen = 0; pos < next.length && seen < caretDigits; pos++) if (/\d/.test(next[pos])) seen++;
    input.setSelectionRange(pos, pos);
  }
  $$("input[data-money]").forEach((input) => {
    const out = input.parentElement.querySelector(".money-preview");
    const update = () => {
      groupDigits(input);
      // La vista previa solo hace falta si escribió palabras ("45mil", "1,5 millones"); si no, el campo ya se ve formateado
      const v = /^[\d.,]*$/.test(input.value) ? null : parseAmount(input.value);
      if (out) out.textContent = v ? "= $" + fmt.format(v) : "";
    };
    input.addEventListener("input", update);
    update();
  });

  /* ───── Confirmaciones accesibles (UI-12) ───── */
  const confirmDialog = $("#confirm-dialog");
  $$("form[data-confirm]").forEach((form) =>
    form.addEventListener("submit", (e) => {
      const flag = $('input[name="confirmed"]', form);
      if (!confirmDialog?.showModal || flag?.value === "1") return;
      e.preventDefault();
      $("[data-confirm-text]", confirmDialog).textContent = form.dataset.confirm;
      confirmDialog.showModal();
      const ok = $("[data-confirm-ok]", confirmDialog);
      ok.focus();
      ok.onclick = () => {
        if (flag) flag.value = "1";
        confirmDialog.close();
        form.requestSubmit ? form.requestSubmit() : form.submit();
      };
    }),
  );

  /* ───── "Guardando…" para evitar doble envío (UI-8) ───── */
  document.addEventListener("submit", (e) => {
    if (e.defaultPrevented) return;
    const btn = e.target.querySelector('button[type="submit"][data-loading]');
    if (btn) {
      btn.setAttribute("aria-busy", "true");
      btn.textContent = btn.dataset.loading;
    }
  });

  /* ───── Avisos (UI-11): se ocultan solos a los 5 s ───── */
  $$(".toast").forEach((toast) => {
    const close = () => {
      toast.classList.add("is-leaving");
      setTimeout(() => toast.remove(), 150);
    };
    $("[data-toast-close]", toast)?.addEventListener("click", close);
    setTimeout(close, 5000);
  });
  // Quita ?ok= / ?err= de la URL para que el aviso no reaparezca al recargar
  if (/[?&](ok|err)=/.test(location.search)) {
    const url = new URL(location.href);
    url.searchParams.delete("ok");
    url.searchParams.delete("err");
    history.replaceState(null, "", url.pathname + (url.search ? url.search : "") + url.hash);
  }

  /* ───── Pestañas desplazables: mostrar la elegida (p. ej. Dic en celular) ───── */
  $$(".tabs").forEach((tabs) => {
    const current = $('[aria-current="page"]', tabs);
    if (current && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = current.offsetLeft - tabs.clientWidth / 2 + current.clientWidth / 2;
  });

  /* ───── Selects que envían solos (p. ej. año) ───── */
  $$("select[data-autosubmit]").forEach((s) => s.addEventListener("change", () => s.form?.submit()));
})();
