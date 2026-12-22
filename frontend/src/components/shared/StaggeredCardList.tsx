import { Children, type ReactNode } from "react"
import clsx from "clsx"

// Written out in full so Tailwind generates them. Children past the last delay share it.
const DELAYS = [
  "[animation-delay:0ms]", "[animation-delay:90ms]", "[animation-delay:180ms]", "[animation-delay:270ms]",
  "[animation-delay:360ms]", "[animation-delay:450ms]", "[animation-delay:540ms]", "[animation-delay:630ms]",
]

export interface StaggeredCardListProps {
  children: ReactNode
  /** Changing this key remounts the list and replays the entrance. */
  animKey?: string | number
  /** Gap between items (Tailwind gap class). */
  gapClassName?: string
  className?: string
  /** @deprecated kept for compatibility; delays are fixed at 90 ms steps. */
  delayBetweenMs?: number
}

/** Reveals children one after another (CSS only; disabled under prefers-reduced-motion). */
export function StaggeredCardList({ children, animKey, gapClassName = "gap-4", className }: StaggeredCardListProps) {
  const items = Children.toArray(children)
  return (
    <div key={animKey} className={clsx("flex flex-col", gapClassName, className)}>
      {items.map((child, i) => (
        <div key={i} className={clsx("motion-safe:animate-rise", DELAYS[Math.min(i, DELAYS.length - 1)])}>
          {child}
        </div>
      ))}
    </div>
  )
}
