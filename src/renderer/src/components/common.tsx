import type { LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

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
