import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react"
import clsx from "clsx"

export interface TabItem<T extends string = string> {
  id: T
  label: ReactNode
  icon?: ReactNode
  /** Small count/badge after the label. */
  badge?: ReactNode
  disabled?: boolean
  /** data-tour target name (onboarding). */
  tour?: string
}

export interface TabsProps<T extends string = string> {
  items: TabItem<T>[]
  value: T
  onChange: (id: T) => void
  /** Accessible name for the tab list. */
  label: string
  /** Prefix for tab/panel ids so TabPanel can reference them. */
  idPrefix?: string
  className?: string
  /** data-tour target name for the tab list (onboarding). */
  tour?: string
}

/**
 * Underline tabs (WAI-ARIA tabs pattern: arrow keys / Home / End move focus+selection).
 * Render content with <TabPanel idPrefix=… id=… active=…>.
 */
export function Tabs<T extends string>({ items, value, onChange, label, idPrefix = "tabs", className, tour }: TabsProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const listRef = useRef<HTMLDivElement>(null)
  const enabled = items.filter((i) => !i.disabled)
  const activeIndex = items.findIndex((i) => i.id === value)

  // On narrow screens the tab list scrolls sideways: keep the active tab visible (on mount and on change).
  // Same effect as scrollIntoView({ inline: "nearest", block: "nearest" }), but it only scrolls the tab
  // list itself, so the page never jumps vertically when the tabs mount below the fold.
  useEffect(() => {
    const list = listRef.current
    const tab = refs.current[activeIndex]
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return
    const left = tab.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft
    const right = left + tab.offsetWidth
    if (left < list.scrollLeft) list.scrollLeft = left
    else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth
  }, [activeIndex])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = enabled.findIndex((i) => i.id === value)
    let next = -1
    if (e.key === "ArrowRight") next = (idx + 1) % enabled.length
    else if (e.key === "ArrowLeft") next = (idx - 1 + enabled.length) % enabled.length
    else if (e.key === "Home") next = 0
    else if (e.key === "End") next = enabled.length - 1
    if (next < 0) return
    e.preventDefault()
    const target = enabled[next]
    onChange(target.id)
    refs.current[items.indexOf(target)]?.focus()
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      data-tour={tour}
      onKeyDown={onKeyDown}
      className={clsx("flex gap-1 overflow-x-auto border-b border-gl-stone-100 [scrollbar-width:none]", className)}
    >
      {items.map((item, i) => {
        const selected = item.id === value
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="tab"
            data-tour={item.tour}
            id={`${idPrefix}-tab-${item.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${item.id}`}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={clsx(
              "relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold transition-colors duration-fast",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 [&_svg]:h-4 [&_svg]:w-4",
              selected ? "border-brand-500 text-gl-ink" : "border-transparent text-gl-stone-500 hover:text-gl-ink",
              "disabled:opacity-40",
            )}
          >
            {item.icon}
            {item.label}
            {item.badge !== undefined && item.badge !== null && (
              <span className={clsx("rounded-pill px-1.5 text-2xs font-bold", selected ? "bg-gl-ink text-gl-bg" : "bg-gl-stone-100 text-gl-stone-600")}>
                {item.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export interface TabPanelProps {
  id: string
  idPrefix?: string
  active: boolean
  children: ReactNode
  className?: string
}

/** Panel paired with a Tabs item. Inactive panels are not rendered. */
export function TabPanel({ id, idPrefix = "tabs", active, children, className }: TabPanelProps) {
  if (!active) return null
  return (
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${id}`}
      aria-labelledby={`${idPrefix}-tab-${id}`}
      tabIndex={0}
      className={clsx("animate-fade-in focus-visible:outline-none", className)}
    >
      {children}
    </div>
  )
}
