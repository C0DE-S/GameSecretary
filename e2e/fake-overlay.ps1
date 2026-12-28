# A see-through window on top of everything that lets clicks through, like the overlay of Discord.
param([string]$Log)
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System.Drawing;
using System.Windows.Forms;
public class OverlayForm : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      var p = base.CreateParams;
      p.ExStyle |= 0x80000 | 0x20 | 0x08000000 | 0x8; // layered, click-through, never active, on top
      return p;
    }
  }
}
'@
$form = New-Object OverlayForm
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.Bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$form.BackColor = [System.Drawing.Color]::Magenta
$form.TransparencyKey = [System.Drawing.Color]::Magenta
$badge = New-Object System.Windows.Forms.Panel
$badge.Bounds = New-Object System.Drawing.Rectangle 20, 20, 160, 80
$badge.BackColor = [System.Drawing.Color]::DarkOrange
$form.Controls.Add($badge)
$form.Add_Shown({ Add-Content $Log 'ready' })
[System.Windows.Forms.Application]::Run($form)
