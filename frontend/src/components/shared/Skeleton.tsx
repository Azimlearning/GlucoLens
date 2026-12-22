import clsx from "clsx"

export interface SkeletonProps {
  className?: string
  /** Render N stacked text lines instead of a single block. */
  lines?: number
  /** Rounded-full (avatars, pills). */
  circle?: boolean
}

/** Shimmering placeholder that matches the shape of the content it stands in for. */
export function Skeleton({ className, lines, circle }: SkeletonProps) {
  if (lines && lines > 1) {
    return (
      <div className={clsx("space-y-2", className)} aria-hidden="true">
        {Array.from({ length: lines }).map((_, i) => (
          <div key={i} className={clsx("gl-skeleton h-3.5 rounded-sm", i === lines - 1 ? "w-3/5" : "w-full")} />
        ))}
      </div>
    )
  }
  return <div aria-hidden="true" className={clsx("gl-skeleton", circle ? "rounded-full" : "rounded-md", className ?? "h-4 w-full")} />
}
