import clsx from "clsx"
import { Check, Leaf, RotateCcw, X } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { AgentChip } from "@/components/shared/AgentChip"
import { Button } from "@/components/shared/Button"

export type SwapState = "open" | "applied" | "dismissed"

export interface SwapSuggestionsProps {
  suggestions: string[]
  /** State per suggestion index. Missing = open. */
  states: Record<number, SwapState>
  onChange: (index: number, state: SwapState) => void
  disabled?: boolean
}

/** Swap ideas from the clinical agent. "I did this" records the swap with the meal; "Not for me" hides it. */
export function SwapSuggestions({ suggestions, states, onChange, disabled }: SwapSuggestionsProps) {
  if (!suggestions.length) return null
  const applied = suggestions.filter((_, i) => states[i] === "applied").length
  const dismissed = suggestions.filter((_, i) => states[i] === "dismissed").length

  return (
    <Card padding="none" as="section">
      <CardHeader
        eyebrow="Make it better"
        title="Simple swaps"
        description="Did you make any of these changes? Tap “I did this” so your dietitian knows."
        icon={<span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-gl-green-soft text-gl-green-ink"><Leaf className="h-5 w-5" /></span>}
      />
      <CardSection>
        <ul className="space-y-2.5">
          {suggestions.map((s, i) => {
            const st = states[i] ?? "open"
            if (st === "dismissed") return null
            return (
              <li
                key={i}
                className={clsx(
                  "rounded-md border p-4 transition-colors",
                  st === "applied" ? "border-gl-green/30 bg-gl-green-soft/60" : "border-gl-stone-100 bg-gl-bg-sunk/50",
                )}
              >
                <p className="text-[15px] leading-relaxed text-gl-ink">{s}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {st === "applied" ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gl-green-ink">
                        <Check aria-hidden="true" className="h-4 w-4" strokeWidth={2.5} /> You did this
                      </span>
                      <Button size="sm" variant="ghost" leftIcon={<RotateCcw />} onClick={() => onChange(i, "open")} disabled={disabled}>
                        Undo
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" variant="ink" leftIcon={<Check />} onClick={() => onChange(i, "applied")} disabled={disabled}>
                        I did this
                      </Button>
                      <Button size="sm" variant="ghost" leftIcon={<X />} onClick={() => onChange(i, "dismissed")} disabled={disabled}>
                        Not for me
                      </Button>
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        {dismissed > 0 && (
          <button
            type="button"
            onClick={() => suggestions.forEach((_, i) => states[i] === "dismissed" && onChange(i, "open"))}
            className="mt-3 rounded-pill text-sm font-semibold text-gl-stone-600 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            Show {dismissed} hidden {dismissed === 1 ? "idea" : "ideas"}
          </button>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <AgentChip agent="clinical" />
          {applied > 0 && <p className="text-xs font-semibold text-gl-green-ink">{applied} swap{applied === 1 ? "" : "s"} will be saved with this meal</p>}
        </div>
      </CardSection>
    </Card>
  )
}
