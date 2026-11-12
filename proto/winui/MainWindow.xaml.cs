// A janela da bandeja do Quack Presence em WinUI 3. Os dados são os do teste de status_view em
// app/src-tauri/src/main.rs, no formato que o tray.js recebe do get_view; nada fala com o presence.mjs.
using Microsoft.UI;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace QuackPresenceWinUI;

public sealed partial class MainWindow : Window
{
    // view (get_view): o estado e o config.json
    private readonly string app = "StarX Studio", nivel = "ok", estado = "Card no Discord";
    private readonly string tipo = "Assistindo", linha1 = "Programando · Quack", linha2 = "Editando código";
    private readonly string[] modos = ["completo", "discreto", "normal"];
    private string modoAtivo = "normal";
    private readonly string versao = "1.1.4";
    private readonly bool instalado = false; // como o build de bancada do Tauri

    public MainWindow()
    {
        InitializeComponent();

        // Sem moldura, sem barra de título, sempre por cima, fora da barra de tarefas e do Alt+Tab
        var presenter = OverlappedPresenter.Create();
        presenter.SetBorderAndTitleBar(false, false);
        presenter.IsResizable = false;
        presenter.IsMaximizable = false;
        presenter.IsMinimizable = false;
        presenter.IsAlwaysOnTop = true;
        AppWindow.SetPresenter(presenter);
        AppWindow.IsShownInSwitchers = false;

        Render();
        Ativo.Click += (_, _) => { };
        UpdAuto.Click += (_, _) => { };
        Quit.Click += (_, _) => Application.Current.Exit();

        // A altura acompanha o painel, como o tray_fit do Tauri
        Panel.SizeChanged += (_, _) => Fit();
        Fit();
    }

    private void Fit()
    {
        double scale = Panel.XamlRoot?.RasterizationScale ?? GetScale();
        Panel.Measure(new Windows.Foundation.Size(320, double.PositiveInfinity));
        int w = (int)Math.Ceiling(320 * scale);
        int h = (int)Math.Ceiling(Panel.DesiredSize.Height * scale);
        AppWindow.Resize(new Windows.Graphics.SizeInt32(w, h));
        // O canto de baixo à direita da área de trabalho, onde o painel do Tauri abre
        var area = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Primary).WorkArea;
        int gap = (int)Math.Round(10 * scale);
        AppWindow.Move(new Windows.Graphics.PointInt32(area.X + area.Width - w - gap, area.Y + area.Height - h - gap));
    }

    private double GetScale()
    {
        var hwnd = Win32Interop.GetWindowFromWindowId(AppWindow.Id);
        return GetDpiForWindow(hwnd) / 96.0;
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(nint hwnd);

    private void Render()
    {
        AppName.Text = app.ToUpperInvariant();
        Dot.Fill = new SolidColorBrush(nivel switch
        {
            "ok" => ColorHelper.FromArgb(255, 0x4a, 0xde, 0x80),
            "parado" => ColorHelper.FromArgb(255, 0x6e, 0x64, 0x58),
            _ => ColorHelper.FromArgb(255, 0xf2, 0x3f, 0x43),
        });
        Estado.Text = estado;
        Ativo.IsChecked = true;

        Tipo.Text = tipo.ToUpperInvariant();
        CardApp.Text = app;
        CardApp.Visibility = nivel == "ok" ? Visibility.Visible : Visibility.Collapsed;
        Linha1.Text = linha1;
        Linha2.Text = linha2;
        Card.Visibility = linha1 != "" || linha2 != "" ? Visibility.Visible : Visibility.Collapsed;

        ModeRow.Children.Clear();
        ModeRow.ColumnDefinitions.Clear();
        for (int i = 0; i < modos.Length; i++)
        {
            var name = modos[i];
            ModeRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            var b = new RadioButton
            {
                Content = name.ToUpperInvariant(),
                GroupName = "modo",
                IsChecked = name == modoAtivo,
                Style = (Style)Application.Current.Resources["Seg"],
            };
            b.Checked += (_, _) => modoAtivo = name;
            Grid.SetColumn(b, i);
            ModeRow.Children.Add(b);
        }

        UpdTxt.Text = instalado ? "Atualizar sozinho" : "Cópia de desenvolvimento";
        UpdVer.Text = instalado ? $"Versão {versao}" : $"Versão {versao}, não se atualiza";
        UpdAuto.IsChecked = true;
        UpdAuto.Visibility = instalado ? Visibility.Visible : Visibility.Collapsed;
    }
}
