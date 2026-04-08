import { useRef } from 'react'
import { cn } from '@renderer/lib/cn'

export function ResizableHandle({
  initialWidth,
  side,
  className,
  style,
  onChange,
  onCommit
}: {
  initialWidth: number
  side: 'left' | 'right'
  className?: string
  style?: React.CSSProperties
  onChange: (width: number) => void
  onCommit: (width: number) => void
}): JSX.Element {
  const latestWidth = useRef(initialWidth)

  return (
    <div
      className={cn('drag-handle', className)}
      style={style}
      onMouseDown={(event) => {
        event.preventDefault()
        const startX = event.clientX
        const startWidth = initialWidth

        const onMouseMove = (moveEvent: MouseEvent): void => {
          const delta = moveEvent.clientX - startX
          const nextWidth = side === 'left' ? startWidth + delta : startWidth - delta
          latestWidth.current = nextWidth
          onChange(nextWidth)
        }

        const onMouseUp = (): void => {
          document.removeEventListener('mousemove', onMouseMove)
          document.removeEventListener('mouseup', onMouseUp)
          onCommit(latestWidth.current)
        }

        document.addEventListener('mousemove', onMouseMove)
        document.addEventListener('mouseup', onMouseUp)
      }}
    />
  )
}
