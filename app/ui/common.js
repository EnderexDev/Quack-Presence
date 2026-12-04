// O que as três janelas dividem: as chamadas ao app, o estado que ele manda, o montador de
// elementos do Quack (Quack/app/ui/common.js).
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
export { invoke, listen };

/**
 * Sem foco (coberta, atrás de outra ou minimizada) a janela pausa as animações: o visibilitychange
 * não serve, porque uma janela coberta continua "visível" para ele. Minimizar também tira o foco.
 */
const pause = (focused) => document.body.classList.toggle("paused", !focused);
pause(document.hasFocus());
window.__TAURI__.window.getCurrentWindow().onFocusChanged(({ payload }) => pause(payload));

/** Esconde esta janela pelo app, que também avisa o WebView2 para parar de desenhar */
export const hideWindow = () => invoke("hide_window");

/** Montador de elementos: h("div", { class: "x", onclick }, "texto", filho) */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

let toastTimer;
export function toast(text, bad = false) {
  document.querySelector(".toast")?.remove();
  const node = h("div", { class: `toast chunk${bad ? " bad" : ""}` }, text);
  document.body.append(node);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), bad ? 5000 : 2200);
}

/** Uma chamada ao app que mostra o erro num toast em vez de sumir com ele */
export async function call(command, args) {
  try {
    return await invoke(command, args);
  } catch (error) {
    toast(String(error), true);
    throw error;
  }
}

/** Classe da bolinha para o nível do estado */
export const dotFor = (nivel) => ({ ok: "live", parado: "", erro: "bad" })[nivel] ?? "bad";

// ---------- Botões da janela (WindowControls.tsx do Quackify, em JS puro) ----------
// As janelas sem moldura do Windows (decorations false) desenham os próprios botões com o kit.css.
// Cada janela que usa estes botões precisa, no arquivo de capability dela:
// core:window:allow-minimize (minimizar), core:window:allow-toggle-maximize e
// core:window:allow-is-maximized (só com maximize: true) e core:window:allow-start-dragging (a
// área de arrastar, data-tauri-drag-region). Sem a de minimizar ou maximizar o clique mostra o erro
// num toast; sem a de arrastar o drag.js do Tauri falha calado, e a janela não se move.

/** Os ícones de 12 px do kit; h() não desenha <svg>, então eles passam pelo parser */
const WINDOW_ICONS = {
  minimize: '<path d="M2 6h8" stroke="currentColor" stroke-width="1.4"/>',
  maximize: '<rect x="2" y="2" width="8" height="8" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.3"/>',
  restore: '<g fill="none" stroke="currentColor" stroke-width="1.2"><rect x="1.8" y="3.8" width="6.4" height="6.4" rx="1.8"/><path d="M4 1.8h4.2a1.8 1.8 0 0 1 1.8 1.8V8"/></g>',
  close: '<path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.4"/>',
};
function windowIcon(name) {
  const t = document.createElement("template");
  t.innerHTML = `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${WINDOW_ICONS[name]}</svg>`;
  return t.content.firstChild;
}

/**
 * Minimizar, maximizar (só com maximize: true; vira restaurar com a janela maximizada) e fechar,
 * no lugar dos do Windows. onClose é obrigatório: é o que o X nativo fazia nesta janela (nas
 * configurações, hideWindow; no instalador, setup_close). Os espaços entre os botões arrastam a
 * janela, como na barra do Windows; os botões não. O elemento devolvido tem release(), que solta o
 * ouvinte de tamanho do maximizar: a tela chama ao tirar os botões do lugar.
 */
export function windowControls({ onClose, maximize = false } = {}) {
  if (typeof onClose !== "function") throw new TypeError("windowControls: falta o onClose da janela");
  const win = window.__TAURI__.window.getCurrentWindow();
  const failed = (error) => toast(String(error), true);
  const button = (extra, label, icon, onclick) => {
    const node = h("button", { type: "button", class: `kit-icon-btn${extra}`, "aria-label": label, title: label, onclick });
    node.append(windowIcon(icon));
    return node;
  };
  const box = h("div", { class: "window-controls", "data-tauri-drag-region": true });
  box.append(button("", "Minimizar", "minimize", () => win.minimize().catch(failed)));
  if (maximize) {
    const max = button("", "Maximizar", "maximize", () => win.toggleMaximize().catch(failed));
    // Uma leitura por quadro no máximo: arrastar a borda manda vários resized por segundo
    let queued = false;
    const read = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        win.isMaximized().then((on) => {
          const label = on ? "Restaurar" : "Maximizar";
          max.setAttribute("aria-label", label);
          max.title = label;
          max.replaceChildren(windowIcon(on ? "restore" : "maximize"));
        }, () => {});
      });
    };
    read();
    const off = win.onResized(read);
    off.catch(() => {});
    /** Solta o ouvinte de tamanho: chamar ao tirar os botões da tela */
    box.release = () => off.then((unlisten) => unlisten(), () => {});
    box.append(max);
  } else {
    box.release = () => {};
  }
  box.append(button(" close", "Fechar", "close", () => onClose()));
  return box;
}

/**
 * A faixa de cima de uma tela sem barra própria: o lugar de arrastar a janela e os botões dela,
 * presa no topo (.window-strip do kit). Recebe as mesmas opções de windowControls.
 */
export function windowStrip(options) {
  const strip = h("div", { class: "window-strip", "data-tauri-drag-region": true });
  const controls = windowControls(options);
  strip.append(controls);
  strip.release = controls.release;
  return strip;
}

/** O estado atual e cada um que chegar depois */
export async function start(onView) {
  // Ouve antes de pedir: um erro no primeiro desenho não pode deixar a janela surda às próximas
  // e um evento que chegue enquanto o get_view responde é mais novo que a resposta dele.
  let evented = false;
  await listen("view", (event) => {
    evented = true;
    onView(event.payload ?? {});
  });
  const first = await invoke("get_view");
  if (!evented) onView(first ?? {});
}
