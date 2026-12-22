import { useMemo, useState } from "react"
import { MessageCircleQuestion } from "lucide-react"
import { Card, CardHeader, CardSection } from "@/components/shared/Card"
import { SegmentedControl } from "@/components/shared/SegmentedControl"
import { EmptyState } from "@/components/shared/EmptyState"
import { AgentChip } from "@/components/shared/AgentChip"
import type { MisinfoQuery } from "@/lib/types"
import { HealthClaimCard } from "./HealthClaimCard"

type Filter = "open" | "all"

export interface HealthClaimLogProps {
  claims: MisinfoQuery[]
  pendingIds: Set<string>
  onMarkDiscussed: (queryId: string) => void
}

/** The patient's health-claim checks (from the overview), open ones first. */
export function HealthClaimLog({ claims, pendingIds, onMarkDiscussed }: HealthClaimLogProps) {
  const open = useMemo(() => claims.filter((c) => !c.discussed), [claims])
  const [filter, setFilter] = useState<Filter>(() => (open.length ? "open" : "all"))
  const shown = filter === "open" ? open : claims

  return (
    <Card padding="none" as="section" aria-labelledby="claims-title">
      <CardHeader
        as="h3"
        title={<span id="claims-title">Health claims</span>}
        description="Claims the patient checked with GlucoLens. Discuss them at the next consultation, then mark them discussed."
        action={
          claims.length > 0 ? (
            <SegmentedControl
              label="Filter health claims"
              size="sm"
              options={[
                { value: "open", label: `To discuss ${open.length}` },
                { value: "all", label: `All ${claims.length}` },
              ]}
              value={filter}
              onChange={setFilter}
            />
          ) : undefined
        }
        className="flex-wrap"
      />
      <CardSection>
        {claims.length === 0 ? (
          <EmptyState size="compact" icon={<MessageCircleQuestion />} title="No health claims checked" description="When the patient checks a claim, the verdict and its sources appear here." />
        ) : shown.length === 0 ? (
          <EmptyState size="compact" icon={<MessageCircleQuestion />} title="Nothing left to discuss" description="Every claim has been discussed. Switch to All to review them." />
        ) : (
          <div className="space-y-3">
            {shown.map((c) => (
              <HealthClaimCard key={c.query_id} claim={c} pending={pendingIds.has(c.query_id)} onMarkDiscussed={() => onMarkDiscussed(c.query_id)} />
            ))}
          </div>
        )}
      </CardSection>
      <CardSection divided className="!py-3">
        <AgentChip agent="misinfo" />
      </CardSection>
    </Card>
  )
}
