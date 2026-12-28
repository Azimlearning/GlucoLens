import type { ReactNode } from "react"
import Link from "next/link"
import clsx from "clsx"
import { Logo, LogoMark } from "./Logo"
import { UserMenu } from "./UserMenu"

export interface NavItem<T extends string = string> {
  id: T
  label: string
  /** lucide icon element, e.g. <Home />. */
  icon: ReactNode
  /** Route-based nav. Omit to use onNavigate (tab-state nav). */
  href?: string
  /** Small count badge (e.g. unseen alerts). */
  badge?: number
}

/** Give `href` to navigate (renders a Next Link) or `onClick` for an in-page action. */
export type PrimaryAction = {
  label: string
  icon: ReactNode
} & ({ href: string; onClick?: never } | { onClick: () => void; href?: never })

/** Renders a PrimaryAction as a Link (href) or a button (onClick). */
function ActionControl({ action, className, iconOnly }: { action: PrimaryAction; className: string; iconOnly?: boolean }) {
  const content = (
    <>
      {action.icon}
      {!iconOnly && action.label}
    </>
  )
  const a11y = iconOnly ? { "aria-label": action.label } : {}
  if (action.href !== undefined) {
    return (
      <Link href={action.href} className={className} {...a11y}>
        {content}
      </Link>
    )
  }
  return (
    <button type="button" onClick={action.onClick} className={className} {...a11y}>
      {content}
    </button>
  )
}

export interface AppShellProps<T extends string = string> {
  navItems: NavItem<T>[]
  activeId: T
  /** Called for items without href. */
  onNavigate?: (id: T) => void
  /** Shown in the top bar (not a heading — the page's PageHeader owns the <h1>). */
  title?: ReactNode
  /** Right side of the top bar, before the user menu. */
  headerActions?: ReactNode
  /** The view's main action: sidebar button on desktop, floating button on mobile. */
  primaryAction?: PrimaryAction
  /** Content width. */
  maxWidth?: "md" | "lg" | "xl" | "full"
  children: ReactNode
}

const MAX_W = { md: "max-w-3xl", lg: "max-w-5xl", xl: "max-w-6xl", full: "max-w-none" }

function NavControl<T extends string>({
  item, active, onNavigate, className, children,
}: {
  item: NavItem<T>
  active: boolean
  onNavigate?: (id: T) => void
  className: string
  children: ReactNode
}) {
  const common = { "aria-current": active ? ("page" as const) : undefined, className }
  if (item.href) {
    return (
      <Link href={item.href} {...common}>
        {children}
      </Link>
    )
  }
  return (
    <button type="button" onClick={() => onNavigate?.(item.id)} {...common}>
      {children}
    </button>
  )
}

function CountBadge({ count, className }: { count?: number; className?: string }) {
  if (!count) return null
  return (
    <span className={clsx("numeric min-w-[1.25rem] rounded-pill bg-gl-red px-1.5 text-center text-2xs font-bold leading-5 text-white", className)}>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> new</span>
    </span>
  )
}

/**
 * Responsive application frame shared by the patient and dietitian apps.
 *  - lg+: fixed ink sidebar (logo, nav, primary action, user) + sticky top bar
 *  - < lg: sticky top bar (logo + user menu) + bottom tab bar (+ floating primary action)
 *
 *   <AppShell navItems={NAV} activeId={tab} onNavigate={setTab} title="Home" primaryAction={{…}}>
 *     <PageHeader title="Good morning, Rahman" />…
 *   </AppShell>
 */
export function AppShell<T extends string>({
  navItems, activeId, onNavigate, title, headerActions, primaryAction, maxWidth = "xl", children,
}: AppShellProps<T>) {
  return (
    <div className="min-h-screen bg-gl-bg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-pill focus:bg-gl-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-gl-bg"
      >
        Skip to content
      </a>

      {/* ── Sidebar (lg+) ── */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-gl-ink text-gl-bg lg:flex">
        <div className="gl-grain-ink pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative flex h-16 items-center px-6">
          <Link href="/" aria-label="GlucoLens home" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
            <Logo tone="dark" size="sm" />
          </Link>
        </div>

        {primaryAction && (
          <div className="relative px-4 pb-2 pt-4">
            <ActionControl
              action={primaryAction}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-pill bg-brand-500 text-[15px] font-semibold text-gl-ink shadow-saffron transition-colors hover:bg-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-gl-ink [&_svg]:h-[18px] [&_svg]:w-[18px]"
            />
          </div>
        )}

        <nav aria-label="Main" className="relative mt-4 flex-1 overflow-y-auto px-3">
          <ul className="space-y-1" data-tour="nav">
            {navItems.map((item) => {
              const active = item.id === activeId
              return (
                <li key={item.id}>
                  <NavControl
                    item={item}
                    active={active}
                    onNavigate={onNavigate}
                    className={clsx(
                      "group relative flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold transition-colors duration-fast",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 [&_svg]:h-5 [&_svg]:w-5",
                      active ? "bg-white/10 text-white" : "text-gl-stone-300 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    {active && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-brand-500" />}
                    <span className={clsx(active ? "text-brand-300" : "text-gl-stone-400 group-hover:text-gl-stone-200")}>{item.icon}</span>
                    <span className="flex-1 text-left">{item.label}</span>
                    <CountBadge count={item.badge} />
                  </NavControl>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="relative border-t border-gl-ink-line p-3">
          <UserMenu tone="ink" showName />
        </div>
      </aside>

      {/* ── Main column ── */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 border-b border-gl-stone-100 bg-gl-bg/85 backdrop-blur supports-[backdrop-filter]:bg-gl-bg/75">
          <div className={clsx("mx-auto flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-10", MAX_W[maxWidth])}>
            <Link href="/" aria-label="GlucoLens home" className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 lg:hidden">
              <LogoMark size={32} />
            </Link>
            {title && <p className="min-w-0 flex-1 truncate font-display text-lg font-semibold text-gl-ink">{title}</p>}
            {!title && <div className="flex-1" />}
            {headerActions && <div className="flex shrink-0 items-center gap-2">{headerActions}</div>}
            <UserMenu className="lg:hidden" />
          </div>
        </header>

        <main id="main" tabIndex={-1} className={clsx("mx-auto px-4 pb-safe-nav pt-6 focus:outline-none sm:px-6 sm:pt-8 lg:px-10 lg:pb-16", MAX_W[maxWidth])}>
          {children}
        </main>
      </div>

      {/* ── Floating primary action (mobile) ── */}
      {primaryAction && (
        <ActionControl
          action={primaryAction}
          iconOnly
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand-500 text-gl-ink shadow-gl-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gl-ink focus-visible:ring-offset-2 lg:hidden [&_svg]:h-6 [&_svg]:w-6"
        />
      )}

      {/* ── Bottom tab bar (mobile) ── */}
      <nav aria-label="Main" data-tour="nav" className="fixed inset-x-0 bottom-0 z-40 border-t border-gl-stone-100 bg-gl-bg-elev/95 pb-safe backdrop-blur lg:hidden">
        <ul className="mx-auto flex max-w-xl items-stretch">
          {navItems.map((item) => {
            const active = item.id === activeId
            return (
              <li key={item.id} className="flex-1">
                <NavControl
                  item={item}
                  active={active}
                  onNavigate={onNavigate}
                  className={clsx(
                    "relative flex h-16 w-full flex-col items-center justify-center gap-1 text-2xs font-semibold transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 [&_svg]:h-[22px] [&_svg]:w-[22px]",
                    active ? "text-gl-ink" : "text-gl-stone-500 hover:text-gl-ink",
                  )}
                >
                  {active && <span aria-hidden="true" className="absolute inset-x-6 top-0 h-0.5 rounded-b-full bg-brand-500" />}
                  <span className={clsx("relative", active && "text-brand-600")}>
                    {item.icon}
                    <CountBadge count={item.badge} className="absolute -right-3 -top-1.5" />
                  </span>
                  {item.label}
                </NavControl>
              </li>
            )
          })}
        </ul>
      </nav>
    </div>
  )
}
