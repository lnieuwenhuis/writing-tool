import type { CSSProperties } from 'react'
import { cn } from '@renderer/lib/cn'

interface ResizableHandleProps {
  initialWidth: number
  side: 'left' | 'right'
  className?: string
  style?: CSSProperties
  onChange: (width: number) => void
  onCommit: (width: number) => void
}

export function ResizableHandle({
  initialWidth,
  side,
  className,
  style,
  onChange,
  onCommit
}: ResizableHandleProps): JSX.Element {
  const startResize = (event: React.MouseEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const startX = event.clientX
    let latestWidth = initialWidth

    const onMouseMove = (moveEvent: MouseEvent): void => {
      const delta = side === 'left' ? moveEvent.clientX - startX : startX - moveEvent.clientX
      latestWidth = initialWidth + delta
      onChange(latestWidth)
    }

    const onMouseUp = (): void => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      onCommit(latestWidth)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === 'left' ? 'Resize left sidebar' : 'Resize story bible panel'}
      tabIndex={0}
      style={style}
      onMouseDown={startResize}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 40 : 16
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          const next = side === 'left' ? initialWidth - step : initialWidth + step
          onChange(next)
          onCommit(next)
        } else if (event.key === 'ArrowRight') {
          event.preventDefault()
          const next = side === 'left' ? initialWidth + step : initialWidth - step
          onChange(next)
          onCommit(next)
        }
      }}
      className={cn(
        'absolute inset-y-0 z-20 w-1.5 cursor-col-resize bg-transparent transition hover:bg-accent/40 focus-visible:bg-accent/60',
        className
      )}
    />
  )
}
