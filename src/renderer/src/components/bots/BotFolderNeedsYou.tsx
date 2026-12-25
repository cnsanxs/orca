import { useRef, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { BotNeedsYouBadge } from './BotNeedsYouBadge'
import { useFolderAttention, type BotAskCounts, type FolderReview } from './bot-folder-attention'
import type { BotSidebarSelectionEntry as Entry } from './use-bot-sidebar-selection'

/** How many decisions wait on the owner; pressing it opens the next one. A narrow header keeps only the number. */
export function BotFolderNeedsYou({
  name,
  members,
  permissions,
  onReview,
  pinned = false
}: {
  /** The folder, or Pinned, for the button's spoken name. */
  name: string
  /** Those whose decisions no separate pinned row shows. */
  members: Entry[]
  permissions: BotAskCounts
  onReview: (review: FolderReview, pinned?: boolean) => void
  pinned?: boolean
}) {
  const t = useTranslate()
  const labelRef = useRef<HTMLSpanElement>(null)
  const [tipOpen, setTipOpen] = useState(false)
  const { count, waiting } = useFolderAttention(members, permissions, pinned)
  if (!count) {
    return null
  }
  const label =
    count === 1
      ? t('bots.folders.one', '1 needs you')
      : t('bots.folders.many', '{{count}} need you', { count })
  return (
    // Only names the control where its label is hidden.
    <Tooltip
      open={tipOpen}
      onOpenChange={(open) => setTipOpen(open && (labelRef.current?.offsetWidth ?? 0) <= 1)}
    >
      {/* Its name already says it. */}
      <TooltipTrigger asChild aria-describedby={undefined}>
        <button
          type="button"
          aria-label={`${name} · ${label}`}
          className="group/needs-you flex h-6 shrink-0 cursor-pointer items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onReview(waiting(), pinned)
          }}
        >
          <BotNeedsYouBadge
            count={count}
            labelRef={labelRef}
            className="group-hover/needs-you:bg-agent-question/25"
          />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
