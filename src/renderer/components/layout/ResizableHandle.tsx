import { useRef } from 'react'

export function ResizableHandle({
  initialWidth,
  side,
  onChange,
  onCommit
}: {
  initialWidth: number
  side: 'left' | 'right'
  onChange: (width: number) => void
  onCommit: (width: number) => void
}): JSX.Element {
  const latestWidth = useRef(initialWidth)

  return (
    <div
      className="drag-handle"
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
