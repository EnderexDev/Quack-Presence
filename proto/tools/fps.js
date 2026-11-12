// Roda dentro da janela de configurações (QP_FPS na bancada). Duas fases de 6 s, cada uma
// contando os quadros pelo requestAnimationFrame:
//   ROLAR    a área .scroll desce e sobe 4 px por quadro, o que força layout, pintura e composição;
//   APERTAR  a cada 250 ms os botões .press alternam o translateY do :hover, com a transição de
//            0,2 s do style.css, como o mouse passando por eles.
// O título da janela marca as fases (o measure-fps.ps1 soma a CPU de cada uma) e no fim recebe
// "RESULTADO <json>".
(async () => {
  const win = window.__TAURI__.window.getCurrentWindow();
  const title = (t) => win.setTitle(t);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function phase(name, ms, step) {
    await title(name);
    const gaps = [];
    let last = performance.now();
    const end = last + ms;
    await new Promise((done) => {
      function frame(now) {
        gaps.push(now - last);
        last = now;
        step(now);
        if (now < end) requestAnimationFrame(frame);
        else done();
      }
      requestAnimationFrame(frame);
    });
    gaps.shift();
    gaps.sort((a, b) => a - b);
    const total = gaps.reduce((a, b) => a + b, 0);
    return {
      fps: Math.round((gaps.length / total) * 1000 * 10) / 10,
      p95ms: Math.round(gaps[Math.floor(gaps.length * 0.95)] * 10) / 10,
      maxms: Math.round(gaps[gaps.length - 1] * 10) / 10,
      longFrames: gaps.filter((g) => g > 25).length,
      frames: gaps.length,
    };
  }

  // O formulário desenha depois do get_view; com o config.json inválido a .scroll nunca aparece e
  // o resultado vira um erro em vez de as fases travarem
  let scroller = null;
  for (let i = 0; i < 100 && !scroller; i++) {
    scroller = document.querySelector(".scroll");
    if (!scroller) await wait(100);
  }
  scroller ??= document.querySelector(".scroll");
  if (!scroller) {
    await title("RESULTADO " + JSON.stringify({ erro: "a área .scroll não apareceu em 10 s" }));
    return;
  }
  const buttons = [...document.querySelectorAll(".press")];
  await wait(1000);

  let dir = 4;
  const scroll = await phase("ROLAR", 6000, () => {
    const max = scroller.scrollHeight - scroller.clientHeight;
    if (scroller.scrollTop >= max - 4) dir = -4;
    if (scroller.scrollTop <= 4) dir = 4;
    scroller.scrollTop += dir;
  });
  scroller.scrollTop = 0;
  await title("PAUSA");
  await wait(2000);

  let up = false;
  let flip = 0;
  const press = await phase("APERTAR", 6000, (now) => {
    if (now - flip < 250) return;
    flip = now;
    up = !up;
    for (const b of buttons) b.style.transform = up ? "translateY(-3px)" : "";
  });
  for (const b of buttons) b.style.transform = "";

  await title("RESULTADO " + JSON.stringify({ scroll, press, buttons: buttons.length, max: scroller.scrollHeight - scroller.clientHeight }));
})();
