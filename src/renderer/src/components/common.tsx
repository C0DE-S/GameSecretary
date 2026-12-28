import type { LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useApp } from '../store'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon
  label: string
  pressed?: boolean
}

export function IconButton({ icon: Icon, label, pressed, className = '', ...rest }: IconButtonProps): ReactNode {
  return (
    <button type="button" className={`icon-btn ${className}`} title={label} aria-label={label} aria-pressed={pressed} {...rest}>
      <Icon size="1.15em" strokeWidth={1.9} />
    </button>
  )
}

/**
 * A transparency slider. While it is being moved, the screen shows exactly what the result looks
 * like during play: `target` is a window's id, or "all".
 */
export function TransparencySlider({
  id,
  target,
  label,
  opacity,
  min,
  className = '',
  onChange
}: {
  id?: string
  target: string
  label: string
  opacity: number
  min: number
  className?: string
  onChange: (opacity: number) => void
}): ReactNode {
  const preview = (on: boolean): void => useApp.setState({ previewing: on ? target : '' })
  const transparency = Math.round((1 - opacity) * 100)
  return (
    <>
      <input
        id={id}
        type="range"
        className={`range range-xs range-primary cursor-pointer ${className}`}
        min={0}
        max={Math.round((1 - min) * 100)}
        step={5}
        value={transparency}
        aria-label={label}
        onPointerDown={() => {
          preview(true)
          addEventListener('pointerup', () => preview(false), { once: true })
          addEventListener('pointercancel', () => preview(false), { once: true })
        }}
        onKeyDown={(e) => e.key.startsWith('Arrow') && preview(true)}
        onKeyUp={() => preview(false)}
        onBlur={() => preview(false)}
        onChange={(e) => onChange((100 - Number(e.target.value)) / 100)}
      />
      <span className="w-12 text-right text-sm tabular-nums">{transparency}%</span>
    </>
  )
}
