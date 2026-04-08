import { cn } from '@renderer/lib/cn'

export function AppLogo({
  className,
  title = 'WritingTool'
}: {
  className?: string
  title?: string
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 1024 1024"
      className={cn('h-10 w-10', className)}
      fill="none"
      role="img"
      aria-label={title}
    >
      <defs>
        <linearGradient id="app-logo-bg" x1="128" y1="128" x2="896" y2="896" gradientUnits="userSpaceOnUse">
          <stop stopColor="#312E81" />
          <stop offset="0.52" stopColor="#4F46E5" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
        <radialGradient
          id="app-logo-glow"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(304 256) rotate(39.2) scale(462 603)"
        >
          <stop stopColor="white" stopOpacity="0.28" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="app-logo-quill" x1="388" y1="178" x2="636" y2="636" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F8FAFC" />
          <stop offset="1" stopColor="#DBEAFE" />
        </linearGradient>
      </defs>

      <rect x="80" y="80" width="864" height="864" rx="224" fill="url(#app-logo-bg)" />
      <rect
        x="96"
        y="96"
        width="832"
        height="832"
        rx="208"
        fill="url(#app-logo-glow)"
        stroke="rgba(255,255,255,0.10)"
        strokeWidth="12"
      />

      <path
        d="M244 332C318 304 392 302 472 320V660C392 642 318 644 244 672V332Z"
        fill="rgba(255,255,255,0.14)"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="18"
        strokeLinejoin="round"
      />
      <path
        d="M552 320C632 302 706 304 780 332V672C706 644 632 642 552 660V320Z"
        fill="rgba(255,255,255,0.14)"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="18"
        strokeLinejoin="round"
      />
      <path d="M512 308V700" stroke="rgba(255,255,255,0.22)" strokeWidth="16" strokeLinecap="round" />

      <path
        d="M512 178L638 304L570 574L512 636L454 574L386 304L512 178Z"
        fill="url(#app-logo-quill)"
        stroke="rgba(255,255,255,0.72)"
        strokeWidth="16"
        strokeLinejoin="round"
      />
      <path d="M470 470L554 386" stroke="#4338CA" strokeWidth="18" strokeLinecap="round" />
      <circle cx="512" cy="354" r="22" fill="#4338CA" fillOpacity="0.92" />
      <path d="M512 636V742" stroke="rgba(255,255,255,0.86)" strokeWidth="18" strokeLinecap="round" />
      <path d="M470 744L512 700L554 744" stroke="rgba(255,255,255,0.86)" strokeWidth="18" strokeLinecap="round" />

      <path
        d="M708 222L724 260L762 276L724 292L708 330L692 292L654 276L692 260L708 222Z"
        fill="#FDE68A"
        fillOpacity="0.92"
      />
      <path
        d="M286 740C356 718 426 716 488 728"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="14"
        strokeLinecap="round"
      />
      <path
        d="M536 728C598 716 668 718 738 740"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="14"
        strokeLinecap="round"
      />
    </svg>
  )
}
