/*
 * Course model picker: a small searchable dropdown for the "Model" field.
 *
 * It replaces <datalist>, which Chrome shows as a tall popup beside the field that can
 * cover the whole settings dialog. This one opens directly under (or above) the input,
 * scrolls inside a short box, filters as you type and works with the keyboard.
 *
 * Usage (classic script, no build step):
 *   const picker = CourseModelPicker.attach(inputElement);
 *   picker.setModels([{ id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", free?: true }, ...]);
 * Models with free: true get a FREE badge, and the list offers a "Free only" filter.
 *   picker.clear();
 * The input stays a normal text field, so learners can still type any model ID.
 */
(function () {
  "use strict";

  const STYLE = `
    .cmp-wrap { position: relative; }
    .cmp-wrap > input { padding-right: 34px !important; }
    .cmp-toggle { position: absolute; top: 50%; right: 6px; transform: translateY(-50%); width: 24px; height: 24px;
      display: grid; place-items: center; border: 0; background: transparent; cursor: pointer; color: #18181B;
      border-radius: 6px; font-size: 11px; line-height: 1; }
    .cmp-toggle:hover { background: #F4F4F5; }
    .cmp-toggle[hidden] { display: none; }
    .cmp-list { position: fixed; z-index: 2147483000; margin: 0; padding: 4px; list-style: none; overflow-y: auto;
      background: #fff; border: 2px solid #18181B; border-radius: 12px; box-shadow: 4px 4px 0 #18181B;
      font-family: "Inter", system-ui, sans-serif; box-sizing: border-box; }
    .cmp-list[hidden] { display: none; }
    .cmp-item { display: flex; flex-direction: column; gap: 1px; padding: 5px 8px; border-radius: 8px; cursor: pointer; }
    .cmp-item.active { background: #FEF3C7; }
    .cmp-item.selected .cmp-id::before { content: "✓ "; color: #4D7C0F; }
    .cmp-id { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 12px; font-weight: 600; color: #18181B;
      overflow-wrap: anywhere; line-height: 1.3; }
    .cmp-name { font-size: 11px; color: #71717A; line-height: 1.25; }
    .cmp-empty { padding: 8px; font-size: 12px; color: #71717A; }
    .cmp-count { padding: 4px 6px 6px 8px; font-size: 10.5px; font-weight: 700; color: #71717A; text-transform: uppercase; letter-spacing: .04em;
      display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .cmp-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .cmp-free { flex: none; font: 800 9.5px "Inter", system-ui, sans-serif; letter-spacing: .05em; color: #18181B;
      background: #A3E635; border: 1.5px solid #18181B; border-radius: 999px; padding: 0 6px; line-height: 15px; }
    .cmp-filter { font: 700 10.5px "Inter", system-ui, sans-serif; text-transform: none; letter-spacing: 0; color: #18181B;
      background: #fff; border: 1.5px solid #18181B; border-radius: 999px; padding: 1px 8px; cursor: pointer; }
    .cmp-filter.on { background: #A3E635; }
  `;

  function injectStyle() {
    if (document.getElementById("cmp-style")) return;
    const el = document.createElement("style");
    el.id = "cmp-style";
    el.textContent = STYLE;
    document.head.appendChild(el);
  }

  let uid = 0;

  function attach(input) {
    injectStyle();
    const id = `cmp-list-${++uid}`;
    let models = [];
    let shown = [];
    let active = -1;
    let filtering = false; // false = show the whole list (just opened); true = filter by what was typed
    let freeOnly = false;

    // Wrap the input so the toggle button can sit inside it.
    const wrap = document.createElement("div");
    wrap.className = "cmp-wrap";
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.removeAttribute("list");
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", id);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "cmp-toggle";
    toggle.tabIndex = -1;
    toggle.setAttribute("aria-label", "Show models");
    toggle.textContent = "▼";
    toggle.hidden = true;
    wrap.appendChild(toggle);

    // The list lives inside the wrapper (so it stays in a modal <dialog>'s top layer) but is
    // position: fixed, so scrolling containers and overflow: hidden don't clip it.
    const list = document.createElement("ul");
    list.id = id;
    list.className = "cmp-list";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    wrap.appendChild(list);

    function isOpen() { return !list.hidden; }

    function place() {
      const r = input.getBoundingClientRect();
      // A fixed element is positioned relative to its containing block, which may not be the
      // viewport (e.g. inside an ancestor with backdrop-filter). Measure that offset.
      list.style.left = "0px";
      list.style.top = "0px";
      const origin = list.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const openUp = below < 180 && above > below;
      const maxH = Math.max(120, Math.min(280, openUp ? above : below));
      list.style.maxHeight = `${maxH}px`;
      list.style.width = `${r.width}px`;
      list.style.left = `${r.left - origin.left}px`;
      if (openUp) {
        const h = Math.min(list.scrollHeight, maxH);
        list.style.top = `${r.top - 4 - h - origin.top}px`;
      } else {
        list.style.top = `${r.bottom + 4 - origin.top}px`;
      }
    }

    function render() {
      const q = filtering ? input.value.trim().toLowerCase() : "";
      const freeCount = models.filter(m => m.free).length;
      if (!freeCount) freeOnly = false;
      shown = models.filter(m => (!freeOnly || m.free) && (!q || m.id.toLowerCase().includes(q) || (m.name || "").toLowerCase().includes(q)));
      const current = input.value.trim();
      if (active >= shown.length) active = shown.length - 1;
      list.innerHTML = "";
      const head = document.createElement("li");
      head.className = "cmp-count";
      head.setAttribute("role", "presentation");
      const label = document.createElement("span");
      label.textContent = (q || freeOnly) ? `${shown.length} of ${models.length} models` : `${models.length} models`;
      head.appendChild(label);
      if (freeCount) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "cmp-filter" + (freeOnly ? " on" : "");
        btn.textContent = freeOnly ? `✓ Free only (${freeCount})` : `Free only (${freeCount})`;
        btn.setAttribute("aria-pressed", freeOnly ? "true" : "false");
        btn.addEventListener("mousedown", e => {
          e.preventDefault(); // keep focus in the input
          freeOnly = !freeOnly;
          active = 0;
          render();
          place();
        });
        head.appendChild(btn);
      }
      list.appendChild(head);
      if (shown.length === 0) {
        const empty = document.createElement("li");
        empty.className = "cmp-empty";
        empty.setAttribute("role", "presentation");
        empty.textContent = "No listed model matches. You can still use the ID you typed.";
        list.appendChild(empty);
      }
      shown.forEach((m, i) => {
        const li = document.createElement("li");
        li.id = `${id}-${i}`;
        li.className = "cmp-item" + (i === active ? " active" : "") + (m.id === current ? " selected" : "");
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", m.id === current ? "true" : "false");
        const row = document.createElement("div");
        row.className = "cmp-row";
        const idEl = document.createElement("span");
        idEl.className = "cmp-id";
        idEl.textContent = m.id;
        row.appendChild(idEl);
        if (m.free) {
          const badge = document.createElement("span");
          badge.className = "cmp-free";
          badge.textContent = "FREE";
          row.appendChild(badge);
        }
        li.appendChild(row);
        if (m.name && m.name !== m.id) {
          const nameEl = document.createElement("span");
          nameEl.className = "cmp-name";
          nameEl.textContent = m.name;
          li.appendChild(nameEl);
        }
        li.addEventListener("mousedown", e => { e.preventDefault(); choose(i); });
        li.addEventListener("mousemove", () => { if (active !== i) { active = i; highlight(); } });
        list.appendChild(li);
      });
      input.setAttribute("aria-activedescendant", active >= 0 ? `${id}-${active}` : "");
    }

    function highlight() {
      list.querySelectorAll(".cmp-item").forEach((li, i) => li.classList.toggle("active", i === active));
      input.setAttribute("aria-activedescendant", active >= 0 ? `${id}-${active}` : "");
      const el = document.getElementById(`${id}-${active}`);
      if (el) el.scrollIntoView({ block: "nearest" });
    }

    function open(filter) {
      if (models.length === 0) return;
      filtering = !!filter;
      if (!filtering) active = Math.max(0, models.findIndex(m => m.id === input.value.trim()));
      render();
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      place();
      if (!filtering) highlight();
    }

    function close() {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.setAttribute("aria-activedescendant", "");
    }

    function choose(i) {
      const m = shown[i];
      if (!m) return;
      input.value = m.id;
      close();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    input.addEventListener("focus", () => open(false));
    input.addEventListener("click", () => { if (!isOpen()) open(false); });
    input.addEventListener("input", e => {
      if (!e.isTrusted) return; // our own change event after choosing
      active = 0;
      if (isOpen()) { filtering = true; render(); place(); } else open(true);
    });
    input.addEventListener("blur", () => setTimeout(close, 120));
    input.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!isOpen()) { open(false); return; }
        const n = shown.length;
        if (!n) return;
        active = e.key === "ArrowDown" ? (active + 1) % n : (active - 1 + n) % n;
        highlight();
      } else if (e.key === "Enter" && isOpen()) {
        e.preventDefault(); // don't submit the settings form while picking
        if (active >= 0 && shown[active]) choose(active); else close();
      } else if (e.key === "Escape" && isOpen()) {
        e.preventDefault(); // close the list, not the whole dialog
        e.stopPropagation();
        close();
      } else if (e.key === "Tab") {
        close();
      }
    });
    toggle.addEventListener("mousedown", e => {
      e.preventDefault();
      if (isOpen()) close(); else { input.focus(); open(false); }
    });
    window.addEventListener("resize", () => { if (isOpen()) place(); });
    document.addEventListener("scroll", e => { if (isOpen() && e.target !== list) place(); }, true);

    return {
      setModels(list) {
        models = (list || []).filter(m => m && m.id);
        toggle.hidden = models.length === 0;
        if (isOpen()) { render(); place(); }
      },
      clear() {
        models = [];
        toggle.hidden = true;
        close();
      }
    };
  }

  window.CourseModelPicker = { attach };
})();
