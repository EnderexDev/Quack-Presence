// Settings, on its own: the wide window with the icon rail and its own title bar (spec "Estilo
// novo", option A). Opened from the panel's button, each tab captured with its layout measured,
// the strip and the window controls checked (drag region, hit test, minimise, close, never
// maximised), a number clamped, pills and a toggle changed with the preview following, a field
// being typed kept across a new state, new T3 projects entering the list, the list scrolling inside
// its panel with its position kept, Salvar sending only what was touched, Enter, Esc, Cancelar, and
// the invalid config.json screen. Owned by the Settings screen task. master.mjs runs this whole
// scenario (the default export below, with its own app), after the tray's.
import fs from "node:fs";
import path from "node:path";
import { stopApp } from "./tray.mjs";

// 852: the five Tipo de atividade pills on one line at the kit's spacing (about 420 with the widest,
// Assistindo, chosen) in the right column, with about 8 to spare; a multiple of 4, whole pixels at 125%
const W = 852;
// 588: Comportamento with the three numbers corrected (three hints) still fits without scrolling at
// the kit's measurements (.kit-stat 44/300 with its gap of 14, .kit-title 34): 556 was 31 short
const H = 588;
const BASE_PROJECTS = ["Quack Presence", "Anime Astral", "Quackify", "No project"];

/** Opens Settings from the panel (opening the panel first when it is closed) and waits for its window */
async function openSettings(b, app, ready = ".tabs button") {
  const tray = await app.page("tray.html");
  let trayWin = await app.windowOf(tray).catch(() => null);
  if (!trayWin || !trayWin.info().visible) {
    await app.togglePanel();
    trayWin = await b.waitUntil("tray panel visible", async () => {
      const w = await app.windowOf(tray).catch(() => null);
      return w && w.info().visible ? w : null;
    });
    await b.sleep(600);
  }
  await tray.click("#settings");
  const settings = await app.page("settings.html");
  await settings.waitFor(ready);
  const setWin = await b.waitUntil("settings visible", async () => {
    const w = await app.windowOf(settings).catch(() => null);
    return w && w.info().visible ? w : null;
  });
  return { tray, trayWin, settings, setWin };
}

/** Waits for the window to be destroyed and the page gone, then checks the app lives on */
async function gone(b, app, setWin, how) {
  await b.waitUntil(`settings gone after ${how}`, async () => !setWin.exists() && !(await app.hasPage("settings.html")));
  b.expect(`${how} closes Settings: window destroyed and page gone`, !setWin.exists());
  b.expect(`app still running after ${how}`, app.alive);
}

/** The pointer parked on the title (no hover anywhere), focus dropped, then the page captured */
async function capture(b, settings, name) {
  await settings.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 400, y: 60, button: "none" });
  await settings.ev("document.activeElement?.blur()");
  await b.sleep(250);
  return settings.shot(name);
}

/** What drag.js (Tauri) would do with a press on sel: walks up the same way, true means a window drag */
const wouldDrag = (settings, sel) =>
  settings.ev(`(() => {
    const clickable = (el) => /^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|SUMMARY)$/.test(el.tagName) || (el.hasAttribute("tabindex") && el.getAttribute("tabindex") !== "-1") || ["button","link","menuitem","tab","checkbox","radio","switch","option"].includes(el.getAttribute("role"));
    const first = document.querySelector(${JSON.stringify(sel)});
    if (!first) return "no element";
    for (let el = first; el && el.nodeType === 1; el = el.parentElement) {
      const attr = el.getAttribute("data-tauri-drag-region");
      if (clickable(el) && attr === null) return false;
      if (attr === null) continue;
      if (attr === "false") return false;
      if (attr === "deep") return true;
      if (attr === "" || attr === "true") return el === first;
    }
    return false;
  })()`);

/** The measures the window size was picked from: overflow of each column, the dock, wrapped pills, cut text */
const layout = (settings) =>
  settings.ev(`(() => {
    const q = (s) => document.querySelector(s);
    const box = (e) => e ? (({ top, bottom, left, right, width, height }) => ({ top: Math.round(top), bottom: Math.round(bottom), left: Math.round(left), right: Math.round(right), width: Math.round(width), height: Math.round(height) }))(e.getBoundingClientRect()) : null;
    const rows = (sel) => new Set([...document.querySelectorAll(sel)].map((e) => Math.round(e.getBoundingClientRect().top))).size;
    const side = q(".side"), card = q(".card-panel"), list = q(".list");
    const cutBy = (sel) => [...document.querySelectorAll(sel)]
      .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.trim().slice(0, 40));
    const cut = cutBy(".field .title, .crumb, .kit-title, .presence b, .presence .ln, .foot-note, .kit-pill, .kit-seg-btn, .btn, .kit-stat-label, .stat .sub");
    // Rows of a list scrolled out of view are inside the window: only what no scroller holds counts
    const outside = [...document.querySelectorAll("#root *")].filter((e) => !e.closest(".scroll")).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5); }).map((e) => e.className || e.tagName).slice(0, 8);
    return {
      viewport: [innerWidth, innerHeight],
      side: side && { scroll: side.scrollHeight, client: side.clientHeight, overflows: side.scrollHeight > side.clientHeight + 1 },
      card: card && { scroll: card.scrollHeight, client: card.clientHeight, overflows: card.scrollHeight > card.clientHeight + 1 },
      list: list && { scroll: list.scrollHeight, client: list.clientHeight, overflows: list.scrollHeight > list.clientHeight + 1 },
      dock: box(q(".foot")), strip: box(q(".strip")), rail: box(q(".kit-rail")), body: box(q(".body")),
      pillRows: { modes: rows(".modes .kit-pill"), types: rows(".types .kit-seg-btn") },
      // Room left under the last panel of the right column (negative: it scrolls)
      slack: side && side.lastElementChild ? Math.round(side.getBoundingClientRect().bottom - side.lastElementChild.getBoundingClientRect().bottom) : null,
      cut, outside,
    };
  })()`);

/** Settings end to end; leaves the app with Settings closed and config.json valid (the default export then stops the app) */
export async function settingsPart(b, app, facts) {
  const cfgPath = path.join(b.runDir, "dir", "config.json");
  const configLines = () => app.lines.filter((l) => l.startsWith("config "));
  facts.settingsLayout = {};

  // ---------- first open: the window, the strip, the Card tab ----------
  const tray0 = await app.page("tray.html");
  await tray0.waitFor("js:document.getElementById('estado')?.textContent.trim() === 'Card no Discord'");
  let { trayWin, settings, setWin } = await openSettings(b, app);
  b.expect("panel hides when Settings opens", !trayWin.info().visible);
  const info = setWin.info();
  facts.settings = info;
  const px = (n) => Math.round((n * info.dpi) / 96);
  b.expect("Settings is open, not maximised or minimised", info.visible && !info.maximized && !info.minimized, info.rect);
  b.expect(`Settings client is ${W}x${H} logical, no native title bar`, info.client.w === px(W) && info.client.h === px(H), { client: info.client, rect: info.rect });
  b.expect("no native caption: the client starts at the window's top", info.client.y - info.rect.y <= px(8), { clientTop: info.client.y - info.rect.y });
  b.expect("Settings has no maximise box", info.styles.maximizeBox === false, info.styles);
  b.expect("first tab is Card", (await settings.ev(`document.querySelector(".tabs button.on")?.dataset.tab`)) === "0");
  const tabs = await settings.ev(`[...document.querySelectorAll(".tabs button")].map((t) => [t.getAttribute("role"), t.getAttribute("aria-label"), t.title, t.getAttribute("aria-selected")])`);
  b.expect("rail tabs keep role=tab with a label and a title each", JSON.stringify(tabs) === JSON.stringify([["tab", "Card", "Card", "true"], ["tab", "Comportamento", "Comportamento", "false"], ["tab", "Projetos", "Projetos", "false"]]), tabs);
  const railFiles = await settings.ev(`["#rail-config", "#rail-log", "#card-config"].map((s) => document.querySelector(s)?.getAttribute("aria-label"))`);
  b.expect("rail opens config.json and the log; the preview's corner button opens config.json", JSON.stringify(railFiles) === JSON.stringify(["Abrir o config.json", "Abrir o log", "Abrir o config.json"]), railFiles);

  // The strip: path, state pill, minimise and close; it drags the window, its buttons do not
  const strip = await settings.ev(`({
    crumb: document.querySelector(".strip .crumb")?.textContent,
    pill: document.querySelector(".strip #pill")?.textContent,
    controls: [...document.querySelectorAll(".strip .window-controls button")].map((x) => x.getAttribute("aria-label")),
    title: document.querySelector(".kit-title")?.textContent,
  })`);
  b.expect("strip reads 'Quack Presence / Card', the state pill and the controls", strip.crumb === "Quack Presence / Card" && strip.pill === "No Discord" && JSON.stringify(strip.controls) === '["Minimizar","Fechar"]', strip);
  b.expect("big title with a dimmed part: 'Card no Discord'", strip.title === "Card no Discord" && (await settings.text(".kit-title .kit-dim")) === "no Discord", strip.title);
  const drag = {
    crumb: await wouldDrag(settings, ".strip .crumb"),
    statePill: await wouldDrag(settings, ".strip #pill"),
    stripItself: await wouldDrag(settings, ".strip"),
    controlsGap: await wouldDrag(settings, ".strip .window-controls"),
    title: await wouldDrag(settings, ".kit-title .kit-dim"),
    gapBetweenPanels: await wouldDrag(settings, "#root"),
    minimise: await wouldDrag(settings, ".strip .window-controls button"),
    close: await wouldDrag(settings, ".strip .close"),
    modePill: await wouldDrag(settings, ".modes .kit-pill"),
    railTab: await wouldDrag(settings, ".tabs button"),
    panel: await wouldDrag(settings, ".card-panel"),
  };
  facts.settingsDrag = drag;
  b.expect("strip, title and the gaps drag the window", drag.crumb === true && drag.statePill === true && drag.stripItself === true && drag.controlsGap === true && drag.title === true && drag.gapBetweenPanels === true, drag);
  b.expect("window buttons, pills, tabs and panels do not drag", drag.minimise === false && drag.close === false && drag.modePill === false && drag.railTab === false && drag.panel === false, drag);
  // Windows' own answer over the strip and the close button: the page has to receive the click (drag.js starts the move)
  const stripBox = await settings.ev(`(() => { const r = document.querySelector(".strip .crumb").getBoundingClientRect(); const c = document.querySelector(".strip .close").getBoundingClientRect(); return { sx: r.x + 40, sy: r.y + r.height / 2, cx: c.x + c.width / 2, cy: c.y + c.height / 2 }; })()`);
  const off = { x: info.client.x - info.rect.x, y: info.client.y - info.rect.y };
  facts.settingsHit = {
    strip: setWin.hit(off.x + px(stripBox.sx), off.y + px(stripBox.sy)),
    closeButton: setWin.hit(off.x + px(stripBox.cx), off.y + px(stripBox.cy)),
    topEdge: setWin.hit(off.x + px(W / 2), off.y + 1),
    body: setWin.hit(off.x + px(W / 2), off.y + px(300)),
  };
  b.log("hit", JSON.stringify(facts.settingsHit));
  b.expect("WM_NCHITTEST: the strip and the close button are page (HTCLIENT), no native caption or X", facts.settingsHit.strip.name === "client" && facts.settingsHit.closeButton.name === "client" && facts.settingsHit.body.name === "client", facts.settingsHit);
  b.expect("WM_NCHITTEST: no resize edge on the top of a fixed-size window", !["top", "topleft", "topright"].includes(facts.settingsHit.topEdge.name), facts.settingsHit.topEdge);
  setWin.print("2-settings-0-window.print");

  await capture(b, settings, "2-settings-1-card");
  facts.settingsLayout.card = await layout(settings);
  b.log("layout card", JSON.stringify(facts.settingsLayout.card));
  const fits = (l, tab) => {
    b.expect(`${tab}: dock and every element inside the window`, l.dock.bottom <= l.viewport[1] && l.outside.length === 0, { dock: l.dock, outside: l.outside });
    b.expect(`${tab}: the preview panel does not overflow`, !l.card.overflows, l.card);
    b.expect(`${tab}: no text cut short`, l.cut.length === 0, l.cut);
  };
  fits(facts.settingsLayout.card, "Card");
  b.expect("Card: the tab's panels fit without scrolling", !facts.settingsLayout.card.side.overflows, facts.settingsLayout.card.side);
  // The kit's pieces at the kit's measurements: rail 64 with 42 items, every loose panel a .kit-panel
  // (radius 20, the opaque --panel, no backdrop-filter: the WebView2 runs without a GPU)
  const kitSizes = await settings.ev(`(() => {
    const cs = (e) => getComputedStyle(e);
    const rail = document.querySelector("nav.kit-rail.kit-panel"), items = [...document.querySelectorAll(".kit-rail-item")];
    const panels = [...document.querySelectorAll("#root section, #root footer, #root nav")];
    return {
      rail: rail && { width: rail.getBoundingClientRect().width, radius: cs(rail).borderRadius },
      items: items.map((i) => [i.getBoundingClientRect().width, i.getBoundingClientRect().height, cs(i).borderRadius]),
      panels: panels.map((p) => ({ cls: p.className, kit: p.classList.contains("kit-panel"), radius: cs(p).borderRadius, bg: cs(p).backgroundColor, blur: cs(p).backdropFilter })),
      corner: (() => { const c = document.querySelector(".card-panel > .panel-head > .kit-corner-btn, .card-panel .kit-corner-btn"); return c && { w: c.getBoundingClientRect().width, radius: cs(c).borderRadius, bg: cs(c).backgroundColor, color: cs(c).color, position: cs(c).position }; })(),
      title: (() => { const t = document.querySelector("h1.kit-title"); return t && { size: cs(t).fontSize, weight: cs(t).fontWeight, dim: cs(t.querySelector(".kit-dim")).color }; })(),
    };
  })()`);
  facts.settingsLayout.kitSizes = kitSizes;
  b.log("kit sizes", JSON.stringify(kitSizes));
  b.expect("rail: the kit's 64 wide, five items of 42", kitSizes.rail?.width === 64 && kitSizes.items.length === 5 && kitSizes.items.every(([w, hh]) => w === 42 && hh === 42), kitSizes);
  b.expect("every loose panel is a .kit-panel: radius 20, --panel, no backdrop-filter", kitSizes.panels.length >= 5 && kitSizes.panels.every((p) => p.kit && p.radius === "20px" && p.bg === "rgb(19, 19, 24)" && p.blur === "none"), kitSizes.panels);
  b.expect("corner button: the kit's 28 in the panel's corner, today's --surface-2 and muted icon", kitSizes.corner?.w === 28 && kitSizes.corner.position === "absolute" && kitSizes.corner.bg === "rgba(255, 255, 255, 0.08)" && kitSizes.corner.color === "rgb(154, 151, 143)", kitSizes.corner);
  b.expect("title: the kit's 34/600, the dim part in --faint as today", kitSizes.title?.size === "34px" && kitSizes.title.weight === "600" && kitSizes.title.dim === "rgb(107, 104, 97)", kitSizes.title);
  // Both pill rows at the kit's own spacing, never tightened to fit (the type row once was, and looked
  // smaller than Modo do card beside it). Modo do card is a row of .kit-pill (14 a side, 6 apart, 30
  // high), which wraps when the config has many modes; Tipo de atividade a .kit-seg (3 around, each
  // button 5 by 12, 12.5/600)
  const spacing = await settings.ev(`(() => {
    const of = (row, item) => { const p = getComputedStyle(document.querySelector(row + " " + item)), r = getComputedStyle(document.querySelector(row)); return { padL: p.paddingLeft, padR: p.paddingRight, padT: p.paddingTop, rowPad: r.padding, gap: r.columnGap, wrap: r.flexWrap, font: p.fontSize, height: p.height }; };
    return { modes: of(".modes", ".kit-pill"), types: of(".types", ".kit-seg-btn") };
  })()`);
  facts.settingsLayout.pillSpacing = spacing;
  b.expect("Modo do card: .kit-pill at the kit's 14 a side, 6 apart, 30 high, wrapping", spacing.modes.padL === "14px" && spacing.modes.padR === "14px" && spacing.modes.gap === "6px" && spacing.modes.height === "30px" && spacing.modes.wrap === "wrap", spacing.modes);
  b.expect("Tipo de atividade: .kit-seg at the kit's 3 around, 5 by 12, 12.5", spacing.types.padL === "12px" && spacing.types.padR === "12px" && spacing.types.padT === "5px" && spacing.types.rowPad === "3px" && spacing.types.font === "12.5px", spacing.types);
  // The five activity types on one line with no name cut, whichever is chosen (the chosen one is
  // bold, so wider): once Competindo wrapped alone onto a second line
  const typeRow = {};
  for (const v of await settings.ev(`[...document.querySelectorAll(".types .kit-seg-btn")].map((p) => p.dataset.value)`)) {
    await settings.click(`.types .kit-seg-btn[data-value="${v}"]`);
    typeRow[v] = await settings.ev(`(() => {
      // slack: from the seg's right edge to the panel's content edge (its padding of 14 kept)
      const row = document.querySelector(".types"), r = row.getBoundingClientRect(), pills = [...row.children];
      const sec = row.closest(".panel-sec"), sr = sec.getBoundingClientRect(), pad = parseFloat(getComputedStyle(sec).paddingRight);
      const tops = new Set(pills.map((p) => Math.round(p.getBoundingClientRect().top)));
      return { pills: pills.length, rows: tops.size, segWidth: Math.round(r.width), slack: Math.round(sr.right - pad - r.right), cut: pills.filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.textContent) };
    })()`);
  }
  facts.settingsLayout.typeRow = typeRow;
  b.log("type row slack", JSON.stringify(Object.fromEntries(Object.entries(typeRow).map(([k, t]) => [k, t.slack]))));
  b.expect("Tipo de atividade: five pills on one line inside the panel's padding, no name cut, with each one chosen", Object.keys(typeRow).length === 5 && Object.values(typeRow).every((t) => t.pills === 5 && t.rows === 1 && t.slack >= 0 && t.cut.length === 0), typeRow);
  // The tightest row: Assistindo chosen (bold, the widest)
  await settings.click(`.types .kit-seg-btn[data-value="assistindo"]`);
  await capture(b, settings, "2-settings-1b-card-assistindo");

  // A pill, another pill and a toggle; the preview follows each one
  const modes = await settings.ev(`[...document.querySelectorAll(".modes .kit-pill")].map((p) => [p.dataset.value, p.classList.contains("on")])`);
  const wasOn = modes.find((m) => m[1])?.[0];
  const middle = modes[Math.floor(modes.length / 2)][0];
  const pick = middle !== wasOn ? middle : modes[modes.length - 1][0];
  const before = await settings.text("#preview");
  await settings.click(`.modes .kit-pill[data-value="${pick}"]`);
  const after = await settings.text("#preview");
  const onNow = await settings.ev(`[...document.querySelectorAll(".modes .kit-pill.on")].map((p) => p.dataset.value)`);
  b.expect(`mode pill: ${wasOn} to ${pick}, the only one lit, and the preview changed`, JSON.stringify(onNow) === JSON.stringify([pick]) && before !== after, { modes, onNow, before, after });
  const pillOn = await settings.style(`.modes .kit-pill.on`, ["background-color", "color"]);
  const soft = await settings.ev(`(() => { const d = document.createElement("i"); d.style.background = "var(--accent-soft)"; document.body.append(d); const v = getComputedStyle(d).backgroundColor; d.remove(); return v; })()`);
  b.expect("the chosen pill is the soft indigo with the light indigo name", pillOn["background-color"] === soft && pillOn.color === "rgb(201, 202, 255)", { pillOn, soft });
  await settings.click(`.types .kit-seg-btn[data-value="ouvindo"]`);
  b.expect("type pill Ouvindo: the preview says Ouvindo", (await settings.text("#preview .kind")) === "Ouvindo" && (await settings.exists(`.types .kit-seg-btn.on[data-value="ouvindo"]`)));
  const timerBefore = await settings.exists("#preview .time");
  await settings.click(`button[role=switch][aria-label="Timer"]`);
  const timer = { before: timerBefore, after: await settings.exists("#preview .time"), checked: await settings.ev(`document.querySelector('button[role=switch][aria-label="Timer"]').getAttribute("aria-checked")`) };
  b.expect("Timer toggle off: the preview loses the time line", timer.before === true && timer.after === false && timer.checked === "false", timer);
  // The last {campo} of the longest line (agentes, in completo) is on screen: its toggle shows in the preview
  const agentesBefore = await settings.ev(`[...document.querySelectorAll("#preview .tpl")].find((x) => x.textContent === "agentes")?.className`);
  await settings.click(`button[role=switch][aria-label="Nº de tarefas"]`);
  const agentesAfter = await settings.ev(`(() => { const x = [...document.querySelectorAll("#preview .tpl")].find((x) => x.textContent === "agentes"); const p = document.querySelector(".card-panel").getBoundingClientRect(); const r = x?.getBoundingClientRect(); return x && { cls: x.className, inside: r.right <= p.right - 13 && r.width > 0 }; })()`);
  b.expect("Nº de tarefas on: the last chip of the completo line lights up, inside the panel", agentesBefore === "tpl off" && agentesAfter?.cls === "tpl" && agentesAfter.inside, { agentesBefore, agentesAfter });
  // completo's five chips wrap onto three rows (05/12/26: the rows touched, 0 px apart inside a line
  // and 1 between the two lines): at least 4 px from one row's border to the next, both inside the
  // wrapped line and across the two lines
  const chipRows = await settings.ev(`(() => {
    const lns = [...document.querySelectorAll("#preview .ln")];
    const chips = [...document.querySelectorAll("#preview .tpl")].map((c) => ({ t: c.textContent, ln: lns.indexOf(c.closest(".ln")), r: c.getBoundingClientRect() }));
    const rows = [];
    for (const c of chips) {
      const row = rows.find((x) => Math.abs(x.top - c.r.top) < 4);
      if (row) { row.chips.push(c.t); row.bottom = Math.max(row.bottom, c.r.bottom); } else rows.push({ top: c.r.top, bottom: c.r.bottom, ln: c.ln, chips: [c.t] });
    }
    rows.sort((a, z) => a.top - z.top);
    const gaps = rows.slice(1).map((z, i) => ({ from: rows[i].chips.join(","), to: z.chips.join(","), sameLine: rows[i].ln === z.ln, gap: +(z.top - rows[i].bottom).toFixed(2) }));
    return { rows: rows.length, gaps };
  })()`);
  b.expect("completo: three rows of chips, at least 4 px apart, inside the wrapped line and between the lines",
    chipRows.rows >= 3 && chipRows.gaps.some((g) => g.sameLine) && chipRows.gaps.some((g) => !g.sameLine) && chipRows.gaps.every((g) => g.gap >= 3.5), chipRows);
  facts.settingsLayout.cardChanged = await layout(settings);
  b.expect("Card in completo: no preview line cut and the preview panel does not overflow", facts.settingsLayout.cardChanged.cut.length === 0 && !facts.settingsLayout.cardChanged.card.overflows, facts.settingsLayout.cardChanged);
  await capture(b, settings, "2-settings-2-card-changed");

  // ---------- Comportamento: big numbers, the clamp, a field kept across a new state ----------
  await settings.click(`.tabs button[data-tab="1"]`);
  await settings.waitFor(`.tabs button.on[data-tab="1"]`);
  b.expect("strip path and title follow the tab", (await settings.text(".strip .crumb")) === "Quack Presence / Comportamento" && (await settings.text(".kit-title")) === "Comportamento do programa");
  b.expect("the preview stays in every tab", await settings.exists(".card-panel #preview"));
  const nums = await settings.ev(`[...document.querySelectorAll(".kit-stat-value input")].map((i) => ({ key: i.dataset.key, value: i.value, min: i.min, max: i.max, size: getComputedStyle(i).fontSize, weight: getComputedStyle(i).fontWeight, unit: i.nextElementSibling?.textContent }))`);
  b.expect("three big thin numbers (the kit's 44/300) with their ranges and units", JSON.stringify(nums.map((n) => [n.key, n.min, n.max, n.unit])) === JSON.stringify([["ociosoMinutos", "1", "240", "min"], ["ausenteMinutos", "0", "240", "min"], ["intervaloSegundos", "3", "3600", "s"]]) && nums.every((n) => n.size === "44px" && n.weight === "300"), nums);
  await capture(b, settings, "2-settings-3-comportamento");
  facts.settingsLayout.comportamento = await layout(settings);
  b.log("layout comportamento", JSON.stringify(facts.settingsLayout.comportamento));
  fits(facts.settingsLayout.comportamento, "Comportamento");
  b.expect("Comportamento: the tab's panels fit without scrolling", !facts.settingsLayout.comportamento.side.overflows, facts.settingsLayout.comportamento.side);

  // 999 minutes is past the 240 limit: the field comes back to 240 and says so
  await settings.click(`input[data-key="ociosoMinutos"]`);
  await settings.ev(`document.querySelector('input[data-key="ociosoMinutos"]').select()`);
  await settings.send("Input.insertText", { text: "999" });
  await settings.ev(`document.activeElement.blur()`);
  const clamp = await settings.ev(`(() => { const i = document.querySelector('input[data-key="ociosoMinutos"]'); const s = i.closest(".stat").querySelector(".sub"); return { value: i.value, hint: s.textContent, fix: s.classList.contains("fix"), hidden: s.classList.contains("hidden"), line: getComputedStyle(i).borderBottomColor }; })()`);
  b.expect("999 clamped to 240 with 'Ajustado para 240: vai de 1 a 240' in red", clamp.value === "240" && clamp.hint === "Ajustado para 240: vai de 1 a 240" && clamp.fix && !clamp.hidden, clamp);
  // Something unreadable comes back to the previous value
  await settings.click(`input[data-key="ausenteMinutos"]`);
  await settings.ev(`document.querySelector('input[data-key="ausenteMinutos"]').select()`);
  await settings.send("Input.insertText", { text: "-" });
  await settings.ev(`document.activeElement.blur()`);
  const bad = await settings.ev(`(() => { const i = document.querySelector('input[data-key="ausenteMinutos"]'); const s = i.closest(".stat").querySelector(".sub"); return { value: i.value, hint: s.textContent, fix: s.classList.contains("fix") }; })()`);
  b.expect("an unreadable number goes back with 'Número inválido: voltou para 5'", bad.value === "5" && bad.hint === "Número inválido: voltou para 5" && bad.fix, bad);

  // 9999 seconds is past 3600: the row with no hint grows a line, and the tab must still fit
  await settings.click(`input[data-key="intervaloSegundos"]`);
  await settings.ev(`document.querySelector('input[data-key="intervaloSegundos"]').select()`);
  await settings.send("Input.insertText", { text: "9999" });
  await settings.ev(`document.activeElement.blur()`);
  const clamp2 = await settings.ev(`(() => { const i = document.querySelector('input[data-key="intervaloSegundos"]'); const s = i.closest(".stat").querySelector(".sub"); return { value: i.value, hint: s.textContent, fix: s.classList.contains("fix"), hidden: s.classList.contains("hidden") }; })()`);
  b.expect("9999 seconds clamped to 3600 with its hint", clamp2.value === "3600" && clamp2.hint === "Ajustado para 3600: vai de 3 a 3600" && clamp2.fix && !clamp2.hidden, clamp2);
  facts.settingsLayout.comportamentoClamped = await layout(settings);
  b.log("layout comportamento clamped", JSON.stringify(facts.settingsLayout.comportamentoClamped));
  fits(facts.settingsLayout.comportamentoClamped, "Comportamento with three hints");
  b.expect("Comportamento with three hints: still fits without scrolling", !facts.settingsLayout.comportamentoClamped.side.overflows && facts.settingsLayout.comportamentoClamped.slack >= 0, { side: facts.settingsLayout.comportamentoClamped.side, slack: facts.settingsLayout.comportamentoClamped.slack });
  await capture(b, settings, "2-settings-4-comportamento-clamp");

  // A number typed and not committed survives a new state (the pill changes, a T3 project arrives)
  await settings.click(`input[data-key="intervaloSegundos"]`);
  await settings.ev(`document.querySelector('input[data-key="intervaloSegundos"]').select()`);
  await settings.send("Input.insertText", { text: "77" });
  app.status.card = null;
  app.status.projetos = [...BASE_PROJECTS, "Bench Novo"];
  await b.waitUntil("pill says Sem card", async () => (await settings.text("#pill")) === "Sem card", 10000);
  const typed = await settings.ev(`({ value: document.querySelector('input[data-key="intervaloSegundos"]').value, focused: document.activeElement?.dataset?.key })`);
  b.expect("a new state changed the pill and kept the number being typed, focus included", typed.value === "77" && typed.focused === "intervaloSegundos", typed);
  b.expect("the clamp hint survived the new state too", (await settings.text(`.stat:has([data-key="ociosoMinutos"]) .sub`)) === "Ajustado para 240: vai de 1 a 240");
  delete app.status.card;
  await b.waitUntil("pill back to No Discord", async () => (await settings.text("#pill")) === "No Discord", 10000);

  // ---------- Projetos: the new project, the list scrolling inside its panel ----------
  await settings.click(`.tabs button[data-tab="2"]`);
  await settings.waitFor(`.tabs button.on[data-tab="2"]`);
  const names = () => settings.ev(`[...document.querySelectorAll(".list .project .title")].map((t) => t.textContent)`);
  b.expect("a T3 project that arrived on another tab is in the list", (await names()).includes("Bench Novo"), await names());
  b.expect("strip and title: Projetos no card", (await settings.text(".strip .crumb")) === "Quack Presence / Projetos" && (await settings.text(".kit-title")) === "Projetos no card");
  await capture(b, settings, "2-settings-5-projetos");
  const extra = Array.from({ length: 12 }, (_, i) => `Bench ${String(i + 1).padStart(2, "0")}`);
  app.status.projetos = [...BASE_PROJECTS, "Bench Novo", ...extra];
  await b.waitUntil("12 more projects in the open list", async () => (await names()).length >= BASE_PROJECTS.length + 13, 10000);
  facts.settingsLayout.projetos = await layout(settings);
  b.log("layout projetos", JSON.stringify(facts.settingsLayout.projetos));
  const lp = facts.settingsLayout.projetos;
  b.expect("Projetos: the long list scrolls inside its panel, the dock stays in place", lp.list.overflows && lp.dock.bottom <= lp.viewport[1] && !lp.side.overflows, { list: lp.list, side: lp.side, dock: lp.dock });
  fits(lp, "Projetos");
  // A row in the middle of the list, scrolled into view: its Esconder keeps the scroll where it was
  const all = await names();
  const target = all[11];
  const row = `.list .project:nth-child(12)`;
  await settings.ev(`document.querySelector(${JSON.stringify(row)}).scrollIntoView({ block: "nearest" })`);
  const scrollBefore = await settings.ev(`document.querySelector(".list").scrollTop`);
  await settings.click(`${row} .kit-seg-btn[data-value="esconder"]`);
  const rowAfter = await settings.ev(`(() => { const r = document.querySelector(${JSON.stringify(row)}); return { name: r.querySelector(".title").textContent, gone: r.classList.contains("gone"), line: getComputedStyle(r.querySelector(".title")).textDecorationLine, opacity: getComputedStyle(r.querySelector(".grow")).opacity, scroll: document.querySelector(".list").scrollTop, others: document.querySelectorAll(".list .project.gone").length }; })()`);
  b.expect(`hiding '${target}' keeps the list's scroll (${scrollBefore})`, scrollBefore > 0 && Math.abs(rowAfter.scroll - scrollBefore) <= 1, { scrollBefore, rowAfter });
  b.expect("the hidden project is dimmed and struck, and it is the only one", rowAfter.name === target && rowAfter.gone && rowAfter.line === "line-through" && Number(rowAfter.opacity) < 1 && rowAfter.others === 1, rowAfter);
  await capture(b, settings, "2-settings-6-projetos-scrolled");

  // ---------- Salvar sends what was touched, and nothing more ----------
  const linesBefore = configLines().length;
  await settings.clickText("Salvar");
  const toast = await b.waitUntil("Salvo toast", () => settings.text(".toast"), 5000).catch(() => null);
  const line = await b.waitUntil("a config line", () => configLines().length > linesBefore && configLines().at(-1), 5000).catch(() => null);
  const patch = line ? JSON.parse(line.slice(7)) : {};
  facts.settingsSavePatch = patch;
  b.expect("Salvar shows Salvo", toast === "Salvo", toast);
  // ausenteMinutos was touched by the unreadable "-" (it came back to 5): touched counts, as before the redesign
  b.expect("Salvar sends only the touched keys", JSON.stringify(Object.keys(patch).sort()) === JSON.stringify(["ausenteMinutos", "intervaloSegundos", "modoAtivo", "mostrar", "ociosoMinutos", "projetos", "tipo"]), patch);
  b.expect("with the values the form had", patch.modoAtivo === pick && patch.ausenteMinutos === 5 && patch.tipo === "ouvindo" && patch.ociosoMinutos === 240 && patch.intervaloSegundos === 77 && JSON.stringify(Object.entries(patch.mostrar ?? {}).sort()) === '[["agentes",true],["timer",false]]' && JSON.stringify(patch.projetos) === JSON.stringify({ [target]: { ignorar: true } }), patch);

  // ---------- Minimise: the window minimises, never maximises ----------
  await settings.click(`.strip .window-controls button[aria-label="Minimizar"]`);
  const min = await b.waitUntil("Settings minimised", async () => setWin.info().minimized, 5000).catch(() => false);
  b.expect("Minimizar minimises the window", min === true && !setWin.info().maximized, setWin.info());
  b.expect("minimised, the window still exists (only Fechar destroys it)", setWin.exists());
  await settings.ev(`window.__TAURI__.core.invoke("hide_window")`).catch(() => {});
  await gone(b, app, setWin, "hide_window after minimise");

  // ---------- second open: back to Card from the top, saved values, no maximise, Fechar ----------
  ({ settings, setWin } = await openSettings(b, app));
  const reopened = await settings.ev(`({ tab: document.querySelector(".tabs button.on")?.dataset.tab, scroll: document.querySelector(".scroll")?.scrollTop, mode: document.querySelector(".modes .kit-pill.on")?.dataset.value, type: document.querySelector(".types .kit-seg-btn.on")?.dataset.value })`);
  b.expect("opened again: Card tab, scrolled to the top, the saved mode and type", reopened.tab === "0" && reopened.scroll === 0 && reopened.mode === pick && reopened.type === "ouvindo", reopened);
  const maxCmd = await settings.ev(`window.__TAURI__.core.invoke("plugin:window|internal_toggle_maximize").then(() => "ok", (e) => "error: " + e)`);
  await b.sleep(400);
  const i2 = setWin.info();
  const o2 = { x: i2.client.x - i2.rect.x, y: i2.client.y - i2.rect.y };
  setWin.captionDoubleClick(o2.x + px(stripBox.sx), o2.y + px(stripBox.sy));
  await b.sleep(400);
  facts.settingsMaximise = { dragRegionDoubleClickCommand: maxCmd, maximizedAfter: setWin.info().maximized };
  b.expect("a double click on the strip never maximises (drag.js command and native message)", !setWin.info().maximized && setWin.info().visible, facts.settingsMaximise);
  // Fechar: red on hover, then the same end as the native X and Cancelar
  const c = await settings.ev(`(() => { const r = document.querySelector(".strip .close").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await settings.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: c.x, y: c.y, button: "none" });
  await b.sleep(300);
  const hover = await settings.style(".strip .close", ["background-color", "color"]);
  b.expect("Fechar is red on hover", hover["background-color"] === "rgb(229, 72, 77)" && hover.color === "rgb(255, 255, 255)", hover);
  await settings.shot("2-settings-7-close-hover");
  await settings.click(".strip .close");
  await gone(b, app, setWin, "Fechar");

  // ---------- third open: Enter saves with nothing touched (no config line), Esc closes ----------
  ({ settings, setWin } = await openSettings(b, app));
  const n3 = configLines().length;
  await settings.ev(`document.activeElement?.blur()`);
  await settings.key("Enter");
  const toast3 = await b.waitUntil("Salvo toast on Enter", () => settings.text(".toast"), 5000).catch(() => null);
  await b.sleep(500);
  b.expect("Enter saves: Salvo, and with nothing touched no config line goes out", toast3 === "Salvo" && configLines().length === n3, { toast3, lines: configLines().length - n3 });
  await settings.key("Escape");
  await gone(b, app, setWin, "Esc");

  // ---------- fourth open: a change then Cancelar sends nothing ----------
  ({ settings, setWin } = await openSettings(b, app));
  const n4 = configLines().length;
  const other = (await settings.ev(`[...document.querySelectorAll(".modes .kit-pill:not(.on)")].map((p) => p.dataset.value)`))[0];
  await settings.click(`.modes .kit-pill[data-value="${other}"]`);
  await settings.clickText("Cancelar");
  await gone(b, app, setWin, "Cancelar");
  await b.sleep(500);
  b.expect("Cancelar after a change sends nothing", configLines().length === n4);

  // ---------- fifth open: config.json invalid, then fixed by hand ----------
  const good = fs.readFileSync(cfgPath, "utf8");
  try {
    fs.writeFileSync(cfgPath, '{ "modoAtivo": ');
    ({ settings, setWin } = await openSettings(b, app, ".broken"));
    const broken = await settings.ev(`({
      crumb: document.querySelector(".strip .crumb")?.textContent,
      controls: [...document.querySelectorAll(".strip .window-controls button")].map((x) => x.getAttribute("aria-label")),
      pill: Boolean(document.querySelector("#pill")),
      title: document.querySelector(".broken h2")?.textContent,
      drag: document.querySelector(".strip")?.getAttribute("data-tauri-drag-region"),
    })`);
    b.expect("invalid config.json: the strip stays with its controls and drag region", broken.crumb === "Quack Presence / config.json" && JSON.stringify(broken.controls) === '["Minimizar","Fechar"]' && broken.drag === "deep" && !broken.pill && broken.title === "config.json não abriu", broken);
    await capture(b, settings, "2-settings-8-config-invalido");
    facts.settingsLayout.broken = await layout(settings);
    const lb = facts.settingsLayout.broken;
    b.expect("invalid config.json: nothing outside the window and no text cut", lb.outside.length === 0 && lb.cut.length === 0, { outside: lb.outside, cut: lb.cut });
  } finally {
    fs.writeFileSync(cfgPath, good);
  }
  await settings.waitFor(".tabs button", 10000).catch(() => {});
  b.expect("config.json fixed: the form comes back by itself", await settings.exists(".tabs button.on"));
  await settings.clickText("Cancelar");
  await gone(b, app, setWin, "Cancelar after the fix");
}

export default async function settings(b) {
  const facts = {};
  const app = await b.startApp();
  await settingsPart(b, app, facts);
  await stopApp(b, app);
  fs.writeFileSync(path.join(b.outDir, "facts.json"), JSON.stringify(facts, null, 2));
}
