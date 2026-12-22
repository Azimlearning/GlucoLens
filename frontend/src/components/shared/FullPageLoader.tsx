import { LogoMark } from "./Logo"

/** Branded full-screen loading state (auth resolution, route guards). */
export function FullPageLoader({ label = "Loading GlucoLens…" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gl-bg">
      <LogoMark size={48} className="motion-safe:animate-pulse" />
      <p className="text-sm font-medium text-gl-stone-500">{label}</p>
    </div>
  )
}
