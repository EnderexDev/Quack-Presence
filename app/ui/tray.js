// O painel da bandeja: o estado, o card que está no Discord, a troca de modo e o que o menu do
// tray.ps1 tinha (configurações, reconectar, abrir config.json e log, sair).
import { call, dotFor, h, hideWindow, invoke, listen, start, toast } from "./common.js";

let view = {};
/** Os nomes dos modos da fila desenhada: com os mesmos nomes, render() só troca a escolha */
let modesKey = "";
/** Uma procura do botão Verificar em andamento */
let checking = false;

function render() {
  document.getElementById("app").textContent = view.app || "StarX Studio";
  document.getElementById("dot").className = `dot ${dotFor(view.nivel)}`;
  document.getElementById("estado").textContent = view.estado || "Carregando...";
  const ativo = document.getElementById("ativo");
  const ligado = view.config?.ativo !== false;
  ativo.classList.toggle("off", !ligado);
  ativo.setAttribute("aria-checked", String(ligado));
  ativo.classList.toggle("hidden", !view.configOk);

  const card = document.getElementById("card");
  card.replaceChildren();
  if ((view.linha1 || view.linha2) && view.nivel !== "ok") {
    // Fora do ok as linhas são o erro do presence.mjs (status_view), não um card: texto simples
    card.append(h("p", { class: "note" }, [view.linha1, view.linha2].filter(Boolean).join(" · ")));
  } else if (view.linha1 || view.linha2) {
    card.append(
      h("div", { class: "presence" },
        h("img", { src: "capivara.png", alt: "" }),
        h("div", { class: "lines" },
          view.tipo && h("span", { class: "kind" }, view.tipo),
          view.nivel === "ok" && h("b", {}, view.app || "StarX Studio"),
          view.linha1 && h("span", { class: "ln" }, view.linha1),
          view.linha2 && h("span", { class: "ln" }, view.linha2))));
  }
  card.classList.toggle("hidden", !card.childElementCount);

  const modes = document.getElementById("modes");
  const names = Object.keys(view.config?.modos ?? {});
  const active = view.config?.modoAtivo;
  // Os mesmos modos de antes: só a escolha muda, e a pílula desliza até ela em vez de ser refeita
  const key = JSON.stringify(names);
  if (key !== modesKey) {
    modesKey = key;
    modes.replaceChildren();
    if (names.length) {
      // Com quatro ou mais, a fila fica mais justa (tray.css); o title guarda o nome se um cortar
      const size = names.length >= 5 ? " many crowded" : names.length === 4 ? " many" : "";
      modes.append(
        h("span", { class: "label" }, "Modo do card"),
        h("div", { class: `kit-seg${size}`, role: "radiogroup", "aria-label": "Modo do card" },
          h("span", { class: "kit-seg-pill" }),
          names.map((name) =>
            h("button", { type: "button", class: "kit-seg-btn", role: "radio", title: name, onclick: () => setMode(name) },
              h("span", {}, name)))));
    }
  }
  for (const btn of modes.querySelectorAll(".kit-seg-btn")) {
    btn.classList.toggle("on", btn.title === active);
    btn.setAttribute("aria-checked", String(btn.title === active));
  }
  modes.classList.toggle("hidden", !names.length);
  fitPills();
  renderUpdate();
}

/**
 * Os modos ficam numa linha só. Quando os nomes não cabem, só os mais compridos perdem o fim
 * (reticências, com o nome inteiro no title) e os curtos ficam inteiros: o teto de largura é o
 * maior C em que a soma de min(largura do nome, C) cabe na fila. Os botões do .kit-seg crescem
 * para dividir a fila, então a largura do nome é a do texto mais a folga do botão, não a do botão.
 * Depois a pílula índigo vai para baixo do modo escolhido.
 */
function fitPills() {
  const row = document.querySelector("#modes .kit-seg");
  if (!row) return;
  const btns = [...row.querySelectorAll(".kit-seg-btn")];
  for (const btn of btns) btn.style.maxWidth = "";
  const rs = getComputedStyle(row);
  const gap = parseFloat(rs.columnGap) || 0;
  let room = row.clientWidth - parseFloat(rs.paddingLeft) - parseFloat(rs.paddingRight) - gap * (btns.length - 1);
  // A largura do texto pelo Range: a do <span> seria a do botão já crescido (ou já cortado)
  const text = document.createRange();
  const widths = btns.map((btn) => {
    const bs = getComputedStyle(btn);
    text.selectNodeContents(btn.firstElementChild);
    return text.getBoundingClientRect().width + parseFloat(bs.paddingLeft) + parseFloat(bs.paddingRight)
      + parseFloat(bs.borderLeftWidth) + parseFloat(bs.borderRightWidth);
  }).sort((a, b) => a - b);
  for (let i = 0; i < widths.length; i++) {
    const left = widths.length - i;
    if (widths[i] * left > room) {
      const cap = Math.floor(room / left);
      for (const btn of btns) btn.style.maxWidth = `${cap}px`;
      break;
    }
    room -= widths[i];
  }
  placePill();
}

/** A pílula do .kit-seg embaixo do botão escolhido (como o Segmented.tsx do Quackify); sem escolha, some */
function placePill() {
  const pill = document.querySelector("#modes .kit-seg-pill");
  if (!pill) return;
  const on = document.querySelector("#modes .kit-seg-btn.on");
  pill.classList.toggle("hidden", !on);
  if (!on) return;
  // Em frações de pixel: o offsetLeft arredonda, e a pílula sairia meio pixel fora do botão
  const box = on.getBoundingClientRect();
  const row = pill.parentElement.getBoundingClientRect();
  pill.style.transform = `translateX(${box.left - row.left}px)`;
  pill.style.width = `${box.width}px`;
}

/**
 * A versão e a atualização: a cópia instalada procura no GitHub; a de dev só mostra a versão.
 * O número grande é a versão; ao lado, o Atualizar sozinho (ou o aviso da cópia de dev); no canto,
 * o Verificar ou o Atualizar; embaixo, a mensagem do momento (versão nova, atualizando, procurando).
 */
function renderUpdate() {
  const sozinho = view.config?.atualizarSozinho !== false;
  const auto = document.getElementById("updauto");
  auto.classList.toggle("off", !sozinho);
  auto.setAttribute("aria-checked", String(sozinho));
  // Sem o config.json a chave não tem onde gravar: o interruptor e o nome dele somem juntos
  auto.classList.toggle("hidden", !view.instalado || !view.configOk);
  document.getElementById("updside").classList.toggle("hidden", Boolean(view.instalado && !view.configOk));
  document.getElementById("updtxt").textContent = view.instalado ? "Atualizar sozinho" : "Cópia de desenvolvimento";
  document.getElementById("updhint").classList.toggle("hidden", Boolean(view.instalado));
  document.getElementById("updver").textContent = view.versao ?? "";

  const nova = view.atualizacao;
  const msg = document.getElementById("updmsg");
  msg.textContent = view.atualizando
    ? `Atualizando para a ${nova}, volta em alguns segundos`
    : nova
      ? `Versão ${nova} disponível`
      : checking
        ? "Procurando versão nova..."
        : "";
  msg.classList.toggle("new", Boolean(nova));
  msg.classList.toggle("hidden", !msg.textContent);
  // Com o automático ligado a versão nova entra sozinha; o botão é para quem desligou
  document.getElementById("updnow").classList.toggle("hidden", !nova || sozinho || Boolean(view.atualizando));
  // Verificar some quando já há versão achada: aí quem age é o Atualizar (ou o automático)
  const check = document.getElementById("updcheck");
  check.classList.toggle("hidden", !view.instalado || Boolean(nova) || Boolean(view.atualizando));
  check.disabled = checking;
}

/** O botão Verificar: procura agora, sem esperar a procura automática de 6 em 6 horas */
async function checkNow() {
  checking = true;
  renderUpdate();
  try {
    const found = await call("check_update_now");
    if (!found) toast(`Nenhuma versão nova: a ${view.versao ?? ""} é a mais nova`);
  } catch {
    // o toast de erro já saiu
  } finally {
    checking = false;
    renderUpdate();
  }
}

async function setAutoUpdate(on) {
  view = { ...view, config: { ...view.config, atualizarSozinho: on } };
  render();
  await call("send_config", { patch: { atualizarSozinho: on } });
}

/** Liga ou desliga o card sem fechar o programa; vale até ligar de novo, mesmo depois de reiniciar */
async function setActive(on) {
  view = { ...view, config: { ...view.config, ativo: on } };
  render();
  await call("send_config", { patch: { ativo: on } });
}

async function setMode(name) {
  // Marca na hora; o presence.mjs grava o config.json e o próximo estado confirma.
  view = { ...view, config: { ...view.config, modoAtivo: name } };
  render();
  await call("send_config", { patch: { modoAtivo: name } });
}

/**
 * A janela tem a altura do painel, sem margem em volta (tray.css); o Rust põe a borda de baixo
 * a TRAY_GAP da barra de tarefas.
 * Medido a cada mudança de tamanho, porque as fontes chegam depois do primeiro desenho.
 */
const panel = document.getElementById("tray");
function fit() {
  invoke("tray_fit", { height: Math.ceil(panel.getBoundingClientRect().height) });
}
new ResizeObserver(fit).observe(panel);
// A letra chega depois do primeiro desenho e muda a largura dos nomes: a fila se ajusta de novo
document.fonts.ready.then(fitPills);

document.getElementById("ativo").addEventListener("click", () => setActive(view.config?.ativo === false));
document.getElementById("updauto").addEventListener("click", () => setAutoUpdate(view.config?.atualizarSozinho === false));
document.getElementById("updnow").addEventListener("click", () => call("update_now"));
document.getElementById("updcheck").addEventListener("click", checkNow);
document.getElementById("settings").addEventListener("click", () => call("show_settings"));
document.getElementById("quit").addEventListener("click", () => call("quit"));
document.getElementById("reconnect").addEventListener("click", () => call("reconnect"));
document.getElementById("config").addEventListener("click", () => call("open_file", { which: "config" }));
document.getElementById("log").addEventListener("click", () => call("open_file", { which: "log" }));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideWindow();
});

await start((next) => {
  // Só redesenha quando algo mudou: o painel pode estar aberto com o mouse em cima dele
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next;
  render();
});
await listen("tray-shown", () => {
  // O anel de foco do último clique não deve receber a próxima abertura
  document.activeElement?.blur();
  fitPills();
  fit();
});
