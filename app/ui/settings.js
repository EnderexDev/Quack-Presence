// A janela de configurações: o que a do tray.ps1 tinha, com a prévia do card ao vivo. Salvar manda
// um pedaço do config.json ao presence.mjs, que troca só esses valores no texto do arquivo.
// O visual é o estilo novo (kit.css, base.css, settings.css): janela larga sem a moldura do
// Windows, trilho de ícones com as três abas (Card, Comportamento e Projetos), a faixa de cima
// com os botões da janela e a prévia do card sempre à vista.
import { call, dotFor, h, hideWindow, listen, start, toast, windowControls } from "./common.js";

// Padrões iguais aos do presence.mjs: projeto, atividade e timer ligados; o resto desligado.
const CAMPOS = [
  ["projeto", "Projeto", true],
  ["atividade", "Atividade", true],
  ["timer", "Timer", true],
  ["thread", "Título da conversa", false],
  ["modelo", "Modelo", false],
  ["agentes", "Nº de tarefas", false],
];
const TIPOS = ["auto", "jogando", "assistindo", "ouvindo", "competindo"];
const NOME_TIPO = { auto: "Jogando", jogando: "Jogando", assistindo: "Assistindo", ouvindo: "Ouvindo", competindo: "Competindo" };
const PROJETO = [["mostrar", "Mostrar"], ["privado", "Privado"], ["esconder", "Esconder"]];
const PILL = { ok: ["live", "No Discord"], parado: ["", "Sem card"], erro: ["bad", "Fora"] };
const ABAS = ["Card", "Comportamento", "Projetos"];
/** O título grande de cada aba: a primeira palavra acesa, o resto apagado */
const TITULOS = [["Card", "no Discord"], ["Comportamento", "do programa"], ["Projetos", "no card"]];
const ICONE_ABA = ["card", "relogio", "pasta"];

/** Ícones de traço, como os do rodapé da bandeja (tray.html) */
const ICONES = {
  card: '<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="11" r="2"/><path d="M14 10h4M14 14h3M6 16c.6-1.2 1.7-2 3-2s2.4.8 3 2"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pasta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  config: '<path d="M8 4H7a2 2 0 0 0-2 2v3.5A2.5 2.5 0 0 1 2.5 12 2.5 2.5 0 0 1 5 14.5V18a2 2 0 0 0 2 2h1"/><path d="M16 4h1a2 2 0 0 1 2 2v3.5a2.5 2.5 0 0 0 2.5 2.5 2.5 2.5 0 0 0-2.5 2.5V18a2 2 0 0 1-2 2h-1"/>',
  log: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  abrir: '<path d="M7 17 17 7M9 7h8v8"/>',
  aviso: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
};
/** h() cria no espaço do HTML, onde um <svg> não desenha: o ícone passa pelo parser */
function icon(name) {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[name]}</svg>`;
  return t.content.firstChild;
}

let view = {};
/** O formulário em edição; recarregado do config.json a cada vez que a janela abre */
let draft = null;
/**
 * O que foi mexido nesta abertura da janela: "modoAtivo", "mostrar.timer", "iniciar"... e, à
 * parte, os projetos. Salvar manda só esses campos, sempre com o valor que o formulário tem no
 * clique, e a lista não esvazia ao salvar: desfazer e salvar de novo, ou salvar de novo depois de
 * um envio que não chegou, reenvia. Um campo não mexido (o modo trocado pela bandeja com esta
 * janela aberta) fica como está no arquivo.
 */
let touched = new Set();
let touchedProjects = new Set();
/** Os salvamentos em fila: um segundo clique só sai depois do primeiro */
let saving = Promise.resolve();
/** A aba aberta (índice de ABAS) */
let tab = 0;
/**
 * Minimizar e fechar (common.js), criados uma vez e levados a cada redesenho. Fechar faz o que o
 * Cancelar faz, que é o que o X do Windows fazia: a janela é destruída (hide_window, main.rs).
 * Sem maximizar: a janela tem tamanho fixo.
 */
const controls = windowControls({ onClose: () => close() });

/** Um número fora do intervalo vai para a ponta mais próxima; o que não é número, ao anterior */
function num(value, fallback, min, max) {
  const n = value === null || value === "" ? NaN : Number(value);
  return Math.min(max, Math.max(min, Number.isNaN(n) ? fallback : Math.round(n)));
}

/** Grava uma chave própria mesmo com o nome "__proto__" (um projeto pode se chamar assim) */
function put(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
  return obj;
}
/** Lê só uma chave própria: um projeto "__proto__" ausente não devolve o protótipo */
const own = (obj, key) => (obj && Object.hasOwn(obj, key) ? obj[key] : undefined);

/** Um campo mexido na janela */
function set(key, value) {
  draft[key] = value;
  touched.add(key);
}

function loadDraft() {
  const cfg = view.config ?? {};
  const modos = cfg.modos ?? {};
  const mostrar = {};
  for (const [key, , padrao] of CAMPOS) mostrar[key] = cfg.mostrar?.[key] ?? padrao;
  // A janela mostra o que o presence.mjs faz com o arquivo como ele está (buildActivity): o modo
  // ativo, senão o discreto, senão nenhum ("Programando"); um tipo que não existe vira Jogando
  draft = {
    modoAtivo: own(modos, cfg.modoAtivo) ? cfg.modoAtivo : own(modos, "discreto") ? "discreto" : "",
    mostrar,
    tipo: TIPOS.includes(cfg.tipo) ? cfg.tipo : "jogando",
    quandoOcioso: cfg.quandoOcioso === "mostrar" ? "mostrar" : "esconder",
    ociosoMinutos: num(cfg.ociosoMinutos, 15, 1, 240),
    ausenteMinutos: num(cfg.ausenteMinutos, 5, 0, 240),
    intervaloSegundos: num(cfg.intervaloSegundos, 5, 3, 3600),
    seguirUltimaMensagem: cfg.seguirUltimaMensagem !== false,
    iniciar: Boolean(view.iniciarComWindows),
    projetos: {},
  };
  for (const nome of projectNames()) put(draft.projetos, nome, projectState(nome));
  touched = new Set();
  touchedProjects = new Set();
  // Um número que a janela prendeu ao intervalo (o presence.mjs usaria o valor cru) conta como
  // mexido: Salvar grava o que a janela mostra
  for (const key of ["ociosoMinutos", "ausenteMinutos", "intervaloSegundos"]) {
    if (cfg[key] !== undefined && cfg[key] !== draft[key]) touched.add(key);
  }
}

/** Projetos que o T3 mostrou depois da janela abrir entram na lista; os já na lista ficam como estão */
function addNewProjects() {
  let added = false;
  for (const nome of projectNames()) {
    if (Object.hasOwn(draft.projetos, nome)) continue;
    put(draft.projetos, nome, projectState(nome));
    added = true;
  }
  return added;
}

/** Os projetos do T3 e os do config.json escondidos ou privados (um que saiu do T3 ainda volta) */
function projectNames() {
  const cfg = view.config?.projetos ?? {};
  const marked = Object.keys(cfg).filter((nome) => cfg[nome]?.ignorar === true || cfg[nome]?.privado === true);
  return [...new Set([...(Array.isArray(view.projetos) ? view.projetos : []), ...marked])];
}

/** Como o presence.mjs trata o projeto: ignorar vence privado */
function projectState(nome) {
  const p = own(view.config?.projetos, nome) ?? {};
  return p.ignorar === true ? "esconder" : p.privado === true ? "privado" : "mostrar";
}

/** Um texto do modo com os {campos} marcados, riscados quando desligados em "mostrar" */
function template(text) {
  return String(text ?? "")
    .split(/(\{[a-z]+\})/g)
    .filter(Boolean)
    .map((part) => {
      const key = part.match(/^\{([a-z]+)\}$/)?.[1];
      if (!key) return part;
      return h("span", { class: draft.mostrar[key] === false ? "tpl off" : "tpl" }, key);
    });
}

function preview() {
  // A mesma reserva do presence.mjs (buildActivity): o modo escolhido, o discreto, ou só "Programando"
  const modos = view.config?.modos;
  const modo = own(modos, draft.modoAtivo) || own(modos, "discreto") || { linha1: "Programando" };
  return h("div", { class: "presence", id: "preview" },
    h("img", { src: "capivara.png", alt: "" }),
    h("div", { class: "lines" },
      // Em auto, o tipo que o card tem agora (Assistindo com um jogo aberto); sem card, Jogando
      h("span", { class: "kind" }, draft.tipo === "auto" ? view.tipo || NOME_TIPO.auto : NOME_TIPO[draft.tipo]),
      h("b", {}, view.app || "StarX Studio"),
      modo.linha1 && h("span", { class: "ln" }, template(modo.linha1)),
      modo.linha2 && h("span", { class: "ln" }, template(modo.linha2)),
      draft.mostrar.timer && h("span", { class: "ln time" }, "00:42 decorrido")));
}

/**
 * Uma fila de pílulas: a escolhida em índigo sutil (base.css). Com poucas opções fixas é o .kit-seg do
 * kit (sem a pílula que desliza: cada clique redesenha a tela); com filters, as .kit-pill soltas do
 * kit, que quebram em outra linha (os modos do card vêm do config.json e podem ser muitos)
 */
function pills(options, value, onpick, extra = "", filters = false) {
  const [row, item] = filters ? ["pills", "kit-pill"] : ["kit-seg", "kit-seg-btn"];
  return h("div", { class: `${row} ${extra}`, role: "group" }, options.map(([v, label]) =>
    h("button", {
      type: "button", class: v === value ? `${item} on` : item, "aria-pressed": String(v === value), "data-value": v,
      onclick: () => { onpick(v); render(); },
    }, label)));
}

function toggle(on, onflip, label) {
  return h("button", { class: on ? "tog" : "tog off", role: "switch", "aria-checked": String(on), "aria-label": label, onclick: () => { onflip(!on); render(); } });
}

/** Uma linha de painel: o nome e a dica à esquerda, o controle à direita */
function field(label, hint, control, extra = "", tip = null) {
  return h("div", { class: `row field ${extra}` },
    h("div", { class: "grow" }, h("span", { class: "title", title: tip }, label), hint && h("span", { class: "sub" }, hint)),
    control);
}

/** O rótulo de um painel, com uma nota embaixo quando há */
function head(label, note) {
  return h("div", { class: "panel-sec sec-head" }, h("span", { class: "label" }, label), note && h("p", { class: "note" }, note));
}

/** A largura do número grande (a letra do .kit-stat-value, 44 e fina) segue os dígitos, para a unidade ficar colada nele */
function fitNumber(input) {
  input.style.width = `${Math.max(2, String(input.value).length) + 0.3}ch`;
}

/** Um número preso ao intervalo; um valor fora dele é trazido para dentro e a dica diz para quanto */
function number(key, label, min, max, hint) {
  const input = h("input", {
    class: "stat-input", type: "number", min, max, value: draft[key], "aria-label": label, "data-key": key,
    oninput: (event) => fitNumber(event.target),
    onchange: (event) => {
      const typed = event.target.value === "" ? NaN : Number(event.target.value);
      // O campo de número entrega vazio para o que não sabe ler (1e400, um "-" sozinho) e marca badInput
      const bad = event.target.validity.badInput;
      set(key, num(event.target.value, draft[key], min, max));
      event.target.value = draft[key];
      fitNumber(event.target);
      const sub = event.target.closest(".stat")?.querySelector(".sub");
      // Só fora do intervalo ou ilegível: arredondar ou esvaziar o campo volta sem aviso
      const out = !Number.isNaN(typed) && (typed < min || typed > max);
      const fixed = out || bad;
      if (sub) {
        sub.textContent = out ? `Ajustado para ${draft[key]}: vai de ${min} a ${max}` : bad ? `Número inválido: voltou para ${draft[key]}` : hint ?? "";
        sub.classList.toggle("fix", fixed);
        sub.classList.toggle("hidden", !fixed && !hint);
      }
    },
  });
  fitNumber(input);
  return input;
}

/**
 * Número grande e fino com o rótulo pequeno em cima (o .kit-stat do kit, com o campo no lugar do
 * número e a unidade no <small>) e a dica (ou o aviso de valor corrigido) embaixo, fora do kit
 */
function metric(label, key, unit, min, max, hint) {
  return h("div", { class: "stat" },
    h("div", { class: "kit-stat" },
      h("span", { class: "kit-stat-label" }, label),
      h("span", { class: "kit-stat-value" }, number(key, label, min, max, hint), h("small", {}, unit))),
    h("span", { class: hint ? "sub" : "sub hidden" }, hint ?? ""));
}

function pill() {
  const [cls, text] = PILL[view.nivel] ?? PILL.erro;
  return h("span", { class: `state-pill ${cls}`, id: "pill" }, h("span", { class: `dot ${dotFor(view.nivel)}` }), text);
}

/** A faixa de cima: arrasta a janela por qualquer ponto que não seja um botão */
function strip(where) {
  return h("header", { class: "strip", "data-tauri-drag-region": "deep" },
    // O Dev diz o nome dele no caminho, além do selo </> na logo do trilho
    h("span", { class: "crumb grow" }, view.dev ? "Quack Presence Dev" : "Quack Presence", h("span", { class: "slash" }, " / "), h("b", {}, where)),
    view.configOk && pill(),
    controls);
}

const openConfig = () => call("open_file", { which: "config" }).catch(() => {});

function rail() {
  return h("nav", { class: "kit-panel kit-rail" },
    h("span", { class: "logo", "aria-hidden": "true" }),
    h("div", { class: "tabs", role: "tablist", "aria-orientation": "vertical" }, ABAS.map((name, i) =>
      h("button", {
        type: "button", class: i === tab ? "kit-rail-item on" : "kit-rail-item", role: "tab", "aria-selected": String(i === tab), "aria-label": name, title: name, "data-tab": i,
        onclick: () => {
          if (tab === i) return;
          tab = i;
          render();
          document.querySelector(".scroll")?.scrollTo(0, 0);
        },
      }, icon(ICONE_ABA[i])))),
    h("span", { class: "kit-rail-fill" }),
    h("button", { type: "button", class: "kit-rail-item", id: "rail-config", title: "Abrir o config.json", "aria-label": "Abrir o config.json", onclick: openConfig }, icon("config")),
    h("button", { type: "button", class: "kit-rail-item", id: "rail-log", title: "Abrir o log", "aria-label": "Abrir o log", onclick: () => call("open_file", { which: "log" }).catch(() => {}) }, icon("log")));
}

/** A prévia do card e o modo, à esquerda em todas as abas */
function cardPanel(modos) {
  return h("section", { class: "kit-panel card-panel" },
    h("div", { class: "panel-head" },
      h("span", { class: "label" }, "Como aparece"),
      h("button", { type: "button", class: "kit-corner-btn", id: "card-config", title: "Abrir o config.json", "aria-label": "Abrir o config.json", onclick: openConfig }, icon("abrir"))),
    preview(),
    h("span", { class: "grow" }),
    modos.length > 0 && h("div", { class: "pick" },
      h("span", { class: "label" }, "Modo do card"),
      pills(modos.map((m) => [m, m]), draft.modoAtivo, (v) => set("modoAtivo", v), "caps modes", true)));
}

function cardTab() {
  return [
    h("section", { class: "kit-panel" },
      h("div", { class: "panel-sec pick" },
        h("span", { class: "label" }, "Tipo de atividade"),
        pills(TIPOS.map((t) => [t, t === "auto" ? "Auto" : NOME_TIPO[t]]), draft.tipo, (v) => set("tipo", v), "types"),
        h("p", { class: "note" }, "Auto: Assistindo com um jogo aberto, senão Jogando"))),
    h("section", { class: "kit-panel" },
      head("Mostrar no card", "Desligado some em qualquer modo, até num texto que o cite."),
      h("div", { class: "panel-sec toggles" }, CAMPOS.map(([key, label]) =>
        h("label", { class: "row field" }, h("span", { class: "title grow" }, label),
          toggle(draft.mostrar[key], (v) => { draft.mostrar[key] = v; touched.add(`mostrar.${key}`); }, label))))),
  ];
}

function behaviourTab() {
  return [
    h("section", { class: "kit-panel" },
      // Sem rótulo de grupo: os rótulos dos números já dizem do que é o painel, e a aba cabe sem rolar
      h("div", { class: "panel-sec metrics" },
        metric("Ocioso depois de", "ociosoMinutos", "min", 1, 240),
        metric("Longe do PC depois de", "ausenteMinutos", "min", 0, 240, "0 desliga")),
      field("Quando ocioso", null, pills([["esconder", "Esconder"], ["mostrar", "Mostrar"]], draft.quandoOcioso, (v) => set("quandoOcioso", v), "fit"))),
    h("section", { class: "kit-panel" },
      h("div", { class: "panel-sec metrics" }, metric("Atualizar a cada", "intervaloSegundos", "s", 3, 3600)),
      field("Seguir a conversa da última mensagem", "Desligado, vale a tarefa em foco",
        toggle(draft.seguirUltimaMensagem, (v) => set("seguirUltimaMensagem", v), "Seguir a conversa da última mensagem")),
      field("Iniciar com o Windows", null, toggle(draft.iniciar, (v) => set("iniciar", v), "Iniciar com o Windows"))),
  ];
}

function projectsTab() {
  const nomes = Object.keys(draft.projetos);
  return [
    // A regra vem antes da lista: com muitos projetos, embaixo ela ficaria fora da vista
    h("section", { class: "kit-panel panel-sec" },
      h("p", { class: "note" }, `Privado mostra "${view.config.textoProjetoPrivado || "Projeto privado"}" no lugar do nome, sem o título da conversa. Escondido, o card ignora o projeto e mostra o último que não está escondido.`)),
    h("section", { class: "kit-panel list-panel" },
      nomes.length === 0
        ? h("div", { class: "empty" }, "A lista aparece quando o programa ler o T3 Code.")
        // A lista rola dentro do painel; é ela o .scroll desta aba
        : h("div", { class: "list scroll" }, nomes.map((nome) => {
          const apelido = view.config?.projetos?.[nome]?.nome;
          // Escondido fica apagado e riscado: o card ignora o projeto
          return field(nome, apelido && apelido !== nome ? `Aparece como "${apelido}"` : null,
            pills(PROJETO, draft.projetos[nome], (v) => { put(draft.projetos, nome, v); touchedProjects.add(nome); }, "small"),
            draft.projetos[nome] === "esconder" ? "project gone" : "project", nome);
        }))),
  ];
}

function render() {
  const root = document.getElementById("root");
  // Cada clique redesenha tudo: sem isso, um clique na lista de projetos volta a lista ao topo
  const scrollTop = root.querySelector(".scroll")?.scrollTop ?? 0;
  root.replaceChildren();

  // Sem estado ainda (o app acabou de abrir): nada a mostrar, nem o aviso de JSON inválido
  if (!("configOk" in view)) return;
  if (!view.configOk) {
    // A faixa fica, com os botões: sem ela a janela sem moldura não teria como fechar nem mover
    root.append(h("div", { class: "main", "data-tauri-drag-region": true },
      strip("config.json"),
      h("div", { class: "kit-panel broken" },
        h("span", { class: "badge" }, icon("aviso")),
        h("h2", {}, "config.json não abriu"),
        h("p", {}, "O arquivo tem um JSON inválido. Corrija ele e esta janela volta sozinha."),
        h("button", { class: "btn primary", onclick: openConfig }, "Abrir config.json"))));
    return;
  }
  if (!draft) loadDraft();

  const modos = Object.keys(view.config.modos ?? {});
  const body = [cardTab, behaviourTab, projectsTab][tab]();
  const [lit, dim] = TITULOS[tab];
  root.append(
    rail(),
    h("div", { class: "main", "data-tauri-drag-region": true },
      strip(ABAS[tab]),
      h("h1", { class: "kit-title", "data-tauri-drag-region": "deep" }, lit, " ", h("span", { class: "kit-dim" }, dim)),
      h("div", { class: "body" },
        cardPanel(modos),
        h("div", { class: tab === 2 ? "side" : "side scroll" }, body)),
      // O aviso do que só se muda no arquivo fica no rodapé, com o botão do arquivo no trilho e na prévia
      h("footer", { class: "kit-panel foot" },
        h("p", { class: "foot-note grow" }, "Textos dos modos, nomes de projetos e imagens ficam no config.json."),
        h("button", { class: "btn", onclick: close }, "Cancelar"),
        h("button", { class: "btn primary", onclick: save }, "Salvar"))));
  const scroll = root.querySelector(".scroll");
  if (scroll) scroll.scrollTop = scrollTop;
}

function save() {
  // Na tela de JSON inválido (ou antes do primeiro estado) não há formulário para salvar
  if (!draft || !view.configOk) return saving;
  // Um número digitado ainda sem change entra também
  document.activeElement?.blur();
  // O pedido sai com os campos mexidos (touched) e o valor deles neste clique, e nada mais
  const patch = {};
  for (const key of touched) {
    if (key.startsWith("mostrar.")) {
      patch.mostrar ??= {};
      patch.mostrar[key.slice("mostrar.".length)] = draft.mostrar[key.slice("mostrar.".length)];
    } else if (key !== "iniciar") patch[key] = draft[key];
  }
  for (const nome of touchedProjects) {
    const state = draft.projetos[nome];
    // Os valores vão explícitos, para valer mesmo se o arquivo ainda não tem o salvar anterior.
    // Esconder não mexe no privado (ignorar vence privado no presence.mjs).
    put(patch.projetos ??= {}, nome, state === "esconder" ? { ignorar: true } : { ignorar: false, privado: state === "privado" });
  }
  const startup = touched.has("iniciar") ? draft.iniciar : null;
  // Em fila: um segundo clique sai depois do primeiro, e o último valor é o que fica no arquivo
  saving = saving.then(async () => {
    try {
      if (Object.keys(patch).length) await call("send_config", { patch });
      if (startup !== null) await call("set_startup", { enabled: startup });
      toast("Salvo");
    } catch {
      // o toast de erro já saiu
    }
  });
  return saving;
}

function close() {
  draft = null;
  hideWindow();
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") close();
  if (event.key === "Enter" && event.target.tagName !== "BUTTON") save();
});

await start((next) => {
  const wasOk = view.configOk;
  view = next;
  // Com o formulário aberto, um estado novo só troca o selo e a prévia (o nome do app, o tipo do
  // auto): redesenhar tudo apagaria o que está sendo digitado
  const old = document.getElementById("pill");
  // O config.json voltou de inválido: o arquivo pode ter mudado à mão, então o formulário recomeça dele
  if (wasOk === false && view.configOk) draft = null;
  if (draft && wasOk && view.configOk && old) {
    old.replaceWith(pill());
    document.getElementById("preview")?.replaceWith(preview());
    // Projetos que o T3 mostrou agora: na aba Projetos (sem campo de texto) a lista redesenha;
    // nas outras eles só entram no rascunho e aparecem ao abrir a aba
    if (addNewProjects() && tab === 2) render();
  } else render();
});
await listen("settings-shown", () => {
  draft = null;
  // Janela aberta de novo começa na primeira aba, do topo
  tab = 0;
  document.querySelector(".scroll")?.scrollTo(0, 0);
  render();
});
