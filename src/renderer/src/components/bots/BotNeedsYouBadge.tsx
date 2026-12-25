import type React from 'react'
import { NEEDS_YOU_PILL_CLASS_NAME } from '@/components/sidebar/workspace-card/slots/WorktreeCardSlot'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { needsYouLabel } from './needs-you-label'

/** Longer labels than this leave a bot's name no room until the list is wider. */
const SHORT_LABEL_LENGTH = 13

/** What waits on the owner, at a Bots sidebar row's end. A narrow list keeps only the number, at one
 *  width for every row, set by how long the language's label is. */
export function BotNeedsYouBadge({
  count,
  labelRef,
  className
}: {
  count: number
  /** The words, which a narrow list hides. */
  labelRef?: React.Ref<HTMLSpanElement>
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const short = needsYouLabel(t, 99).length <= SHORT_LABEL_LENGTH
  return (
    <span
      className={cn(
        NEEDS_YOU_PILL_CLASS_NAME,
        'min-w-5 shrink justify-center tabular-nums',
        className
      )}
    >
      <span
        ref={labelRef}
        className={cn(
          'truncate leading-4',
          short ? '@max-[14rem]/bot-list:sr-only' : '@max-[17rem]/bot-list:sr-only'
        )}
      >
        {needsYouLabel(t, count)}
      </span>
      <span
        aria-hidden
        className={cn(
          'hidden',
          short ? '@max-[14rem]/bot-list:inline' : '@max-[17rem]/bot-list:inline'
        )}
      >
        {count}
      </span>
    </span>
  )
}
