import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test'

export const newDataDir = (): string => mkdtempSync(join(tmpdir(), 'gs-e2e-'))

export async function launchApp(dir: string): Promise<{ app: ElectronApplication; page: Page }> {
  // GS_APP points at a packaged build. Without it, the output of "npm run build" is tested.
  const packaged = process.env.GS_APP
  // These make a computer without a graphics card draw like one that has it.
  const gpu = process.env.GS_ARGS ? process.env.GS_ARGS.split(' ') : []
  const file = join(dir, 'data', 'data.json')
  if (gpu.length && !existsSync(file)) {
    mkdirSync(join(dir, 'data'), { recursive: true })
    writeFileSync(file, JSON.stringify({ notes: [], settings: { gpu: true } }))
  }
  const app = await _electron.launch({
    executablePath: packaged,
    args: [...(packaged ? [] : ['.']), ...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--lang=ja', ...gpu],
    env: { ...(process.env as Record<string, string>), GS_DATA_DIR: dir }
  })
  const page = await app.firstWindow()
  await expect(page.locator('[data-mode=active]')).toBeVisible()
  return { app, page }
}

export async function setMode(page: Page, mode: 'active' | 'passive'): Promise<void> {
  await page.evaluate((m) => window.gs.setMode(m), mode)
  await expect(page.locator(`[data-mode=${mode}]`)).toBeAttached()
}

export const windowState = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    return { visible: w.isVisible(), focusable: w.isFocusable(), onTop: w.isAlwaysOnTop() }
  })

export function powershell(script: string): string {
  return execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8' })
}

const USER32 = `Add-Type -Name U -Namespace W -MemberDefinition '
[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr e);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);'`

/** Presses the keys together for real, through Windows. */
export function pressWindowsKeys(...codes: number[]): void {
  const events = [...codes.map((c) => [c, 0]), ...codes.toReversed().map((c) => [c, 2])]
  powershell(
    [USER32, ...events.map(([k, f]) => `[W.U]::keybd_event(${k}, 0, ${f}, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30`)].join('\n')
  )
}

export function clickWindows(x: number, y: number): void {
  powershell(
    [
      USER32,
      `[W.U]::SetCursorPos(${x}, ${y}) | Out-Null`,
      // Jumping there sends no movement to other programs, so nudge the mouse like a hand would.
      ...[1, -1, 1, -1].map((d) => `[W.U]::mouse_event(1, [uint32]'0x${(d >>> 0).toString(16)}', 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60`),
      ...[2, 4].map((f) => `[W.U]::mouse_event(${f}, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 50`)
    ].join('\n')
  )
}

/** The title and process of the window that has the keyboard, to explain a failure. */
export function foregroundWindow(): string {
  return powershell(`Add-Type -Name F -Namespace W -MemberDefinition '
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(System.IntPtr h, System.Text.StringBuilder s, int n);'
$h = [W.F]::GetForegroundWindow(); $p = 0; [W.F]::GetWindowThreadProcessId($h, [ref]$p) | Out-Null
$x = Get-Process -Id $p; $t = New-Object System.Text.StringBuilder 200; $c = New-Object System.Text.StringBuilder 200
[W.F]::GetWindowText($h, $t, 200) | Out-Null; [W.F]::GetClassName($h, $c, 200) | Out-Null
"$h $($x.ProcessName) $p '$t' $c visible=$([W.F]::IsWindowVisible($h))"`).trim()
}

/** Presses Ctrl+Alt+key through the operating system. */
export function pressHotkey(key: string): void {
  if (process.platform === 'win32') pressWindowsKeys(0x11, 0x12, key.toUpperCase().charCodeAt(0))
  else execFileSync('xdotool', ['key', `ctrl+alt+${key}`])
}
