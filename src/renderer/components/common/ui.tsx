import { useEffect, useRef, type PropsWithChildren, type ReactNode } from 'react'
import { cn } from '@renderer/lib/cn'

export function Button({
  children,
  className,
  variant = 'primary',
  ...props
}: PropsWithChildren<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  }
>): JSX.Element {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-accent text-white hover:bg-accent/90',
        variant === 'secondary' &&
          'border border-border bg-panelAlt text-text hover:border-accent/50 hover:bg-accentMuted/40',
        variant === 'ghost' && 'text-textMuted hover:bg-panelAlt hover:text-text',
        variant === 'danger' && 'bg-danger text-white hover:bg-danger/90',
        className
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>): JSX.Element {
  return (
    <input
      {...props}
      className={cn(
        'w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm text-text outline-none transition placeholder:text-textMuted focus:border-accent',
        props.className
      )}
    />
  )
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): JSX.Element {
  return (
    <textarea
      {...props}
      className={cn(
        'w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm text-text outline-none transition placeholder:text-textMuted focus:border-accent',
        props.className
      )}
    />
  )
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>): JSX.Element {
  return (
    <select
      {...props}
      className={cn(
        'w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm text-text outline-none transition focus:border-accent',
        props.className
      )}
    />
  )
}

export function Card({
  children,
  className
}: PropsWithChildren<{
  className?: string
}>): JSX.Element {
  return <div className={cn('rounded-2xl border border-border bg-panel shadow-panel', className)}>{children}</div>
}

export function SectionTitle({
  title,
  subtitle,
  actions
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
}): JSX.Element {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold text-text">{title}</h2>
        {subtitle ? <p className="mt-1 text-sm text-textMuted">{subtitle}</p> : null}
      </div>
      {actions}
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action
}: {
  title: string
  description: string
  action?: ReactNode
}): JSX.Element {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-panelAlt/60 px-5 py-8 text-center">
      <h3 className="text-base font-medium text-text">{title}</h3>
      <p className="mt-2 text-sm text-textMuted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ')

export function Modal({
  open,
  title,
  description,
  footer,
  children,
  onClose,
  maxWidthClass = 'max-w-2xl'
}: PropsWithChildren<{
  open: boolean
  title: string
  description?: string
  footer?: ReactNode
  onClose: () => void
  maxWidthClass?: string
}>): JSX.Element | null {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) {
      return
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    const frame = window.requestAnimationFrame(() => {
      const container = dialogRef.current
      if (!container) {
        return
      }
      if (!container.contains(document.activeElement)) {
        const focusables = getFocusableElements(container)
        ;(focusables[0] ?? container).focus()
      }
    })

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }

      if (event.key === 'Tab') {
        const container = dialogRef.current
        if (!container) {
          return
        }
        const focusables = getFocusableElements(container)
        if (focusables.length === 0) {
          event.preventDefault()
          container.focus()
          return
        }
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement
        if (!container.contains(active)) {
          event.preventDefault()
          ;(event.shiftKey ? last : first).focus()
        } else if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKeyDown)
      const previous = previousFocusRef.current
      if (previous && previous.isConnected) {
        previous.focus()
      }
    }
  }, [open])

  if (!open) {
    return null
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 px-4 py-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={cn(
          'flex max-h-[85vh] w-full flex-col overflow-hidden rounded-3xl border border-border bg-panel shadow-panel outline-none',
          maxWidthClass
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border/60 px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-text">{title}</h2>
            {description ? <p className="mt-1 text-sm text-textMuted">{description}</p> : null}
          </div>
          <Button variant="ghost" type="button" className="shrink-0" onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>
        {footer ? (
          <div className="shrink-0 border-t border-border/60 bg-panel px-6 py-4">{footer}</div>
        ) : null}
      </div>
    </div>
  )
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0
  )
}
