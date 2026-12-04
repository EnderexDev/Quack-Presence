// A janela do instalador (setup.rs): a pasta, o início com o Windows e o atalho, depois Instalar e
// Abrir. O NSIS roda em silêncio por baixo; a atualização não usa esta janela.
import { invoke, windowControls } from "./common.js";

const $ = (id) => document.getElementById(id);

// Os botões da janela entram antes do setup_info: carregando, a janela já fecha e minimiza.
// O fechar faz o que o X redondo fazia (setup_close, que encerra o processo); o id "close" é o
// mesmo dele, que a bancada usa. Instalando, ele some, como o X sumia, e o Alt+F4 fica preso
// pelo CloseRequested do setup.rs.
const controls = windowControls({ onClose: () => invoke("setup_close") });
controls.querySelector(".close").id = "close";
document.querySelector(".setup-bar").append(controls);
let info = null;
let dir = "";
let startup = true;
let desktop = false;
/** ready, installing, done, error */
let stage = "ready";
let error = "";

function setTog(el, on) {
  el.classList.toggle("off", !on);
  el.setAttribute("aria-checked", String(on));
}

function render() {
  const busy = stage === "installing";
  const noNode = info && !info.node;
  $("root").classList.toggle("done", stage === "done");
  $("close").classList.toggle("hidden", busy);
  $("dir").textContent = dir;
  $("dir").title = dir;
  setTog($("startup"), startup);
  setTog($("desktop"), desktop);
  $("opts").classList.toggle("hidden", stage === "installing" || stage === "done");
  $("progress").classList.toggle("hidden", !busy);
  $("install").classList.toggle("hidden", stage === "installing" || stage === "done");
  $("install").textContent = stage === "error" ? "Tentar de novo" : info?.installed ? `Atualizar para a ${info.version}` : "Instalar";
  $("install").disabled = !info || noNode;
  $("open").classList.toggle("hidden", stage !== "done");

  const line = $("line");
  line.classList.remove("bad");
  if (!info) line.textContent = "Carregando...";
  else if (stage === "installing") line.textContent = "Instalando. O card some do Discord por uns segundos.";
  else if (stage === "done") line.textContent = `Pronto: a ${info.version} está instalada. O ícone fica na bandeja, perto do relógio.`;
  else if (stage === "error") {
    line.textContent = error;
    line.classList.add("bad");
  } else if (noNode) {
    line.textContent = `Falta o Node.js ${info.nodeMin} ou mais novo. Instale pelo nodejs.org e abra este instalador de novo.`;
    line.classList.add("bad");
  } else if (info.installed) line.textContent = `Versão ${info.version} por cima da que já está nesta pasta. O config.json fica como está.`;
  else line.textContent = `Versão ${info.version}. O teu T3 Code e o Roblox no card do Discord, e ele se atualiza sozinho.`;
}

async function install() {
  stage = "installing";
  render();
  try {
    await invoke("setup_install", { dir, startup, desktop });
    stage = "done";
  } catch (e) {
    stage = "error";
    error = String(e);
  }
  render();
}

async function pick() {
  const picked = await invoke("setup_pick_folder");
  if (!picked) return;
  dir = picked;
  info = { ...info, installed: await invoke("setup_installed", { dir }) };
  render();
}

$("pick").addEventListener("click", pick);
$("startup").addEventListener("click", () => {
  startup = !startup;
  render();
});
$("desktop").addEventListener("click", () => {
  desktop = !desktop;
  render();
});
$("install").addEventListener("click", install);
$("open").addEventListener("click", () =>
  invoke("setup_launch", { dir }).catch((e) => {
    stage = "error";
    error = String(e);
    render();
  }),
);

info = await invoke("setup_info");
dir = info.dir;
startup = info.startup;
render();
