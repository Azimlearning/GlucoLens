/**
 * Bar widths in 10% steps as static Tailwind classes (no inline styles in feature code).
 * Listed literally so the Tailwind JIT picks them up.
 */
const WIDTHS = ["w-[4%]", "w-[10%]", "w-[20%]", "w-[30%]", "w-[40%]", "w-[50%]", "w-[60%]", "w-[70%]", "w-[80%]", "w-[90%]", "w-full"]

/** ratio 0–1 → width class ("" for zero / invalid). */
export function widthClass(ratio: number): string {
  if (!(ratio > 0)) return ""
  return WIDTHS[Math.min(10, Math.max(0, Math.round(ratio * 10)))]
}
