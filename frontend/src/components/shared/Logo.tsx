import clsx from "clsx"

export interface LogoProps {
  /** Show the wordmark next to the mark. */
  wordmark?: boolean
  /** "light" on paper, "dark" on ink surfaces. */
  tone?: "light" | "dark"
  size?: "sm" | "md" | "lg"
  className?: string
}

const MARK = { sm: 28, md: 36, lg: 48 }
const WORD = { sm: "text-[17px]", md: "text-[21px]", lg: "text-[28px]" }

/**
 * GlucoLens mark: a saffron lens ring whose inner arc is a glucose curve,
 * on an ink tile. Same artwork as public/favicon.svg.
 */
export function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <rect width="48" height="48" rx="14" fill="#1A1614" />
      <circle cx="24" cy="24" r="13.5" fill="none" stroke="#C8893A" strokeWidth="3.5" />
      <path d="M14.5 27.5 C18 27.5 19 20 22.5 20 S27 29 30.5 29 S33 24.5 34 24" fill="none" stroke="#FBF8F3" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="35.5" cy="12.5" r="3" fill="#E2B469" />
    </svg>
  )
}

/** Brand lockup. */
export function Logo({ wordmark = true, tone = "light", size = "md", className }: LogoProps) {
  return (
    <span className={clsx("inline-flex items-center gap-2.5", className)}>
      <LogoMark size={MARK[size]} className={tone === "dark" ? "ring-1 ring-white/10 rounded-[30%]" : undefined} />
      {wordmark && (
        <span className={clsx("font-display font-semibold tracking-tight", WORD[size], tone === "dark" ? "text-gl-bg" : "text-gl-ink")}>
          Gluco<span className={tone === "dark" ? "text-brand-300" : "text-brand-600"}>Lens</span>
        </span>
      )}
    </span>
  )
}
