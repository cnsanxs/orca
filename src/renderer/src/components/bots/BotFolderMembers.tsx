import { Check, Search, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import { useTranslate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { cn } from '@/lib/class-names'
import { botGroupMemberBots } from '../../../../shared/bots/bot-group-roster'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useBotComputerLabel, useBotHostLabels } from './use-bot-host-label'
import { BotAvatar } from './avatars/BotAvatar'
import { BotPickNoMatches } from './BotPickList'
import { folderNameKey, type BotFolder } from './bot-sidebar-folders'
import { useKnownBotPurposes } from './create/use-bot-purposes'
import type { BotSidebarSelectionEntry as Entry } from './use-bot-sidebar-selection'

type Candidate = { entry: Entry; parent?: BotFolder }
type MemberRow = Candidate & {
  host: string
  about?: string
  kindLabel: string
  isDuplicate: boolean
  nameSearch: string
  parentSearch: string
  aboutSearch: string
  search: string
}

const ROW_HEIGHT_PX = 44
// Half-row peek on capped lists so overflow stays obvious even with overlay scrollbars.
const PEEK_PX = 24
const LIST_MAX_HEIGHT = `calc(round(down, min(18rem, 40vh) - ${PEEK_PX}px, ${ROW_HEIGHT_PX}px) + ${PEEK_PX}px)`
const rowKey = ({ entry }: Candidate) => entry.id
const ownerOf = (entry: Entry) => (entry.kind === 'bot' ? entry.bot : entry.group)

function rowCopy(
  row: MemberRow,
  checked: boolean,
  needle: string,
  multiHost: boolean,
  destination: string | undefined,
  t: ReturnType<typeof useTranslate>
) {
  const { entry, parent, host, about, kindLabel, isDuplicate } = row
  const owner = ownerOf(entry)
  const matchedAbout = Boolean(
    needle &&
    !row.nameSearch.includes(needle) &&
    !row.parentSearch.includes(needle) &&
    row.aboutSearch.includes(needle)
  )
  const folderCue = parent
    ? checked
      ? t('bots.folders.fromFolder', 'From {{name}}', { name: parent.name })
      : t('bots.folders.inFolder', 'In {{name}}', { name: parent.name })
    : ''
  const disambig = isDuplicate
    ? [kindLabel, multiHost ? host : (about?.split(',')[0]?.trim().slice(0, 28) ?? '')]
    : multiHost
      ? [host]
      : []
  const ordered = isDuplicate ? [...disambig, folderCue] : [folderCue, ...disambig]
  const subline = [...new Set([...ordered, matchedAbout ? about : ''].filter(Boolean))].join(' · ')
  const moveSummary =
    parent && destination
      ? t('bots.folders.currentlyInMove', 'In {{from}}, moves to {{to}}', {
          from: parent.name,
          to: destination
        })
      : ''
  return {
    name: owner.name,
    subline,
    fullTitle: [owner.name, kindLabel, multiHost ? host : '', moveSummary, about]
      .filter(Boolean)
      .join(' — '),
    srExtra: [!isDuplicate ? kindLabel : '', moveSummary, !matchedAbout ? about : '']
      .filter(Boolean)
      .join(', ')
  }
}

export function BotFolderMembers({
  eligible,
  selected,
  destination,
  listLabel,
  toggle
}: {
  eligible: readonly Candidate[]
  selected: ReadonlySet<string>
  destination?: string
  listLabel?: string
  toggle: (id: string) => void
}) {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [scroll, setScroll] = useState<HTMLDivElement | null>(null)
  const [canScrollDown, setCanScrollDown] = useState(false)
  const filterRef = useRef<HTMLInputElement>(null)
  const focusRafRef = useRef<number | null>(null)
  const bots = useBots()
  const purposes = useKnownBotPurposes()
  const local =
    useBotComputerLabel(LOCAL_EXECUTION_HOST_ID) ?? t('bots.folders.local', 'This computer')
  const hosts = useMemo(
    () => [...new Set(eligible.map(({ entry }) => ownerOf(entry).hostId))],
    [eligible]
  )
  const labels = useBotHostLabels(hosts)
  const rows = useMemo<MemberRow[]>(() => {
    const nameCounts = new Map<string, number>()
    for (const { entry } of eligible) {
      const key = folderNameKey(ownerOf(entry).name)
      nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1)
    }
    return eligible.map(({ entry, parent }) => {
      const owner = ownerOf(entry)
      const host = labels.get(owner.hostId) ?? local
      const members = entry.kind === 'group' ? botGroupMemberBots(entry.group, bots) : []
      const about =
        entry.kind === 'bot'
          ? purposes.get(botRefKey(entry.bot))
          : members.map((bot) => bot.name).join(', ')
      const kindLabel =
        entry.kind === 'group'
          ? t('bots.folders.groupKind', 'Group · {{count}} bots', {
              count: members.length,
              defaultValue_one: 'Group · {{count}} bot'
            })
          : t('bots.folders.botKind', 'Bot')
      const nameSearch = folderNameKey(owner.name)
      return {
        entry,
        parent,
        host,
        about,
        kindLabel,
        isDuplicate: (nameCounts.get(nameSearch) ?? 0) > 1,
        nameSearch,
        parentSearch: parent ? folderNameKey(parent.name) : '',
        aboutSearch: about ? folderNameKey(about) : '',
        search: folderNameKey([owner.name, parent?.name, host, about].filter(Boolean).join(' '))
      }
    })
  }, [eligible, labels, local, bots, purposes, t])

  const needle = folderNameKey(query)
  const matches = useMemo(
    () => (needle ? rows.filter((row) => row.search.includes(needle)) : rows),
    [rows, needle]
  )
  const effectiveActiveId =
    activeId && matches.some((row) => row.entry.id === activeId)
      ? activeId
      : (matches[0]?.entry.id ?? null)

  const syncScrollCue = useCallback(() => {
    setCanScrollDown(
      scroll !== null && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop > 2
    )
  }, [scroll])

  useEffect(() => {
    syncScrollCue()
    if (!scroll || typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(syncScrollCue)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [scroll, matches.length, syncScrollCue])

  useEffect(
    () => () => {
      if (focusRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(focusRafRef.current)
      }
    },
    []
  )

  const search = (value: string) => {
    scroll?.scrollTo({ top: 0 })
    setQuery(value)
  }

  const focusRowAt = useCallback(
    (index: number) => {
      if (!matches.length) {
        return
      }
      const targetId = matches[Math.max(0, Math.min(matches.length - 1, index))]!.entry.id
      setActiveId(targetId)
      const focusTarget = () => {
        const el = Array.from(
          scroll?.querySelectorAll<HTMLButtonElement>('[data-member-id]') ?? []
        ).find((node) => node.dataset.memberId === targetId)
        if (el?.isConnected) {
          el.scrollIntoView({ block: 'nearest' })
          el.focus()
        }
      }
      focusTarget()
      if (typeof requestAnimationFrame === 'function') {
        if (focusRafRef.current !== null) {
          cancelAnimationFrame(focusRafRef.current)
        }
        focusRafRef.current = requestAnimationFrame(() => {
          focusRafRef.current = null
          focusTarget()
        })
      }
    },
    [matches, scroll]
  )

  const onRowKeyDown = (event: React.KeyboardEvent, id: string) => {
    if (event.key === ' ') {
      event.preventDefault()
      setActiveId(id)
      toggle(id)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      filterRef.current?.focus()
      return
    }
    const index = matches.findIndex((item) => item.entry.id === id)
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusRowAt(index + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (index <= 0) {
        filterRef.current?.focus()
      } else {
        focusRowAt(index - 1)
      }
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusRowAt(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusRowAt(matches.length - 1)
    }
  }

  if (!eligible.length) {
    return (
      <p className="rounded-md bg-foreground/[0.03] px-4 py-7 text-center text-sm text-muted-foreground">
        {t('bots.folders.noMore', 'No other bots or group chats available.')}
      </p>
    )
  }

  const searchLabel = t('common.search', 'Search')
  const multiHost = hosts.length > 1

  return (
    <div className="grid min-w-0 gap-2.5">
      <div className="relative shrink-0">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-[7px] size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={filterRef}
          autoFocus
          density="compact"
          inset="avatarRowSearchIcon"
          focusFeedback="border"
          adornment={query ? 'clearButton' : 'none'}
          className="h-8"
          value={query}
          onChange={(event) => search(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
            } else if (event.key === 'ArrowDown' && matches.length) {
              event.preventDefault()
              const activeIndex = matches.findIndex((row) => row.entry.id === effectiveActiveId)
              focusRowAt(Math.max(activeIndex, 0))
            } else if (event.key === 'Escape' && query) {
              event.preventDefault()
              event.stopPropagation()
              search('')
            }
          }}
          placeholder={searchLabel}
          aria-label={searchLabel}
          autoComplete="off"
        />
        {query ? (
          <button
            type="button"
            aria-label={t('bots.templates.clearSearch', 'Clear search')}
            className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              search('')
              filterRef.current?.focus()
            }}
          >
            <X className="size-3" aria-hidden />
          </button>
        ) : null}
      </div>
      {/* Borderless list aligned flush to the dialog rail; height stays fixed while filtering. */}
      <div className="relative -mx-[7px]">
        <div
          ref={setScroll}
          role="group"
          aria-label={listLabel ?? t('bots.folders.add', 'Add bots or group chats')}
          className="scrollbar-sleek overflow-y-auto"
          style={{ height: rows.length * ROW_HEIGHT_PX, maxHeight: LIST_MAX_HEIGHT }}
          onScroll={syncScrollCue}
        >
          {matches.length ? (
            <VirtualizedList
              rows={matches}
              getRowKey={rowKey}
              scrollElement={scroll}
              estimateRowHeightPx={ROW_HEIGHT_PX}
              fixedRowHeight
              activeRowKey={effectiveActiveId ?? undefined}
              revealActiveRowOnKeyChangeOnly
              renderRow={(row) => {
                const { entry } = row
                const checked = selected.has(entry.id)
                const { name, subline, fullTitle, srExtra } = rowCopy(
                  row,
                  checked,
                  needle,
                  multiHost,
                  destination,
                  t
                )
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    data-member-id={entry.id}
                    tabIndex={effectiveActiveId === entry.id ? 0 : -1}
                    title={fullTitle}
                    className="flex h-11 w-full shrink-0 items-center gap-2.5 rounded-md border border-transparent px-1.5 text-left outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring aria-checked:bg-accent disabled:opacity-50"
                    onMouseDown={(event) => {
                      if (document.activeElement === filterRef.current) {
                        event.preventDefault()
                      }
                    }}
                    onClick={() => {
                      setActiveId(entry.id)
                      toggle(entry.id)
                    }}
                    onKeyDown={(event) => onRowKeyDown(event, entry.id)}
                  >
                    <span className="shrink-0" aria-hidden>
                      {entry.kind === 'bot' ? (
                        <BotAvatar bot={entry.bot} className="size-7 rounded-md text-xs" />
                      ) : (
                        <span className="flex size-7 items-center justify-center rounded-md bg-foreground/[0.06] text-muted-foreground">
                          <Users className="size-4" />
                        </span>
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col justify-center">
                      <span className="truncate text-[13px] leading-[18px]">{name}</span>
                      {subline ? (
                        <span className="truncate text-xs leading-4 text-muted-foreground">
                          {subline}
                        </span>
                      ) : null}
                    </span>
                    {srExtra ? <span className="sr-only">, {srExtra}</span> : null}
                    <span
                      aria-hidden
                      className={cn(
                        'flex size-4 shrink-0 items-center justify-center rounded-sm border',
                        checked
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-muted-foreground'
                      )}
                    >
                      {checked ? <Check className="size-3" strokeWidth={3} /> : null}
                    </span>
                  </button>
                )
              }}
            />
          ) : (
            <BotPickNoMatches filterRef={filterRef} onChange={search} />
          )}
        </div>
        {canScrollDown ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-4.5 bg-gradient-to-b from-transparent to-dialog-surface"
          />
        ) : null}
      </div>
    </div>
  )
}
