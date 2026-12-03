import {
  hasChallengeReleasePolicy,
  isValidMonthlyManagedChallengeMarkers,
  monthlyReleaseContract,
  validateMonthlySchedule,
} from '../../../src/gateway/monthlyRelease'
import {hasValidChallengeScreens} from '../../../src/gateway/projection'
import {CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ, CHALLENGE_SCREENS_PROJECTION_GROQ} from '../../../src/gateway/query'
import {isReleasedCard, isScheduledMonth} from '../../../src/gateway/publicationIntent'
import {defineArrayMember, defineField, defineType} from 'sanity'
import {
  CARD_PLACEHOLDER_PATTERN,
  daysInMonth,
  formatCivilDate,
  hasNamespaceDelimiter,
  parseYearMonth,
  stripDraftPrefix,
  YEAR_MONTH_PATTERN,
} from '../monthlyHelpers'

type ValidationIssue = {message: string; path: (string | number)[]}

type SlotRecord = {
  _key?: unknown
  dayOfMonth?: unknown
  date?: unknown
  slotStatus?: unknown
  challenge?: {_ref?: unknown}
  withdrawalReason?: unknown
}

type PriorRosterRecord = {
  rosterVersion?: unknown
  finalizedChallengeIds?: unknown
  supersededAt?: unknown
  reason?: unknown
}

type DiscoveryRecord = {
  discoverySlug?: unknown
  title?: unknown
  qualifyingChallenges?: {_ref?: unknown}[]
  card?: {_ref?: unknown}
  reservedCardId?: unknown
}

type FullMonthCardRecord = {
  title?: unknown
  card?: {_ref?: unknown}
  reservedCardId?: unknown
}

type LinkedCardReference = {
  baseRef: string
  rawRef: string
  expectedCategory: 'monthlyThematic' | 'monthlyFull'
  path: (string | number)[]
  label: string
}

type IntroScreenRecord = {
  blocks?: unknown[]
}

type MonthlyPublicationValue = {
  _id?: unknown
  yearMonth?: unknown
  year?: unknown
  month?: unknown
  coverImage?: {asset?: unknown; alt?: unknown}
  publicationStatus?: unknown
  editorialStatus?: unknown
  withdrawn?: unknown
  introduction?: {
    previewScreens?: IntroScreenRecord[]
    welcomeScreen?: IntroScreenRecord
  }
  slots?: SlotRecord[]
  rosterFinalization?: {
    isFinalized?: unknown
    rosterVersion?: unknown
    finalizedAt?: unknown
    finalizedBy?: unknown
    finalizedChallengeIds?: unknown
    priorRosters?: PriorRosterRecord[]
  }
  discoveries?: DiscoveryRecord[]
  fullMonthCard?: FullMonthCardRecord
}

type RemoteChallengeProjection = {
  _id: string
  withdrawn?: boolean
  screens?: unknown
}

type RemoteOtherMonthProjection = {
  _id: string
  yearMonth?: string
  challengeRefs?: string[]
}

type RemoteScriptureCardProjection = {
  _id: string
  cardCategory?: string
  plannedYearMonth?: string
  publicationStatus?: string
  editorialStatus?: string
  withdrawn?: boolean
  hasArtwork?: boolean
  illustrationAlt?: string
  accessibleTranscription?: string
  artworkRightsConfirmed?: boolean
  translation?: string
}

function validateRemoteLinkedCard(
  entry: LinkedCardReference,
  remote: RemoteScriptureCardProjection | undefined,
  monthYearMonth: string | null,
  issues: ValidationIssue[],
): void {
  if (!remote) {
    issues.push({
      message: `Referenced Scripture Card "${entry.baseRef}" for ${entry.label} was not found in the published Sanity perspective. Publish it with release intent before finalizing or scheduling this month.`,
      path: entry.path,
    })
    return
  }

  if (remote.withdrawn === true) {
    issues.push({
      message: `Referenced Scripture Card "${entry.baseRef}" (${entry.label}) is marked withdrawn in its published document.`,
      path: entry.path,
    })
  }

  if (!isReleasedCard(remote)) {
    issues.push({
      message: `Referenced Scripture Card "${entry.baseRef}" (${entry.label}) does not have explicit release intent in its published document.`,
      path: entry.path,
    })
  }

  if (remote.cardCategory !== entry.expectedCategory) {
    issues.push({
      message: `Mislinked Scripture Card "${entry.baseRef}" (${entry.label}): expected cardCategory "${entry.expectedCategory}", found "${String(remote.cardCategory ?? 'unset')}".`,
      path: entry.path,
    })
  }

  if (
    monthYearMonth &&
    typeof remote.plannedYearMonth === 'string' &&
    remote.plannedYearMonth.trim() &&
    remote.plannedYearMonth.trim() !== monthYearMonth
  ) {
    issues.push({
      message: `Mislinked Scripture Card "${entry.baseRef}" (${entry.label}): Card plannedYearMonth "${remote.plannedYearMonth.trim()}" does not match this month "${monthYearMonth}".`,
      path: entry.path,
    })
  }

  if (
    remote.hasArtwork !== true ||
    typeof remote.illustrationAlt !== 'string' ||
    !remote.illustrationAlt.trim() ||
    typeof remote.accessibleTranscription !== 'string' ||
    !remote.accessibleTranscription.trim()
  ) {
    issues.push({
      message: `Referenced Scripture Card "${entry.baseRef}" (${entry.label}) is missing required finished artwork or accessibility metadata (illustrationAlt / accessibleTranscription).`,
      path: entry.path,
    })
  }

  if (remote.artworkRightsConfirmed !== true) {
    issues.push({
      message: `Referenced Scripture Card "${entry.baseRef}" (${entry.label}) is missing confirmed artwork usage rights.`,
      path: entry.path,
    })
  }
}

export const monthlyPublication = defineType({
  name: 'monthlyPublication',
  title: 'Monthly publication',
  type: 'document',
  groups: [
    {name: 'overview', title: 'Month overview', default: true},
    {name: 'slots', title: 'Calendar slots'},
    {name: 'introduction', title: 'Introduction & Welcome'},
    {name: 'discoveries', title: 'Discoveries & Scripture Cards'},
    {name: 'finalization', title: 'Roster finalization'},
    {name: 'publishing', title: 'Publication'},
  ],
  fields: [
    defineField({
      name: 'yearMonth',
      title: 'Publication month (YYYY-MM)',
      type: 'string',
      group: 'overview',
      description: 'Deterministic month key (for example, 2027-03). Document ID must match month-YYYY-MM.',
      validation: Rule =>
        Rule.required().regex(YEAR_MONTH_PATTERN, {
          name: 'YYYY-MM publication month',
        }),
    }),
    defineField({
      name: 'year',
      title: 'Publication year',
      type: 'number',
      group: 'overview',
      validation: Rule => Rule.required().integer().min(2026).max(2100),
    }),
    defineField({
      name: 'month',
      title: 'Publication month number (1–12)',
      type: 'number',
      group: 'overview',
      validation: Rule => Rule.required().integer().min(1).max(12),
    }),
    defineField({
      name: 'title',
      title: 'Monthly theme title',
      type: 'string',
      group: 'overview',
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'subtitle',
      title: 'Short theme subtitle',
      type: 'text',
      rows: 3,
      group: 'overview',
    }),
    defineField({
      name: 'coverImage',
      title: 'Optional cover image',
      type: 'image',
      group: 'overview',
      options: {hotspot: true},
      fields: [
        defineField({
          name: 'alt',
          title: 'Alternative text',
          type: 'string',
          description: 'Blocking-required whenever a cover image is provided.',
          validation: Rule =>
            Rule.custom((value, context) => {
              const parent = context.parent as {asset?: unknown} | undefined
              if (parent?.asset && (typeof value !== 'string' || !value.trim())) {
                return 'Alternative text is required when a cover image is present.'
              }
              return true
            }),
        }),
      ],
    }),
    defineField({
      name: 'defaultSeries',
      title: 'Optional default Challenge series',
      type: 'reference',
      to: [{type: 'challengeSeries'}],
      weak: true,
      group: 'overview',
      description: 'Editorial convenience link only. challengeSeries remains an independent thematic grouping.',
    }),
    defineField({
      name: 'previewNews',
      title: 'Optional monthly preview News link',
      type: 'reference',
      to: [{type: 'newsArticle'}],
      weak: true,
      group: 'overview',
      description: 'Weak reference to news-preview-YYYY-MM so month scheduling and News authoring never deadlock.',
    }),
    defineField({
      name: 'releaseContractVersion',
      title: 'Release contract version',
      type: 'number',
      group: 'publishing',
      options: {
        list: [{title: 'Version 2 (flexible schedule & sparse calendar)', value: 2}],
      },
      description:
        'Explicit opt-in for version 2 flexible UTC scheduling and sparse monthly calendars. Leave unset on legacy civil-day months.',
    }),
    defineField({
      name: 'availableAt',
      title: 'Month UTC availability instant (v2)',
      type: 'datetime',
      group: 'publishing',
      description:
        'Required on scheduled version 2 months. Exact server UTC instant (ISO-8601 ending in Z) when default month teaching becomes available.',
    }),
    defineField({
      name: 'previewAvailableAt',
      title: 'Optional preview UTC availability instant (v2)',
      type: 'datetime',
      group: 'publishing',
      description:
        'Optional exact server UTC instant (ISO-8601 ending in Z, at or before availableAt) when the version 2 advance preview becomes visible.',
    }),
    defineField({
      name: 'publicationStatus',
      title: 'Release intent',
      type: 'string',
      group: 'publishing',
      options: {
        list: [
          {title: 'Hold for release', value: 'held'},
          {title: 'Scheduled for release', value: 'scheduled'},
        ],
        layout: 'radio',
      },
      initialValue: 'held',
      validation: Rule => Rule.custom(value =>
        value == null || value === 'held' || value === 'scheduled'
          ? true
          : 'Choose a valid release intent.',
      ),
    }),
    defineField({
      name: 'editorialStatus',
      type: 'string',
      hidden: true,
      readOnly: true,
    }),
    defineField({
      name: 'withdrawn',
      title: 'Withdraw entire month (emergency)',
      type: 'boolean',
      group: 'publishing',
      initialValue: false,
      description: 'Whole-month emergency suppression switch. Suppresses reader delivery immediately without deleting reader completion history.',
    }),
    defineField({
      name: 'editorialReview',
      type: 'monthlyEditorialReview',
      hidden: true,
      readOnly: true,
    }),
    defineField({
      name: 'introduction',
      title: 'Introduction & Welcome screens',
      type: 'monthlyIntroduction',
      group: 'introduction',
    }),
    defineField({
      name: 'slots',
      title: 'Daily calendar slots (authoritative month roster)',
      type: 'array',
      group: 'slots',
      description:
        'Must contain every civil day 1..N in exact order with deterministic day-01..day-31 keys. Never delete dates during withdrawal; set slotStatus to withdrawn instead.',
      of: [defineArrayMember({type: 'monthlyCalendarSlot'})],
      validation: Rule => Rule.required(),
    }),
    defineField({
      name: 'rosterFinalization',
      title: 'Roster finalization & amendment history',
      type: 'rosterFinalization',
      group: 'finalization',
    }),
    defineField({
      name: 'discoveries',
      title: 'Monthly discoveries',
      type: 'array',
      group: 'discoveries',
      description:
        'Optional thematic Discovery rules. Qualifying Challenges must belong to scheduled slots in this month (and finalizedChallengeIds on legacy months). Titles and artwork stay hidden until earned. Link each discovery’s scriptureCard via card.',
      of: [defineArrayMember({type: 'monthlyDiscovery'})],
      initialValue: [],
    }),
    defineField({
      name: 'fullMonthCard',
      title: 'Full-month Scripture Card',
      type: 'object',
      group: 'discoveries',
      description:
        'Optional full-month goal (always shown last in Monthly Discoveries). Earned only by completing every active Challenge in the finalized monthly roster. On version 2 months, finalize the roster under Roster finalization once all Challenges for the month are scheduled.',
      fields: [
        defineField({
          name: 'title',
          title: 'Goal title',
          type: 'string',
          description: 'For example, Complete March.',
        }),
        defineField({
          name: 'card',
          title: 'Linked Scripture Card',
          type: 'reference',
          to: [{type: 'scriptureCard'}],
          weak: true,
          description:
            'Optional reference to a monthlyFull scriptureCard document (card-<slug>). Linking a Card defines the full-month goal target only; it never records reader awards or exposes unearned artwork.',
        }),
        defineField({
          name: 'reservedCardId',
          title: 'Legacy reserved Scripture Card ID',
          type: 'string',
          description:
            'Optional legacy placeholder card-<slug> ID retained for R08A synthetic fixtures. Prefer linking a scriptureCard document in card.',
          validation: Rule =>
            Rule.custom(value => {
              if (value === undefined || value === null || value === '') return true
              if (typeof value === 'string' && CARD_PLACEHOLDER_PATTERN.test(value)) return true
              return 'Reserved Card ID must follow the deterministic pattern card-<slug>.'
            }),
        }),
      ],
    }),
  ],
  validation: Rule =>
    Rule.custom(async (value, context) => {
      const doc = value as MonthlyPublicationValue | undefined
      if (!doc) return true
      const releaseContract = monthlyReleaseContract(doc as Record<string, unknown>)
      if (releaseContract === 'invalid') {
        return 'Invalid or mixed monthly release contract markers. Use either genuine legacy fields or a valid releaseContractVersion: 2 schedule.'
      }

      if (releaseContract === 'v2') {
        const v2Issues: ValidationIssue[] = []
        const parsedYM = typeof doc.yearMonth === 'string' ? parseYearMonth(doc.yearMonth) : null
        const expectedBaseId = parsedYM && typeof doc.yearMonth === 'string' ? `month-${doc.yearMonth}` : ''
        if (parsedYM && typeof doc.yearMonth === 'string') {
          if (
            typeof doc._id !== 'string'
            || (doc._id !== expectedBaseId && doc._id !== `drafts.${expectedBaseId}`)
          ) {
            v2Issues.push({
              message: `Document _id must be "${expectedBaseId}" or "drafts.${expectedBaseId}" to match yearMonth "${doc.yearMonth}".`,
              path: ['_id'],
            })
          }
          if (doc.year !== parsedYM.year) {
            v2Issues.push({
              message: `Year (${String(doc.year)}) must match yearMonth (${doc.yearMonth}).`,
              path: ['year'],
            })
          }
          if (doc.month !== parsedYM.month) {
            v2Issues.push({
              message: `Month (${String(doc.month)}) must match yearMonth (${doc.yearMonth}).`,
              path: ['month'],
            })
          }
        }
        if (doc.coverImage?.asset && (typeof doc.coverImage.alt !== 'string' || !doc.coverImage.alt.trim())) {
          v2Issues.push({
            message: 'Alternative text is required when a cover image is present.',
            path: ['coverImage', 'alt'],
          })
        }

        const isDraftDoc = typeof doc._id === 'string' && doc._id.startsWith('drafts.')
        const isScheduled = isScheduledMonth(doc)
        if (!isScheduled) {
          return v2Issues.length > 0 ? v2Issues : true
        }

        const normalizedForSchedule = {
          ...(doc as Record<string, unknown>),
          _id: typeof doc._id === 'string' ? stripDraftPrefix(doc._id) : doc._id,
        }
        const schedule = validateMonthlySchedule(normalizedForSchedule)
        if (!schedule.ok) {
          v2Issues.push({
            message: `Invalid version 2 monthly schedule (${schedule.reason}).`,
            path: schedule.slotIndex !== undefined ? ['slots', schedule.slotIndex] : ['availableAt'],
          })
          return v2Issues
        }

        const scheduledSlots = schedule.slots.filter(
          (s): s is Extract<typeof s, {status: 'scheduled'}> => s.status === 'scheduled',
        )
        const previewScreens = Array.isArray(doc.introduction?.previewScreens) ? doc.introduction.previewScreens : []
        const hasValidPreviewScreens =
          previewScreens.length > 0
          && previewScreens.every(screen => Array.isArray(screen?.blocks) && screen.blocks.length > 0)
        const hasValidWelcome =
          Boolean(doc.introduction?.welcomeScreen)
          && Array.isArray(doc.introduction?.welcomeScreen?.blocks)
          && (doc.introduction?.welcomeScreen?.blocks?.length ?? 0) > 0

        if (schedule.previewAvailableAt !== undefined && !hasValidPreviewScreens) {
          v2Issues.push({
            message: 'A scheduled version 2 preview requires at least one non-empty introduction preview screen.',
            path: ['introduction', 'previewScreens'],
          })
        }
        if (scheduledSlots.length > 0) {
          if (!hasValidPreviewScreens) {
            v2Issues.push({
              message: 'A scheduled version 2 teaching month requires non-empty introduction preview screens.',
              path: ['introduction', 'previewScreens'],
            })
          }
          if (!hasValidWelcome) {
            v2Issues.push({
              message: 'A scheduled version 2 teaching month requires a non-empty Welcome screen.',
              path: ['introduction', 'welcomeScreen'],
            })
          }
        }

        const scheduledIdSet = new Set(scheduledSlots.map(s => s.challengeId))
        const v2Discoveries = Array.isArray(doc.discoveries) ? doc.discoveries : []
        const v2SeenSlugs = new Set<string>()
        const v2SeenCardRefs = new Map<string, string>()
        const v2LinkedCardEntries: LinkedCardReference[] = []

        const collectV2CardRef = (
          rawCardRef: unknown,
          legacyReservedId: unknown,
          expectedCategory: 'monthlyThematic' | 'monthlyFull',
          path: (string | number)[],
          label: string,
        ) => {
          const rawRef = typeof rawCardRef === 'string' ? rawCardRef.trim() : ''
          if (!rawRef) return
          if (rawRef.startsWith('drafts.')) {
            v2Issues.push({
              message: `${label} cannot reference draft Scripture Card ID "${rawRef}". Reference the published base ID instead.`,
              path,
            })
            return
          }
          const baseRef = stripDraftPrefix(rawRef)
          if (!CARD_PLACEHOLDER_PATTERN.test(baseRef)) {
            v2Issues.push({
              message: `Linked Scripture Card reference "${rawRef}" (${label}) must follow deterministic identity card-<slug>.`,
              path,
            })
            return
          }
          const priorLabel = v2SeenCardRefs.get(baseRef)
          if (priorLabel !== undefined) {
            v2Issues.push({
              message: `Duplicate Scripture Card "${baseRef}" within this month (already linked in ${priorLabel}).`,
              path,
            })
          } else {
            v2SeenCardRefs.set(baseRef, label)
          }
          if (
            typeof legacyReservedId === 'string'
            && legacyReservedId.trim()
            && legacyReservedId.trim() !== baseRef
          ) {
            v2Issues.push({
              message: `Linked Scripture Card "${baseRef}" (${label}) conflicts with legacy reservedCardId "${legacyReservedId.trim()}".`,
              path,
            })
          }
          v2LinkedCardEntries.push({
            baseRef,
            rawRef,
            expectedCategory,
            path,
            label,
          })
        }

        for (let d = 0; d < v2Discoveries.length; d++) {
          const disc = v2Discoveries[d]
          const slug = typeof disc.discoverySlug === 'string' ? disc.discoverySlug.trim() : ''
          if (slug) {
            if (slug === 'full-month') {
              v2Issues.push({
                message: 'Thematic discoverySlug cannot be "full-month" (reserved for the full-month goal).',
                path: ['discoveries', d, 'discoverySlug'],
              })
            } else if (v2SeenSlugs.has(slug)) {
              v2Issues.push({
                message: `Duplicate discoverySlug "${slug}" within this month.`,
                path: ['discoveries', d, 'discoverySlug'],
              })
            }
            v2SeenSlugs.add(slug)
          }

          const refs = Array.isArray(disc.qualifyingChallenges) ? disc.qualifyingChallenges : []
          for (const refObj of refs) {
            const ref = typeof refObj?._ref === 'string' ? refObj._ref.trim() : ''
            if (!ref) continue
            const baseRef = stripDraftPrefix(ref)
            if (ref.startsWith('drafts.')) {
              v2Issues.push({
                message: `Discovery "${slug || d}" cannot reference draft ID "${ref}".`,
                path: ['discoveries', d, 'qualifyingChallenges'],
              })
            } else if (hasNamespaceDelimiter(baseRef)) {
              v2Issues.push({
                message: `Discovery "${slug || d}" references non-canonical Challenge ID "${ref}".`,
                path: ['discoveries', d, 'qualifyingChallenges'],
              })
            } else if (!scheduledIdSet.has(baseRef)) {
              v2Issues.push({
                message: `Discovery "${slug || d}" references Challenge "${baseRef}" which is not in a scheduled calendar slot of this month.`,
                path: ['discoveries', d, 'qualifyingChallenges'],
              })
            }
          }

          const discLabel = slug ? `discovery "${slug}"` : `discovery #${d + 1}`
          collectV2CardRef(
            disc.card?._ref,
            disc.reservedCardId,
            'monthlyThematic',
            ['discoveries', d, 'card'],
            discLabel,
          )
        }

        collectV2CardRef(
          doc.fullMonthCard?.card?._ref,
          doc.fullMonthCard?.reservedCardId,
          'monthlyFull',
          ['fullMonthCard', 'card'],
          'fullMonthCard',
        )

        const hasFullMonthCard = Boolean(
          typeof doc.fullMonthCard?.card?._ref === 'string' && doc.fullMonthCard.card._ref.trim(),
        )
        const rf = doc.rosterFinalization
        const rawFinalizedIds = Array.isArray(rf?.finalizedChallengeIds) ? rf.finalizedChallengeIds : []
        const rawPriorRosters = Array.isArray(rf?.priorRosters) ? rf.priorRosters : []
        const hasRosterCommitment =
          rf?.isFinalized === true || rawFinalizedIds.length > 0 || rawPriorRosters.length > 0
        const v2RawSlots = Array.isArray(doc.slots) ? doc.slots : []
        const v2WithdrawnSlots = v2RawSlots
          .map((slot, index) => ({slot, index}))
          .filter(entry => entry.slot?.slotStatus === 'withdrawn')

        const finalizedSet = new Set<string>()
        let validFinalizedIds = rawFinalizedIds.length > 0
        for (const item of rawFinalizedIds) {
          if (typeof item !== 'string' || !item.trim() || item.startsWith('drafts.') || hasNamespaceDelimiter(item) || finalizedSet.has(item)) {
            validFinalizedIds = false
            break
          }
          finalizedSet.add(item)
        }
        const v2RosterVersion =
          typeof rf?.rosterVersion === 'number'
          && Number.isInteger(rf.rosterVersion)
          && rf.rosterVersion >= 1
            ? rf.rosterVersion
            : null

        if (hasFullMonthCard || hasRosterCommitment) {
          const matchesScheduled =
            validFinalizedIds
            && finalizedSet.size === scheduledIdSet.size
            && [...scheduledIdSet].every(id => finalizedSet.has(id))

          if (hasFullMonthCard && (rf?.isFinalized !== true || v2RosterVersion === null || !matchesScheduled)) {
            v2Issues.push({
              message:
                'A full-month Scripture Card requires a finalized roster (Roster finalization → Finalize roster from scheduled slots) matching all scheduled Challenges in this month.',
              path: ['rosterFinalization'],
            })
          } else if (rf?.isFinalized === true) {
            if (v2RosterVersion === null) {
              v2Issues.push({
                message: 'Finalized roster requires an integer rosterVersion >= 1.',
                path: ['rosterFinalization', 'rosterVersion'],
              })
            }
            if (!matchesScheduled) {
              v2Issues.push({
                message: `finalizedChallengeIds must exactly match all ${scheduledIdSet.size} active scheduled slot Challenge ID(s) with no drafts or duplicates.`,
                path: ['rosterFinalization', 'finalizedChallengeIds'],
              })
            }
          }

          if (rf?.finalizedAt !== undefined && rf.finalizedAt !== null) {
            if (typeof rf.finalizedAt !== 'string' || !Number.isFinite(Date.parse(rf.finalizedAt))) {
              v2Issues.push({
                message: 'rosterFinalization.finalizedAt must be a valid ISO timestamp.',
                path: ['rosterFinalization', 'finalizedAt'],
              })
            }
          }

          if (rf?.isFinalized === true && v2RosterVersion === 1) {
            if (v2WithdrawnSlots.length > 0) {
              v2Issues.push({
                message: 'Initial roster finalization (rosterVersion 1) cannot contain withdrawn slots. Record an explicit roster amendment (rosterVersion >= 2) with priorRosters.',
                path: ['rosterFinalization', 'rosterVersion'],
              })
            }
            if (rawPriorRosters.length > 0) {
              v2Issues.push({
                message: 'Initial roster finalization (rosterVersion 1) cannot record superseded priorRosters.',
                path: ['rosterFinalization', 'priorRosters'],
              })
            }
          } else if (rf?.isFinalized === true && v2RosterVersion !== null && v2RosterVersion >= 2) {
            if (rawPriorRosters.length < v2RosterVersion - 1) {
              v2Issues.push({
                message: `Amended roster v${v2RosterVersion} requires at least ${v2RosterVersion - 1} prior roster snapshot(s) in priorRosters for audit history.`,
                path: ['rosterFinalization', 'priorRosters'],
              })
            } else {
              const seenPriorVersions = new Set<number>()
              for (let p = 0; p < rawPriorRosters.length; p++) {
                const prior = rawPriorRosters[p]
                if (
                  typeof prior?.rosterVersion !== 'number'
                  || !Number.isInteger(prior.rosterVersion)
                  || prior.rosterVersion < 1
                  || prior.rosterVersion >= v2RosterVersion
                  || seenPriorVersions.has(prior.rosterVersion)
                ) {
                  v2Issues.push({
                    message: `Prior roster entry ${p + 1} must record a unique integer rosterVersion < ${v2RosterVersion}.`,
                    path: ['rosterFinalization', 'priorRosters'],
                  })
                } else {
                  seenPriorVersions.add(prior.rosterVersion)
                }
                const priorIds = Array.isArray(prior?.finalizedChallengeIds) ? prior.finalizedChallengeIds : []
                const priorIdSet = new Set<string>()
                let validPriorIds = priorIds.length > 0
                for (const pid of priorIds) {
                  if (typeof pid !== 'string' || !pid.trim() || pid.startsWith('drafts.') || hasNamespaceDelimiter(pid) || priorIdSet.has(pid)) {
                    validPriorIds = false
                    break
                  }
                  priorIdSet.add(pid)
                }
                if (!validPriorIds) {
                  v2Issues.push({
                    message: `Prior roster entry ${p + 1} must record a non-empty list of unique canonical finalizedChallengeIds.`,
                    path: ['rosterFinalization', 'priorRosters'],
                  })
                }
                if (typeof prior?.supersededAt !== 'string' || !Number.isFinite(Date.parse(prior.supersededAt))) {
                  v2Issues.push({
                    message: `Prior roster entry ${p + 1} must include a valid supersededAt timestamp.`,
                    path: ['rosterFinalization', 'priorRosters'],
                  })
                }
                if (typeof prior?.reason !== 'string' || !prior.reason.trim()) {
                  v2Issues.push({
                    message: `Prior roster entry ${p + 1} must include a non-empty amendment reason.`,
                    path: ['rosterFinalization', 'priorRosters'],
                  })
                }
              }
            }
            for (const entry of v2WithdrawnSlots) {
              if (typeof entry.slot?.withdrawalReason !== 'string' || !entry.slot.withdrawalReason.trim()) {
                v2Issues.push({
                  message: `Withdrawn slot at index ${entry.index + 1} requires an explicit withdrawalReason.`,
                  path: ['slots', entry.index, 'withdrawalReason'],
                })
              }
            }
          }
        }

        if ((scheduledSlots.length > 0 || v2LinkedCardEntries.length > 0 || hasRosterCommitment) && !isDraftDoc) {
          const baseClient = context.getClient?.({apiVersion: '2026-11-01'})
          if (!baseClient || typeof baseClient.fetch !== 'function') {
            v2Issues.push({
              message: 'Fail-closed: Sanity client unavailable to verify published Challenges for scheduled version 2 month.',
              path: ['slots'],
            })
          } else {
            const publishedClient =
              typeof baseClient.withConfig === 'function'
                ? baseClient.withConfig({perspective: 'published'})
                : baseClient
            try {
              const ids = scheduledSlots.map(s => s.challengeId)
              const linkedCardIds = [...new Set(v2LinkedCardEntries.map(e => e.baseRef))]
              const [publishedChallenges, otherMonths, publishedCards, publishedSelf] = await Promise.all([
                ids.length > 0
                  ? publishedClient.fetch<RemoteChallengeProjection[]>(
                      `*[_type == "challenge" && _id in $ids]{
                        _id,
                        withdrawn,
                        ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ},
                        ${CHALLENGE_SCREENS_PROJECTION_GROQ}
                      }`,
                      {ids},
                    )
                  : Promise.resolve([] as RemoteChallengeProjection[]),
                ids.length > 0
                  ? publishedClient.fetch<RemoteOtherMonthProjection[]>(
                      `*[_type == "monthlyPublication" && !(_id in [$baseId, $draftId]) && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && defined(slots)]{
                        _id,
                        yearMonth,
                        "challengeRefs": slots[defined(challenge._ref)].challenge._ref
                      }`,
                      {baseId: expectedBaseId, draftId: `drafts.${expectedBaseId}`},
                    )
                  : Promise.resolve([] as RemoteOtherMonthProjection[]),
                linkedCardIds.length > 0
                  ? publishedClient.fetch<RemoteScriptureCardProjection[]>(
                      `*[_type == "scriptureCard" && _id in $cardIds && !(_id in path("drafts.**"))]{
                        _id,
                        cardCategory,
                        plannedYearMonth,
                        publicationStatus,
                        editorialStatus,
                        withdrawn,
                        "hasArtwork": defined(artwork.asset->url),
                        illustrationAlt,
                        accessibleTranscription,
                        "artworkRightsConfirmed": rightsAndAttribution.usageRightsConfirmed,
                        "translation": scriptureCitation.translation
                      }`,
                      {cardIds: linkedCardIds},
                    )
                  : Promise.resolve([] as RemoteScriptureCardProjection[]),
                publishedClient.fetch<{rosterFinalization?: MonthlyPublicationValue['rosterFinalization']} | null>(
                  `*[_type == "monthlyPublication" && _id == $selfBaseId && !(_id in path("drafts.**")) && !(_id in path("versions.**"))][0]{
                    rosterFinalization
                  }`,
                  {selfBaseId: expectedBaseId},
                ),
              ])

              // Prevent silently rewriting or dropping an already-published finalized roster commitment
              const publishedRf =
                publishedSelf && !Array.isArray(publishedSelf) && typeof publishedSelf === 'object'
                  ? publishedSelf.rosterFinalization
                  : undefined
              if (publishedRf?.isFinalized === true) {
                const pubIds = Array.isArray(publishedRf.finalizedChallengeIds)
                  ? publishedRf.finalizedChallengeIds.filter(
                      (id: unknown): id is string => typeof id === 'string' && id.trim().length > 0,
                    )
                  : []
                const pubSet = new Set<string>(pubIds)
                const pubVersion =
                  typeof publishedRf.rosterVersion === 'number'
                  && Number.isInteger(publishedRf.rosterVersion)
                  && publishedRf.rosterVersion >= 1
                    ? publishedRf.rosterVersion
                    : 1
                const sameAsPublished =
                  rf?.isFinalized === true
                  && validFinalizedIds
                  && finalizedSet.size === pubSet.size
                  && [...pubSet].every(id => finalizedSet.has(id))
                if (!sameAsPublished) {
                  if (rf?.isFinalized !== true || v2RosterVersion === null || v2RosterVersion <= pubVersion) {
                    v2Issues.push({
                      message: `Cannot modify or unfinalize published roster commitment v${pubVersion} without incrementing rosterVersion above ${pubVersion} and preserving the prior roster in priorRosters.`,
                      path: ['rosterFinalization', 'rosterVersion'],
                    })
                  } else {
                    const hasMatchingPriorSnapshot = rawPriorRosters.some(prior => {
                      if (prior?.rosterVersion !== pubVersion) return false
                      const priorIds = Array.isArray(prior.finalizedChallengeIds)
                        ? prior.finalizedChallengeIds.filter((id): id is string => typeof id === 'string')
                        : []
                      return priorIds.length === pubSet.size && priorIds.every(id => pubSet.has(id))
                    })
                    if (!hasMatchingPriorSnapshot) {
                      v2Issues.push({
                        message: `Amending published roster v${pubVersion} to v${v2RosterVersion} must preserve the superseded v${pubVersion} finalizedChallengeIds snapshot in priorRosters.`,
                        path: ['rosterFinalization', 'priorRosters'],
                      })
                    }
                  }
                }
              }
              const byId = new Map<string, RemoteChallengeProjection>()
              if (Array.isArray(publishedChallenges)) {
                for (const item of publishedChallenges) {
                  if (item && typeof item._id === 'string' && !hasNamespaceDelimiter(item._id)) {
                    byId.set(item._id, item)
                  }
                }
              }
              for (const slot of scheduledSlots) {
                const remote = byId.get(slot.challengeId)
                if (!remote) {
                  v2Issues.push({
                    message: `Scheduled Challenge "${slot.challengeId}" was not found in the published perspective.`,
                    path: ['slots'],
                  })
                  continue
                }
                if (!isValidMonthlyManagedChallengeMarkers(remote)) {
                  v2Issues.push({
                    message: `Scheduled Challenge "${slot.challengeId}" must declare releasePolicy: "monthly" without a standalone releaseAt field for version 2 delivery.`,
                    path: ['slots'],
                  })
                }
                if (remote.withdrawn === true) {
                  v2Issues.push({
                    message: `Scheduled Challenge "${slot.challengeId}" is marked withdrawn.`,
                    path: ['slots'],
                  })
                }
                if (!hasValidChallengeScreens(remote.screens)) {
                  v2Issues.push({
                    message: `Scheduled Challenge "${slot.challengeId}" does not have valid published screens.`,
                    path: ['slots'],
                  })
                }
              }

              if (Array.isArray(otherMonths)) {
                for (const other of otherMonths) {
                  const refs = Array.isArray(other?.challengeRefs) ? other.challengeRefs : []
                  for (const ref of refs) {
                    if (typeof ref === 'string' && scheduledIdSet.has(stripDraftPrefix(ref))) {
                      v2Issues.push({
                        message: `Challenge "${stripDraftPrefix(ref)}" is already assigned to another published month (${other.yearMonth || other._id}).`,
                        path: ['slots'],
                      })
                    }
                  }
                }
              }

              if (v2LinkedCardEntries.length > 0) {
                const publishedCardById = new Map<string, RemoteScriptureCardProjection>()
                if (Array.isArray(publishedCards)) {
                  for (const card of publishedCards) {
                    if (card && typeof card._id === 'string' && !card._id.startsWith('drafts.')) {
                      publishedCardById.set(card._id, card)
                    }
                  }
                }
                const normalizedMonthYM =
                  typeof doc.yearMonth === 'string' && doc.yearMonth.trim()
                    ? doc.yearMonth.trim()
                    : null
                for (const entry of v2LinkedCardEntries) {
                  validateRemoteLinkedCard(
                    entry,
                    publishedCardById.get(entry.baseRef),
                    normalizedMonthYM,
                    v2Issues,
                  )
                }
              }
            } catch {
              v2Issues.push({
                message: 'Fail-closed: Unable to reach Sanity (published perspective) to verify version 2 Challenges and Scripture Cards.',
                path: ['slots'],
              })
            }
          }
        }

        return v2Issues.length > 0 ? v2Issues : true
      }

      const issues: ValidationIssue[] = []
      const parsedYM = typeof doc.yearMonth === 'string' ? parseYearMonth(doc.yearMonth) : null

      // 1. Deterministic _id and year/month consistency
      if (parsedYM && typeof doc.yearMonth === 'string') {
        const expectedBaseId = `month-${doc.yearMonth}`
        if (
          typeof doc._id !== 'string' ||
          (doc._id !== expectedBaseId && doc._id !== `drafts.${expectedBaseId}`)
        ) {
          issues.push({
            message: `Document _id must be "${expectedBaseId}" or "drafts.${expectedBaseId}" to match yearMonth "${doc.yearMonth}".`,
            path: ['_id'],
          })
        }
        if (doc.year !== parsedYM.year) {
          issues.push({
            message: `Year (${String(doc.year)}) must match yearMonth (${doc.yearMonth}).`,
            path: ['year'],
          })
        }
        if (doc.month !== parsedYM.month) {
          issues.push({
            message: `Month (${String(doc.month)}) must match yearMonth (${doc.yearMonth}).`,
            path: ['month'],
          })
        }
      }

      // 2. Cover image alt enforcement
      if (doc.coverImage?.asset && (typeof doc.coverImage.alt !== 'string' || !doc.coverImage.alt.trim())) {
        issues.push({
          message: 'Alternative text is required when a cover image is present.',
          path: ['coverImage', 'alt'],
        })
      }

      // 3. Slots completeness, ordering, deterministic keys, dates, and intra-month uniqueness
      const slots = Array.isArray(doc.slots) ? doc.slots : []
      const seenChallengeIndices = new Map<string, number>()
      const withdrawnSlotRefs = new Set<string>()
      const activeSlotChallengeRefs: {index: number; rawRef: string; baseRef: string}[] = []

      if (parsedYM && typeof doc.yearMonth === 'string') {
        const expectedLength = daysInMonth(parsedYM.year, parsedYM.month)
        if (slots.length !== expectedLength) {
          issues.push({
            message: `Month ${doc.yearMonth} requires exactly ${expectedLength} ordered calendar slots, found ${slots.length}.`,
            path: ['slots'],
          })
        }

        const slotCheckLimit = Math.min(slots.length, expectedLength)
        for (let i = 0; i < slotCheckLimit; i++) {
          const slot = slots[i]
          const expectedDay = i + 1
          const padded = String(expectedDay).padStart(2, '0')
          const expectedKey = `day-${padded}`
          const expectedDate = formatCivilDate(parsedYM.year, parsedYM.month, expectedDay)

          if (slot._key !== undefined && slot._key !== expectedKey) {
            issues.push({
              message: `Slot ${i + 1} must use deterministic key "${expectedKey}" (received "${String(slot._key)}").`,
              path: ['slots', i, '_key'],
            })
          }
          if (slot.dayOfMonth !== expectedDay) {
            issues.push({
              message: `Slot ${i + 1} must have dayOfMonth ${expectedDay} in sequential calendar order.`,
              path: ['slots', i, 'dayOfMonth'],
            })
          }
          if (slot.date !== expectedDate) {
            issues.push({
              message: `Slot ${expectedDay} must have civil date "${expectedDate}" (received "${String(slot.date)}").`,
              path: ['slots', i, 'date'],
            })
          }

          if (slot.slotStatus !== 'scheduled' && slot.slotStatus !== 'withdrawn') {
            issues.push({
              message: `Slot ${expectedDay} must set slotStatus to "scheduled" or "withdrawn".`,
              path: ['slots', i, 'slotStatus'],
            })
          }

          const rawRef = typeof slot.challenge?._ref === 'string' ? slot.challenge._ref.trim() : ''
          if (rawRef) {
            const baseRef = stripDraftPrefix(rawRef)
            const firstIndex = seenChallengeIndices.get(baseRef)
            if (firstIndex !== undefined) {
              issues.push({
                message: `Challenge "${baseRef}" is assigned more than once in this month (days ${firstIndex + 1} and ${expectedDay}).`,
                path: ['slots', i, 'challenge'],
              })
            } else {
              seenChallengeIndices.set(baseRef, i)
            }

            if (slot.slotStatus === 'withdrawn') {
              withdrawnSlotRefs.add(baseRef)
            } else if (slot.slotStatus === 'scheduled') {
              activeSlotChallengeRefs.push({index: i, rawRef, baseRef})
            }
          }
        }
      }

      // 4. Discovery & fullMonthCard local structural checks (unique slugs, unique Card refs, legacy ID consistency)
      const discoveries = Array.isArray(doc.discoveries) ? doc.discoveries : []
      const seenDiscoverySlugs = new Set<string>()
      const seenCardRefs = new Map<string, string>()
      const linkedCardEntries: LinkedCardReference[] = []

      const collectCardRef = (
        rawCardRef: unknown,
        legacyReservedId: unknown,
        expectedCategory: 'monthlyThematic' | 'monthlyFull',
        path: (string | number)[],
        label: string,
      ) => {
        const rawRef = typeof rawCardRef === 'string' ? rawCardRef.trim() : ''
        if (!rawRef) return

        const baseRef = stripDraftPrefix(rawRef)
        if (!CARD_PLACEHOLDER_PATTERN.test(baseRef)) {
          issues.push({
            message: `Linked Scripture Card reference "${rawRef}" (${label}) must follow deterministic identity card-<slug>.`,
            path,
          })
          return
        }

        const priorLabel = seenCardRefs.get(baseRef)
        if (priorLabel !== undefined) {
          issues.push({
            message: `Duplicate Scripture Card "${baseRef}" within this month (already linked in ${priorLabel}).`,
            path,
          })
        } else {
          seenCardRefs.set(baseRef, label)
        }

        if (
          typeof legacyReservedId === 'string' &&
          legacyReservedId.trim() &&
          legacyReservedId.trim() !== baseRef
        ) {
          issues.push({
            message: `Linked Scripture Card "${baseRef}" (${label}) conflicts with legacy reservedCardId "${legacyReservedId.trim()}".`,
            path,
          })
        }

        linkedCardEntries.push({
          baseRef,
          rawRef,
          expectedCategory,
          path,
          label,
        })
      }

      for (let d = 0; d < discoveries.length; d++) {
        const disc = discoveries[d]
        if (typeof disc.discoverySlug === 'string' && disc.discoverySlug.trim()) {
          if (seenDiscoverySlugs.has(disc.discoverySlug)) {
            issues.push({
              message: `Duplicate discoverySlug "${disc.discoverySlug}" within this month.`,
              path: ['discoveries', d, 'discoverySlug'],
            })
          }
          seenDiscoverySlugs.add(disc.discoverySlug)
        }

        const discLabel =
          typeof disc.discoverySlug === 'string' && disc.discoverySlug.trim()
            ? `discovery "${disc.discoverySlug.trim()}"`
            : `discovery #${d + 1}`
        collectCardRef(
          disc.card?._ref,
          disc.reservedCardId,
          'monthlyThematic',
          ['discoveries', d, 'card'],
          discLabel,
        )
      }

      collectCardRef(
        doc.fullMonthCard?.card?._ref,
        doc.fullMonthCard?.reservedCardId,
        'monthlyFull',
        ['fullMonthCard', 'card'],
        'fullMonthCard',
      )

      const isFinalizedFlag = doc.rosterFinalization?.isFinalized === true
      const isGatedBoundary = isScheduledMonth(doc) || isFinalizedFlag
      if (isGatedBoundary) {
        // 6a. Preview & Welcome Introduction Gates
        const previewScreens = doc.introduction?.previewScreens
        if (!Array.isArray(previewScreens) || previewScreens.length === 0) {
          issues.push({
            message: 'At least one introduction preview screen is required before finalizing or scheduling.',
            path: ['introduction', 'previewScreens'],
          })
        } else {
          const incompleteIdx = previewScreens.findIndex(
            screen => !Array.isArray(screen?.blocks) || screen.blocks.length === 0,
          )
          if (incompleteIdx !== -1) {
            issues.push({
              message: `Preview screen ${incompleteIdx + 1} must contain at least one content block.`,
              path: ['introduction', 'previewScreens'],
            })
          }
        }

        const welcomeScreen = doc.introduction?.welcomeScreen
        if (
          !welcomeScreen ||
          !Array.isArray(welcomeScreen.blocks) ||
          welcomeScreen.blocks.length === 0
        ) {
          issues.push({
            message: 'A complete month-start Welcome screen (with at least one block) is required before finalizing or scheduling.',
            path: ['introduction', 'welcomeScreen'],
          })
        }

        // 6b. Roster Finalization Invariants & Emergency Amendment Rules
        const rf = doc.rosterFinalization
        if (rf?.isFinalized !== true) {
          issues.push({
            message: 'Roster finalization (rosterFinalization.isFinalized = true) is required before approving or scheduling.',
            path: ['rosterFinalization', 'isFinalized'],
          })
        }

        const version = rf?.rosterVersion
        if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
          issues.push({
            message: 'rosterVersion must be a positive integer (>= 1).',
            path: ['rosterFinalization', 'rosterVersion'],
          })
        }

        if (typeof rf?.finalizedAt !== 'string' || !Number.isFinite(Date.parse(rf.finalizedAt))) {
          issues.push({
            message: 'Record a valid finalizedAt timestamp.',
            path: ['rosterFinalization', 'finalizedAt'],
          })
        }

        if (typeof rf?.finalizedBy !== 'string' || !rf.finalizedBy.trim()) {
          issues.push({
            message: 'Record finalizedBy when finalizing the monthly roster.',
            path: ['rosterFinalization', 'finalizedBy'],
          })
        }

        if (typeof version === 'number' && Number.isInteger(version) && version === 1) {
          for (let i = 0; i < slots.length; i++) {
            const slot = slots[i]
            if (slot.slotStatus === 'withdrawn') {
              issues.push({
                message: `Initial roster finalization (rosterVersion 1) cannot contain pre-withdrawn slot on day ${i + 1}.`,
                path: ['slots', i, 'slotStatus'],
              })
            }
            const ref = typeof slot.challenge?._ref === 'string' ? slot.challenge._ref.trim() : ''
            if (!ref) {
              issues.push({
                message: `Slot ${i + 1} must reference an assigned Challenge before finalizing rosterVersion 1.`,
                path: ['slots', i, 'challenge'],
              })
            } else if (ref.startsWith('drafts.')) {
              issues.push({
                message: `Slot ${i + 1} references draft ID "${ref}". Reference the published base Challenge ID instead.`,
                path: ['slots', i, 'challenge'],
              })
            } else if (hasNamespaceDelimiter(ref)) {
              issues.push({
                message: `Slot ${i + 1} references non-canonical Challenge ID "${ref}" containing a namespace delimiter ("."). Canonical published Challenge IDs must not contain ".".`,
                path: ['slots', i, 'challenge'],
              })
            }
          }
        } else if (typeof version === 'number' && Number.isInteger(version) && version >= 2) {
          const priorRosters = Array.isArray(rf?.priorRosters) ? rf.priorRosters : []
          if (priorRosters.length < version - 1) {
            issues.push({
              message: `Amended roster v${version} requires at least ${version - 1} prior roster snapshot(s) in priorRosters for audit history.`,
              path: ['rosterFinalization', 'priorRosters'],
            })
          } else {
            for (let p = 0; p < priorRosters.length; p++) {
              const prior = priorRosters[p]
              if (
                typeof prior?.rosterVersion !== 'number' ||
                !Number.isInteger(prior.rosterVersion) ||
                prior.rosterVersion < 1 ||
                prior.rosterVersion >= version
              ) {
                issues.push({
                  message: `Prior roster entry ${p + 1} must record an integer rosterVersion < ${version}.`,
                  path: ['rosterFinalization', 'priorRosters'],
                })
              }
              if (typeof prior?.supersededAt !== 'string' || !Number.isFinite(Date.parse(prior.supersededAt))) {
                issues.push({
                  message: `Prior roster entry ${p + 1} must include a valid supersededAt timestamp.`,
                  path: ['rosterFinalization', 'priorRosters'],
                })
              }
              if (typeof prior?.reason !== 'string' || !prior.reason.trim()) {
                issues.push({
                  message: `Prior roster entry ${p + 1} must include a non-empty amendment reason.`,
                  path: ['rosterFinalization', 'priorRosters'],
                })
              }
            }
          }

          if (activeSlotChallengeRefs.length === 0) {
            issues.push({
              message: 'At least one active scheduled slot must remain during a roster amendment. Use withdrawn = true to suppress the entire month.',
              path: ['slots'],
            })
          }

          for (let i = 0; i < slots.length; i++) {
            const slot = slots[i]
            if (slot.slotStatus === 'scheduled') {
              const ref = typeof slot.challenge?._ref === 'string' ? slot.challenge._ref.trim() : ''
              if (!ref) {
                issues.push({
                  message: `Active scheduled slot ${i + 1} must reference an assigned Challenge.`,
                  path: ['slots', i, 'challenge'],
                })
              } else if (ref.startsWith('drafts.')) {
                issues.push({
                  message: `Slot ${i + 1} references draft ID "${ref}". Reference the published base Challenge ID instead.`,
                  path: ['slots', i, 'challenge'],
                })
              } else if (hasNamespaceDelimiter(ref)) {
                issues.push({
                  message: `Slot ${i + 1} references non-canonical Challenge ID "${ref}" containing a namespace delimiter ("."). Canonical published Challenge IDs must not contain ".".`,
                  path: ['slots', i, 'challenge'],
                })
              }
            } else if (
              slot.slotStatus === 'withdrawn' &&
              (typeof slot.withdrawalReason !== 'string' || !slot.withdrawalReason.trim())
            ) {
              issues.push({
                message: `Withdrawn slot ${i + 1} requires an explicit withdrawalReason.`,
                path: ['slots', i, 'withdrawalReason'],
              })
            }
          }
        }

        // 6c. Active Roster Equality Check
        const rawFinalizedIds = Array.isArray(rf?.finalizedChallengeIds) ? rf.finalizedChallengeIds : []
        const finalizedIdSet = new Set<string>()
        let hasInvalidFinalizedId = false

        for (const item of rawFinalizedIds) {
          if (typeof item !== 'string' || !item.trim() || item.startsWith('drafts.') || hasNamespaceDelimiter(item)) {
            hasInvalidFinalizedId = true
            break
          }
          if (finalizedIdSet.has(item)) {
            hasInvalidFinalizedId = true
            break
          }
          finalizedIdSet.add(item)
        }

        const expectedActiveIds = new Set(activeSlotChallengeRefs.map(entry => entry.baseRef))
        const setsMatch =
          !hasInvalidFinalizedId &&
          finalizedIdSet.size === expectedActiveIds.size &&
          [...expectedActiveIds].every(id => finalizedIdSet.has(id))

        if (!setsMatch) {
          issues.push({
            message: `finalizedChallengeIds must exactly match the ${expectedActiveIds.size} active scheduled slot Challenge ID(s) with no drafts or duplicates.`,
            path: ['rosterFinalization', 'finalizedChallengeIds'],
          })
        }

        // 6d. V-DISC-SUBSET Invariant & draft-card-ref guard
        for (const entry of linkedCardEntries) {
          if (entry.rawRef.startsWith('drafts.')) {
            issues.push({
              message: `${entry.label} cannot reference draft Scripture Card ID "${entry.rawRef}". Reference the published base ID "${entry.baseRef}".`,
              path: entry.path,
            })
          }
        }

        for (let d = 0; d < discoveries.length; d++) {
          const disc = discoveries[d]
          const refs = Array.isArray(disc.qualifyingChallenges) ? disc.qualifyingChallenges : []
          for (const refObj of refs) {
            const ref = typeof refObj?._ref === 'string' ? refObj._ref.trim() : ''
            if (!ref) continue
            const baseRef = stripDraftPrefix(ref)
            if (ref.startsWith('drafts.')) {
              issues.push({
                message: `Discovery "${String(disc.discoverySlug || d)}" cannot reference draft ID "${ref}".`,
                path: ['discoveries', d, 'qualifyingChallenges'],
              })
            } else if (hasNamespaceDelimiter(baseRef)) {
              issues.push({
                message: `Discovery "${String(disc.discoverySlug || d)}" references non-canonical Challenge ID "${ref}" containing a namespace delimiter (".").`,
                path: ['discoveries', d, 'qualifyingChallenges'],
              })
            } else if (withdrawnSlotRefs.has(baseRef)) {
              issues.push({
                message: `V-DISC-SUBSET violation: Discovery "${String(disc.discoverySlug || d)}" references withdrawn slot Challenge "${baseRef}". Remove or replace it in the amendment.`,
                path: ['discoveries', d, 'qualifyingChallenges'],
              })
            } else if (!expectedActiveIds.has(baseRef) || !finalizedIdSet.has(baseRef)) {
              issues.push({
                message: `V-DISC-SUBSET violation: Discovery "${String(disc.discoverySlug || d)}" references Challenge "${baseRef}" which is not in the active finalized roster.`,
                path: ['discoveries', d, 'qualifyingChallenges'],
              })
            }
          }
        }
      }

      // 7. Network-dependent cross-document verification (never silently pass when gated!)
      const baseClient = typeof context.getClient === 'function'
        ? context.getClient({apiVersion: '2026-11-01'})
        : undefined

      const slotAssignedIds = [...seenChallengeIndices.keys()]

      if (isGatedBoundary) {
        if (!baseClient || typeof baseClient.withConfig !== 'function') {
          issues.push({
            message: 'Fail-closed: An authenticated Sanity client supporting perspective: "published" is required to verify referenced published Challenges and cross-month uniqueness before finalizing or scheduling.',
            path: ['rosterFinalization'],
          })
        } else {
          const publishedClient = baseClient.withConfig({perspective: 'published'})
          if (!publishedClient || typeof publishedClient.fetch !== 'function') {
            issues.push({
              message: 'Fail-closed: Configured published-perspective Sanity client is required before finalizing or scheduling.',
              path: ['rosterFinalization'],
            })
          } else {
            const activeIdsToVerify = [...new Set(activeSlotChallengeRefs.map(entry => entry.baseRef))]
            const linkedCardIds = [...new Set(linkedCardEntries.map(entry => entry.baseRef))]
            const selfBase = typeof doc._id === 'string'
              ? stripDraftPrefix(doc._id)
              : (doc.yearMonth ? `month-${String(doc.yearMonth)}` : '')

            try {
              const [otherMonths, publishedChallenges, publishedCards] = await Promise.all([
                slotAssignedIds.length > 0
                  ? publishedClient.fetch<RemoteOtherMonthProjection[]>(
                      `*[_type == "monthlyPublication" && !(_id in [$baseId, $draftId]) && !(_id in path("drafts.**")) && defined(slots)]{
                        _id,
                        yearMonth,
                        "challengeRefs": slots[defined(challenge._ref)].challenge._ref
                      }`,
                      {baseId: selfBase, draftId: `drafts.${selfBase}`},
                    )
                  : Promise.resolve([] as RemoteOtherMonthProjection[]),
                activeIdsToVerify.length > 0
                  ? publishedClient.fetch<RemoteChallengeProjection[]>(
                      `*[_type == "challenge" && _id in $ids && !(_id in path("drafts.**"))]{
                        _id,
                        withdrawn,
                        ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ},
                        ${CHALLENGE_SCREENS_PROJECTION_GROQ}
                      }`,
                      {ids: activeIdsToVerify},
                    )
                  : Promise.resolve([] as RemoteChallengeProjection[]),
                linkedCardIds.length > 0
                  ? publishedClient.fetch<RemoteScriptureCardProjection[]>(
                      `*[_type == "scriptureCard" && _id in $cardIds && !(_id in path("drafts.**"))]{
                        _id,
                        cardCategory,
                        plannedYearMonth,
                        publicationStatus,
                        editorialStatus,
                        withdrawn,
                        "hasArtwork": defined(artwork.asset->url),
                        illustrationAlt,
                        accessibleTranscription,
                        "artworkRightsConfirmed": rightsAndAttribution.usageRightsConfirmed,
                        "translation": scriptureCitation.translation
                      }`,
                      {cardIds: linkedCardIds},
                    )
                  : Promise.resolve([] as RemoteScriptureCardProjection[]),
              ])

              if (
                !Array.isArray(otherMonths) ||
                !Array.isArray(publishedChallenges) ||
                !Array.isArray(publishedCards)
              ) {
                issues.push({
                  message: 'Fail-closed: Remote Sanity verification returned an invalid response; cannot confirm published Challenge or Scripture Card dependencies.',
                  path: ['rosterFinalization'],
                })
              } else {
                for (const other of otherMonths) {
                  if (!other || (typeof other._id === 'string' && other._id.startsWith('drafts.'))) continue
                  const refs = Array.isArray(other?.challengeRefs) ? other.challengeRefs : []
                  for (const otherRef of refs) {
                    if (typeof otherRef !== 'string') continue
                    const normalizedOtherRef = stripDraftPrefix(otherRef)
                    const conflictSlotIdx = seenChallengeIndices.get(normalizedOtherRef)
                    if (conflictSlotIdx !== undefined) {
                      issues.push({
                        message: `Challenge "${normalizedOtherRef}" is already assigned to another published monthly publication (${other.yearMonth || other._id}).`,
                        path: ['slots', conflictSlotIdx, 'challenge'],
                      })
                    }
                  }
                }

                const publishedById = new Map<string, RemoteChallengeProjection>()
                for (const item of publishedChallenges) {
                  if (item && typeof item._id === 'string' && !item._id.startsWith('drafts.')) {
                    publishedById.set(item._id, item)
                  }
                }

                for (const entry of activeSlotChallengeRefs) {
                  const remote = publishedById.get(entry.baseRef)
                  if (!remote) {
                    issues.push({
                      message: `Referenced Challenge "${entry.baseRef}" was not found in the published Sanity perspective. Publish it before finalizing or scheduling this month.`,
                      path: ['slots', entry.index, 'challenge'],
                    })
                  } else {
                    if (hasChallengeReleasePolicy(remote)) {
                      issues.push({
                        message: 'A managed monthly Challenge requires a compatible monthly release contract.',
                        path: ['slots', entry.index, 'challenge'],
                      })
                    }
                    if (!hasValidChallengeScreens(remote.screens)) {
                      issues.push({
                        message: `Referenced Challenge "${entry.baseRef}" has invalid screens in its published document.`,
                        path: ['slots', entry.index, 'challenge'],
                      })
                    }
                    if (remote.withdrawn === true) {
                      issues.push({
                        message: `Referenced Challenge "${entry.baseRef}" is marked withdrawn in its published document; replace it or withdraw its slot in an amendment.`,
                        path: ['slots', entry.index, 'challenge'],
                      })
                    }
                  }
                }

                if (linkedCardEntries.length > 0) {
                  const publishedCardById = new Map<string, RemoteScriptureCardProjection>()
                  for (const card of publishedCards) {
                    if (card && typeof card._id === 'string' && !card._id.startsWith('drafts.')) {
                      publishedCardById.set(card._id, card)
                    }
                  }
                  const normalizedMonthYM =
                    typeof doc.yearMonth === 'string' && doc.yearMonth.trim()
                      ? doc.yearMonth.trim()
                      : null
                  for (const entry of linkedCardEntries) {
                    validateRemoteLinkedCard(
                      entry,
                      publishedCardById.get(entry.baseRef),
                      normalizedMonthYM,
                      issues,
                    )
                  }
                }
              }
            } catch {
              issues.push({
                message: 'Fail-closed: Unable to reach Sanity (published perspective) to verify referenced published Challenges and cross-month assignments.',
                path: ['rosterFinalization'],
              })
            }
          }
        }
      } else if (slotAssignedIds.length > 0 && baseClient && typeof baseClient.fetch === 'function') {
        // Non-blocking best-effort collision detection during draft editing
        const draftReadClient =
          typeof baseClient.withConfig === 'function'
            ? baseClient.withConfig({perspective: 'published'})
            : baseClient
        const selfBase = typeof doc._id === 'string'
          ? stripDraftPrefix(doc._id)
          : (doc.yearMonth ? `month-${String(doc.yearMonth)}` : '')
        try {
          const otherMonths = await draftReadClient.fetch<RemoteOtherMonthProjection[]>(
            `*[_type == "monthlyPublication" && !(_id in [$baseId, $draftId]) && !(_id in path("drafts.**")) && defined(slots)]{
              _id,
              yearMonth,
              "challengeRefs": slots[defined(challenge._ref)].challenge._ref
            }`,
            {baseId: selfBase, draftId: `drafts.${selfBase}`},
          )
          if (Array.isArray(otherMonths)) {
            for (const other of otherMonths) {
              const refs = Array.isArray(other?.challengeRefs) ? other.challengeRefs : []
              for (const otherRef of refs) {
                if (typeof otherRef !== 'string') continue
                const normalizedOtherRef = stripDraftPrefix(otherRef)
                const conflictSlotIdx = seenChallengeIndices.get(normalizedOtherRef)
                if (conflictSlotIdx !== undefined) {
                  issues.push({
                    message: `Challenge "${normalizedOtherRef}" is already assigned to another monthly publication (${other.yearMonth || other._id}).`,
                    path: ['slots', conflictSlotIdx, 'challenge'],
                  })
                }
              }
            }
          }
        } catch {
          // Offline draft editing does not deadlock on network unavailability; gated boundaries still fail closed.
        }
      }

      return issues.length > 0 ? issues : true
    }),
  orderings: [
    {title: 'Publication month, newest first', name: 'yearMonthDesc', by: [{field: 'yearMonth', direction: 'desc'}]},
    {title: 'Publication month, oldest first', name: 'yearMonthAsc', by: [{field: 'yearMonth', direction: 'asc'}]},
  ],
  preview: {
    select: {
      title: 'title',
      yearMonth: 'yearMonth',
      publicationStatus: 'publicationStatus',
      editorialStatus: 'editorialStatus',
      withdrawn: 'withdrawn',
      media: 'coverImage',
    },
    prepare({title, yearMonth, publicationStatus, editorialStatus, withdrawn, media}) {
      return {
        title: `${yearMonth || 'YYYY-MM'} · ${title || 'Untitled month'}`,
        subtitle: `${isScheduledMonth({publicationStatus, editorialStatus}) ? 'Scheduled' : 'Held'}${withdrawn ? ' · WITHDRAWN' : ''}`,
        media,
      }
    },
  },
})
