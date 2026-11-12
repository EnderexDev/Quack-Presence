# UI nativa contra Tauri/WebView2: o painel da bandeja

Experimento de 12/11/26. Nada aqui substitui o app: são dois protótipos da janela da bandeja
(`app/ui/tray.html`), um em **Slint** (Rust) e outro em **WinUI 3** (C#, Windows App SDK 2.6.5,
unpackaged, .NET 11), medidos contra o Tauri do 1.1.4 com o mesmo script.

![lado a lado](shots/side-by-side.png)

Da esquerda para a direita: Tauri sem animação, Slint com o renderizador por software, WinUI.
Capturas da tela (`CopyFromScreen`), por isso o que aparece nos cantos transparentes é a janela
que estava atrás.

## Resultados

Medidos com `tools/measure.ps1`: janela aberta e sem foco (o foco volta para a janela anterior),
10 s parado e então 30 s de CPU. A memória soma todos os processos da árvore (no Tauri, o exe e
os 7 `msedgewebview2`). Tempo: da criação do processo até a janela existir e até ela ter pixels
amarelos da marca na tela, mediana de 3 aberturas.

| | Memória privada (Gerenciador de Tarefas) | Commit privado | CPU parado, 30 s | Janela aparece | Janela desenhada | Distribuição |
|---|---|---|---|---|---|---|
| Tauri 1.1.4 instalado, painel escondido | 93 MB (+ node 58 MB) | 246 MB (+ node 119 MB) | 0,59 núcleo (+ node 0,016) | | | exe 10,2 MB |
| Tauri, painel aberto | 159 MB | 258 MB | 0,59 núcleo | 581 ms | 691 ms | exe 10,2 MB |
| Tauri sem animação, painel aberto | 141 MB | 231 MB | 0,005 núcleo | 543 ms | 641 ms | exe 10,2 MB |
| Slint, OpenGL (femtovg) | 82 MB (110 no início) | 241 MB | 0 | 337 ms | 425 ms | exe 9,0 MB |
| **Slint, software** | **5,2 MB** | **6,2 MB** | **0** | **63 ms** | **168 ms** | exe 9,0 MB |
| WinUI 3 | 49 MB | 108 MB | 0 | 260 ms | 376 ms | 79 MB / 50 arquivos (ver abaixo) |

"0" de CPU é abaixo da resolução do contador (15,6 ms em 30 s, menos de 0,0005 núcleo).

O commit privado do instalado (246 MB) é o número que bate com os ~264 MB medidos antes; o
Gerenciador de Tarefas mostra a memória privada residente (93 MB).

### Como foi medido

- **Tauri**: o app instalado só foi lido (`tools/measure-installed.ps1`, processos e tamanho do
  exe; nada aberto nem fechado). Para a janela aberta e o tempo de abertura, `tools/tauri-bench.py`
  exporta o HEAD (o código do 1.1.4) para `tauri-bench/` (fora do git) com duas mudanças só de
  bancada: com `QP_BENCH=open` o painel abre ao iniciar no canto de baixo à direita e não se esconde
  ao perder o foco. A variante sem animação acrescenta `animation: none !important` ao
  `style.css`; a branch perf/idle-cpu ainda não compilava quando medi. O exe roda com `--dir`
  numa pasta com o `config.json` e um `presence.status.json` falso (o card do teste de
  `status_view`), sem node, e com `WEBVIEW2_USER_DATA_FOLDER` próprio: o identificador é o mesmo
  do instalado e sem isso o WebView2 entraria nos processos dele.
- **Os protótipos** recebem os mesmos dados, no formato do `get_view`: card tipo 3,
  "Programando · Quack" / "Editando código", modos em ordem alfabética (como o serde_json do
  Tauri entrega), "Cópia de desenvolvimento".
- O Slint compila os dois renderizadores juntos; `SLINT_BACKEND=winit-software` escolhe o de
  software no mesmo exe.

## O que piorou em cada um

**Slint**
- O renderizador por software, o que dá os 5 MB, não desenha o degradê no texto do título (sai
  creme liso), nem as sombras duras (`drop-shadow`), e o fundo em degradê do botão amarelo sai
  com cantos retos. O femtovg desenha tudo isso, mas custa 80 a 110 MB, quase tudo do driver de
  OpenGL. O meio-termo seria trocar as sombras por um retângulo deslocado (como no WinUI) e o
  título por uma imagem.
- Fontes: o Slint não lê woff2 nem os eixos das fontes variáveis. Converti para TTF e tirei
  instâncias estáticas por peso (`tools/woff2ttf.py`, `tools/instance.py`); vão embutidas no exe.
- Sem a logo em SVG com filtros: usei o PNG de 128 px dos ícones.
- Transparência da janela funciona (os cantos arredondados mostram o que está atrás).
- Antes do `show()` o Slint ainda não mede texto, então posicionar a janela exige estimar e
  corrigir logo depois (`src/main.rs`). Esconder da barra de tarefas pede a API do winit (feature
  instável); não fiz.
- Acessibilidade: `accessible-role`/`label` à mão em cada controle; passa pelo AccessKit, não
  testei com o Narrador.
- Licença: a Royalty-free 2.0 permite app desktop fechado, com atribuição ao Slint; ou GPLv3.

**WinUI 3**
- Só Windows, e só Windows 10 1809+.
- Sem janela transparente por pixel: os cantos são os do Windows 11, com uma borda clara de 1 px
  que o tema escuro não esconde, e a sombra dura do painel inteiro some.
- Distribuição: framework-dependent dá 79 MB em 50 arquivos e exige o .NET 11 e o Windows App
  Runtime 2.6 instalados na máquina de quem usa (o instalador teria que baixá-los). 41 MB disso
  são `onnxruntime.dll` e `DirectML.dll`, que o metapacote 2.x traz para as APIs de IA e que um
  projeto que referencie só os pacotes de WinUI deixaria de fora. Self-contained: 238 MB em 440
  arquivos.
- Fontes: o DirectWrite também não lê woff2; usa os mesmos TTF.
- Pegadinhas que custaram rebuilds: o `ContentPresenter` ignora `CharacterSpacing` (o template do
  botão precisou de um `TextBlock`) e o `RadioButton` tem largura mínima 120 por padrão.
- Acessibilidade é o ponto forte: são `Button`, `ToggleButton` e `RadioButton` de verdade, com
  teclado, foco e UI Automation do sistema.
- Build: .NET SDK (instalado via winget nesta sessão) e NuGet; nada de Rust.

## Esforço para portar o app inteiro (bandeja, configurações, instalador)

Hoje a UI é ~400 linhas de HTML/JS/CSS por janela sobre comandos e eventos do Tauri; o backend
(`main.rs`, `setup.rs`, presence.mjs) não muda em nenhuma das opções.

- **Slint**: a bandeja levou umas 440 linhas (346 de `.slint` e 95 de Rust). As configurações são a janela maior
  (listas de projetos, campos, selects, número); o Slint tem os widgets, mas com o visual próprio
  teria que redesenhar cada um, e a rolagem e os campos de texto são onde ele mais difere do HTML.
  Estimo de 3 a 5 dias para as três janelas, mais o ícone da bandeja e o updater, que hoje vêm do
  Tauri (crates `tray-icon` e o updater teriam que ser montados à mão). Fica tudo em Rust, num exe
  só, com o mesmo NSIS.
- **WinUI**: a bandeja levou umas 420 linhas (296 de XAML e 128 de C#). Portar exige reescrever também o backend
  Rust em C# (ou manter o Rust como processo e falar por IPC), trocar o instalador e o updater
  inteiros e levar o runtime junto. Estimo de 1 a 2 semanas, e o app passa a ser só Windows, o
  que ele já é na prática.

Minha opinião: pelo custo de RAM, o ganho grande está no Slint com renderizador por software
(5 MB contra 141 MB do Tauri sem animação), pagando com o degradê e as sombras que teriam que
ser refeitos de outro jeito. A CPU parada empata em zero entre os três depois de tirar as
animações, então a CPU sozinha não justifica a troca. O WinUI economiza menos (49 MB), custa
mais para portar e para distribuir.

## Arquivos

- `slint/`: `cargo build --release`; o exe sai em `slint/target/release/`.
- `winui/`: `dotnet build -c Release` (ou `dotnet publish`).
- `fonts/`, `assets/`: as fontes TTF geradas e as imagens, divididas pelos dois.
- `tools/measure.ps1`, `tools/measure-installed.ps1`, `tools/side-by-side.ps1`, `tools/win.ps1`:
  a medição e a captura. `tools/tauri-bench.py`: a bancada do Tauri.
- `results.jsonl`, `results-installed.jsonl`: os números da tabela; `results-round1.jsonl`: uma
  rodada anterior, antes de corrigir a posição das janelas (mesma ordem de grandeza).
- `shots/`: as capturas de cada caso.

## Depois: três ideias para o Tauri gastar menos memória

Decidido depois desta comparação: fica o Tauri, otimizado. Medi três mudanças sobre o Tauri sem
animação, cada uma sozinha e as três juntas, numa variante "light" da bancada
(`tools/tauri-bench.py`, ligadas por variável de ambiente; `tools/measure-light.sh` roda a matriz).

- **lazy** (`QP_LAZY`): a janela de configurações tem `"create": false` no `tauri.conf.json`, nasce
  no clique (numa thread, porque criar um WebView num comando síncrono trava no Windows) e é
  destruída ao fechar, inclusive pelo Cancelar e pelo Esc (`close()` em vez de `hide()`, com a
  permissão `core:window:allow-close`).
- **memlow** (`QP_MEMLOW`): `ICoreWebView2_19::SetMemoryUsageTargetLevel(LOW)` em toda janela
  escondida, `NORMAL` ao mostrar.
- **gpu**: `--disable-gpu` nos argumentos do WebView2 (no app, `additionalBrowserArgs` da janela,
  junto com os `--disable-features` que o Tauri já passa).

| Painel escondido (o dia a dia) | Memória privada | Commit privado | Processos |
|---|---|---|---|
| Tauri sem animação | 138 MB | 226 MB | exe + 7 |
| lazy | 94 MB | 166 MB | exe + 6 |
| memlow | 29 MB | 257 MB | exe + 7 |
| gpu | 100 MB | 148 MB | exe + 7 |
| **as três** | **22 MB** | **108 MB** | exe + 6 |

| Painel aberto | Memória privada | Commit privado | Até desenhar |
|---|---|---|---|
| Tauri sem animação | 141 MB | 232 MB | 513 ms |
| lazy | 95 MB | 166 MB | 568 ms |
| memlow | 136 MB | 227 MB | 650 ms |
| gpu | 96 a 103 MB | 144 a 152 MB | 568 a 830 ms |
| **as três** | **70 MB** | **108 MB** | 611 ms |

CPU parado ficou entre 0 e 0,008 núcleo em todas (uma medição de gpu deu 0,036 e duas repetições
deram 0,007 e 0,003). Os tempos variam ±150 ms entre rodadas.

- O memlow não libera memória: tira as páginas do conjunto residente (a coluna do Gerenciador de
  Tarefas cai) e o commit fica igual ou sobe. A memória volta do arquivo de paginação quando a
  janela reabre.
- Desligar a GPU não mudou nenhum pixel do painel (`shots/light-compare.png`; as diferenças estão
  só nos cantos transparentes) nem das configurações (`shots/light-settings.png`).
- Teste de função (`tools/test-lazy-settings.ps1`, com as três ligadas): o `--settings`, que passa
  pelo mesmo `show_settings_window` do botão, cria a janela em 0,6 s e ela aparece completa; o Esc
  a destrói e o processo dela sai (8 para 7), com o app ainda rodando.
- Na matriz, a medição lazy com o painel escondido terminou com o app fechado. Não se repetiu:
  60 s de execução direta e duas medições novas (94 MB, exe + 6) correram normais.
- Não testei: reabrir o painel pelo ícone com o memlow ligado (volta para NORMAL; precisa clicar
  no ícone da bandeja) nem o caminho do duplo clique.

### Sem GPU fica mais lento?

`tools/measure-gpu.sh`: 10 aberturas do painel em cada modo e 3 rodadas, alternadas, do
`tools/fps.js` dentro da janela de configurações (6 s rolando 4 px por quadro, ida e volta, e 6 s
com os botões `.press` fazendo a transição do hover a cada 250 ms). Os quadros vêm do
`requestAnimationFrame`; a CPU da árvore de processos, de fora, por fase (`tools/measure-fps.ps1`).
Monitor de 170 Hz.

| | Com GPU | Sem GPU |
|---|---|---|
| Painel desenhado, mediana de 10 | 628 ms | 573 ms |
| Rolando: quadros por segundo | 169,8 a 169,9 | 169,9 |
| Rolando: quadro mais longo | 7,6 a 11,8 ms | 6,0 a 6,1 ms |
| Rolando: CPU | 0,64 a 0,66 núcleo | 0,99 a 1,08 núcleo |
| Botões: quadros por segundo | 169,8 a 170 | 169,9 a 170 |
| Botões: CPU | 0,22 a 0,27 núcleo | 0,14 a 0,24 núcleo |
| Parado (pausa de 2 s entre as fases) | 0,04 a 0,07 núcleo | 0,05 a 0,09 núcleo |
| Painel aberto parado, memória privada | 139 MB | 98 MB |

Nenhum quadro passou de 25 ms em nenhuma rodada. Sem GPU, rolar sem parar custa uns 60% a mais de
CPU (0,4 núcleo a mais) enquanto rola; abrir o painel e animar os botões não mudou.
