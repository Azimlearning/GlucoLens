import { useEffect, useId, useRef, useState } from "react"
import clsx from "clsx"
import { ChevronDown, Compass, LogOut } from "lucide-react"
import { useAuth } from "@/contexts/AuthContext"
import { initials } from "@/lib/format"

export interface UserMenuProps {
  /** "ink" when placed on the dark sidebar. */
  tone?: "light" | "ink"
  /** Show name + role next to the avatar. */
  showName?: boolean
  className?: string
}

/** Avatar button → dropdown with the user's details and Sign out. Esc / outside click closes. */
export function UserMenu({ tone = "light", showName = false, className }: UserMenuProps) {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  if (!user) return null
  const ink = tone === "ink"
  const roleLabel = user.role === "dietitian" ? "Dietitian" : "Patient"

  const handleLogout = async () => {
    setSigningOut(true)
    try {
      await logout()
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div ref={rootRef} className={clsx("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          "flex items-center gap-2.5 rounded-pill p-1 pr-2 transition-colors duration-fast",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
          ink ? "hover:bg-white/10" : "hover:bg-gl-stone-50",
          showName && "w-full pr-3",
        )}
      >
        <span
          aria-hidden="true"
          className={clsx(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-semibold",
            ink ? "bg-brand-500 text-gl-ink" : "bg-gl-ink text-gl-bg",
          )}
        >
          {initials(user.name)}
        </span>
        {showName ? (
          <span className="min-w-0 flex-1 text-left">
            <span className={clsx("block truncate text-sm font-semibold", ink ? "text-gl-bg" : "text-gl-ink")}>{user.name}</span>
            <span className={clsx("block truncate text-xs", ink ? "text-gl-stone-300" : "text-gl-stone-500")}>{roleLabel}</span>
          </span>
        ) : (
          <span className="sr-only">Account menu for {user.name}</span>
        )}
        <ChevronDown aria-hidden="true" className={clsx("h-4 w-4 shrink-0 transition-transform", open && "rotate-180", ink ? "text-gl-stone-300" : "text-gl-stone-500")} />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          className={clsx(
            "absolute z-50 w-64 overflow-hidden rounded-md border border-gl-stone-100 bg-gl-bg-elev text-gl-ink shadow-gl-lg animate-scale-in",
            ink ? "bottom-full left-0 mb-2" : "right-0 top-full mt-2",
          )}
        >
          <div className="border-b border-gl-stone-100 px-4 py-3">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-gl-stone-500">{user.email}</p>
            <p className="mt-1.5 inline-flex rounded-pill bg-brand-50 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-brand-800">
              {roleLabel}
            </p>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              window.OBTour?.openChecklist()
            }}
            className="flex w-full items-center gap-2.5 border-b border-gl-stone-100 px-4 py-3 text-sm font-semibold transition-colors hover:bg-gl-stone-50 focus-visible:bg-gl-stone-50 focus-visible:outline-none"
          >
            <Compass aria-hidden="true" className="h-4 w-4" />
            Show me around
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            disabled={signingOut}
            className="flex w-full items-center gap-2.5 px-4 py-3 text-sm font-semibold text-gl-red-ink transition-colors hover:bg-gl-red-soft/50 focus-visible:bg-gl-red-soft/50 focus-visible:outline-none disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="h-4 w-4" />
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  )
}
