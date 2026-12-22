import { HeartHandshake } from "lucide-react"
import { Card } from "@/components/shared/Card"
import { Skeleton } from "@/components/shared/Skeleton"
import { initials } from "@/lib/format"
import type { AssignedDietitian } from "@/lib/types"

/**
 * Read-only "your dietitian" card (from the overview's `dietitian`). The patient can't change
 * the assignment. Falls back to a generic label when the backend couldn't resolve the name.
 */
export function DietitianCard({ dietitian, loading }: { dietitian: AssignedDietitian | null | undefined; loading?: boolean }) {
  const name = dietitian ? dietitian.name.trim() || "Your dietitian" : null
  return (
    <Card as="section" aria-label="Your dietitian">
      {loading && !dietitian ? (
        <div className="flex items-center gap-4">
          <Skeleton circle className="h-14 w-14" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-48" />
          </div>
        </div>
      ) : name ? (
        <div className="flex items-start gap-4">
          <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gl-teal font-display text-lg font-semibold text-white">
            {initials(name)}
          </span>
          <div className="min-w-0">
            <p className="eyebrow">Your dietitian</p>
            <p className="font-display text-h4 font-semibold text-gl-ink">{name}</p>
            <p className="mt-1 text-sm text-gl-stone-600">
              Sees the meals, readings and health claims you save here, and gets an alert when something needs attention.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-4">
          <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gl-bg-sunk text-gl-stone-500">
            <HeartHandshake className="h-6 w-6" />
          </span>
          <div>
            <p className="font-display text-h4 font-semibold text-gl-ink">No dietitian linked yet</p>
            <p className="mt-1 text-sm text-gl-stone-600">Ask your clinic to link your account so they can see your progress.</p>
          </div>
        </div>
      )}
    </Card>
  )
}
