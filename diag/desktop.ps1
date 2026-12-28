param([string]$Kind)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$form = New-Object System.Windows.Forms.Form
$form.Text = "Diag $Kind"
$form.BackColor = [System.Drawing.Color]::SteelBlue
if ($Kind -eq 'topmost') { $form.FormBorderStyle = 'None'; $form.StartPosition = 'Manual'; $form.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $form.TopMost = $true }
if ($Kind -eq 'maximized') { $form.WindowState = 'Maximized' }
$form.Add_Shown({ $form.Activate() })
[System.Windows.Forms.Application]::Run($form)
