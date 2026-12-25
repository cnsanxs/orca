import type { Translate } from '@/i18n/use-translate'

/** What a needs-you badge says, seen or spoken. */
export function needsYouLabel(t: Translate, count: number): string {
  return count > 1
    ? t('sidebar.cardSlot.needYouCount', '{{count}} need you', { count })
    : t('sidebar.cardSlot.needsYou', 'Needs you')
}
