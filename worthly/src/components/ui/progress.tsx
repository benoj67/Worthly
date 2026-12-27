import * as React from 'react'
import { cn } from 'cn'

type ProgressProps = React.ComponentProps<'div'> & {
  value?: number | null
  max?: number
}

function Progress({ className, value = 0, max = 100, ...props }: ProgressProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100
  const safeValue = Number.isFinite(value) ? Math.min(safeMax, Math.max(0, value ?? 0)) : 0

  return (
    <div
      data-slot="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={safeValue}
      className={cn('bg-muted relative h-2 w-full overflow-hidden rounded-full', className)}
      {...props}
    >
      <div
        data-slot="progress-indicator"
        className="bg-primary h-full w-full flex-1 transition-all"
        style={{ transform: `translateX(-${100 - (safeValue / safeMax) * 100}%)` }}
      />
    </div>
  )
}

export { Progress }
