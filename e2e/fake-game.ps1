# A borderless full-screen window that stands in for a game and records the input it receives.
param([string]$Log, [switch]$OnTop)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Fake Quest'
$form.FormBorderStyle = 'None'
$form.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$form.StartPosition = 'Manual'
$form.BackColor = [System.Drawing.Color]::SteelBlue
$form.KeyPreview = $true
$form.TopMost = $OnTop
$form.Add_MouseDown({ Add-Content $Log "click $($_.X) $($_.Y)" })
$form.Add_KeyDown({ Add-Content $Log "key $($_.KeyCode)" })
$form.Add_Shown({ $form.Activate(); Add-Content $Log 'ready' })
[System.Windows.Forms.Application]::Run($form)
