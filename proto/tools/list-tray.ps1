# Lista os botões da bandeja que a UI Automation enxerga com "Quack" no nome e fecha o menu de
# ícones ocultos, se estiver aberto (o test-tray-click.ps1 abre ele).
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [Windows.Automation.AutomationElement]::RootElement
$cond = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty), ([Windows.Automation.ControlType]::Button)
foreach ($b in $root.FindAll([Windows.Automation.TreeScope]::Descendants, $cond)) {
    $n = $b.Current.Name
    if ($n -match "Quack") { "botão: [$n] classe=$($b.Current.ClassName)" }
}
$all = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ClassNameProperty), "TopLevelWindowForOverflowXamlIsland"
$flyout = $root.FindFirst([Windows.Automation.TreeScope]::Children, $all)
"menu de ícones ocultos aberto: $([bool]$flyout)"
if ($flyout -and $args[0] -eq "fechar") {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.SendKeys]::SendWait("{ESC}")
    Start-Sleep -Milliseconds 500
    "depois do Esc: $([bool]$root.FindFirst([Windows.Automation.TreeScope]::Children, $all))"
}
