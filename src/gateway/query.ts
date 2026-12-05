export const DEFAULT_SANITY_API_VERSION = '2026-11-01'

export const MONTH_RELEASE_MARKERS_GROQ = `(
      defined(releaseContractVersion) || defined(availableAt) || defined(previewAvailableAt)
      || count(coalesce(slots[slotStatus == "break" || defined(availableAt) || defined(challenge->releasePolicy)], [])) > 0
    )`

/**
 * Private field-presence-preserving projection for `monthlyPublication` release markers.
 * Uses GROQ ellipsis (`...`) so explicit `null` markers remain distinguishable from absent
 * fields via `Object.hasOwn`, while redacting all content, roster, and Card fields to `null`.
 */
export const MONTH_RELEASE_EVIDENCE_GROQ = `
    "hasVersionedMonthlyRelease": ${MONTH_RELEASE_MARKERS_GROQ},
    ...select(defined(releaseContractVersion) => { releaseContractVersion }),
    "releaseEvidence": @ {
      ...,
      "title": null,
      "subtitle": null,
      "coverImage": null,
      "defaultSeries": null,
      "previewNews": null,
      "introduction": null,
      "slots": null,
      "rosterFinalization": null,
      "discoveries": null,
      "fullMonthCard": null,
      "editorialReview": null
    }`

/**
 * Private field-presence-preserving projection for `monthlyCalendarSlot` markers
 * (`availableAt` and `challenge` presence) without exposing `withdrawalReason` text.
 */
export const SLOT_RELEASE_EVIDENCE_GROQ = `
    "slotReleaseEvidence": @ {
      ...,
      "withdrawalReason": null
    }`

/**
 * Private field-presence-preserving projection for `challenge.releasePolicy` markers.
 * Redacts all content, Scripture, slug, and provenance fields to `null`.
 */
export const CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ = `
    ...select(defined(releasePolicy) => { releasePolicy }),
    "challengeReleaseEvidence": @ {
      ...,
      "title": null,
      "slug": null,
      "series": null,
      "summary": null,
      "primaryScripture": null,
      "screens": null,
      "companionLinks": null,
      "keywords": null,
      "supersedesChallengeIds": null,
      "editorialReview": null,
      "importProvenance": null,
      "editorialNotes": null,
      "sourceProvenance": null
    }`

const DUAL_PATH_RELEASE_FILTER_GROQ = `
    withdrawn != true
    && (
      (
        !defined(releasePolicy)
        && count(*[_type == "monthlyPublication" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && ^._id in slots[].challenge._ref]) == 1
        && count(*[
          _type == "monthlyPublication"
          && !(_id in path("drafts.**"))
          && !(_id in path("versions.**"))
          && coalesce(publicationStatus, editorialStatus) == "scheduled"
          && withdrawn != true
          && !${MONTH_RELEASE_MARKERS_GROQ}
          && ^._id in slots[].challenge._ref
          && count(slots[challenge._ref == ^.^._id && slotStatus == "scheduled" && date <= $authorizedLocalDate]) == 1
          && count(slots[challenge._ref == ^.^._id]) == 1
        ]) == 1
      )
      || (
        releasePolicy == "monthly"
        && !defined(releaseAt)
        && count(*[_type == "monthlyPublication" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && ^._id in slots[].challenge._ref]) == 1
        && count(*[
          _type == "monthlyPublication"
          && !(_id in path("drafts.**"))
          && !(_id in path("versions.**"))
          && coalesce(publicationStatus, editorialStatus) == "scheduled"
          && withdrawn != true
          && releaseContractVersion == 2
          && defined(availableAt)
          && dateTime(availableAt) <= dateTime($nowUtc)
          && ^._id in slots[].challenge._ref
          && count(slots[
            challenge._ref == ^.^._id
            && slotStatus == "scheduled"
            && dateTime(coalesce(availableAt, ^.availableAt)) <= dateTime($nowUtc)
          ]) == 1
          && count(slots[challenge._ref == ^.^._id]) == 1
        ]) == 1
      )
      || (
        !defined(releasePolicy)
        && count(*[_type == "monthlyPublication" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && ^._id in slots[].challenge._ref]) == 0
        && defined(releaseAt)
        && dateTime(releaseAt) <= dateTime($nowUtc)
      )
    )`

const MONTHLY_ASSIGNMENTS_PROJECTION_GROQ = `"monthlyAssignments": *[_type == "monthlyPublication" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && ^._id in slots[].challenge._ref] {
      _id,
      yearMonth,
      year,
      month,
      title,
      publicationStatus,
      editorialStatus,
      ${MONTH_RELEASE_EVIDENCE_GROQ},
      withdrawn,
      "slots": slots[] {
        _key,
        dayOfMonth,
        date,
        slotStatus,
        "rawChallengeRef": challenge._ref,
        "challengeRef": challenge._ref,
        "hasWithdrawalReason": defined(withdrawalReason) && length(withdrawalReason) > 0,
        ${SLOT_RELEASE_EVIDENCE_GROQ},
        "challenge": challenge->{
          _id,
          ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ}
        }
      }
    }`

export const CHALLENGE_SCREENS_PROJECTION_GROQ = `
    "screens": screens[]{
      _key,
      _type,
      screenLabel,
      heading,
      "blocks": blocks[]{
        _key,
        _type,
        scripture{
          reference,
          translation,
          textStatus,
          passage,
          practiceStatus
        },
        body,
        text,
        label,
        left{title, body},
        right{title, body},
        footer,
        cards[]{_key, _type, title, body},
        steps[]{_key, _type, title, body},
        cycle,
        returnCaption,
        conclusion,
        question,
        choices[]{_key, _type, label, prompt},
        closing,
        title,
        scriptures[]{
          _key,
          _type,
          reference,
          translation,
          textStatus,
          passage,
          practiceStatus
        },
        paragraphs
      }
    }
`

export const COMPANION_LINKS_PROJECTION_GROQ = `
  "companionLinks": select(defined(companionLinks) => coalesce(companionLinks[]{
    _key,
    _type,
    provider,
    label,
    description,
    url,
    availability
  }, false), null)
`

const FOUNDATION_READING_FIELDS_GROQ = `
    _id,
    _type,
    title,
    "slug": slug.current,
    sortOrder,
    publicationStatus,
    withdrawn,
    summary,
    primaryScripture{
      reference,
      translation,
      textStatus,
      passage,
      practiceStatus
    },
    ${CHALLENGE_SCREENS_PROJECTION_GROQ},
    ${COMPANION_LINKS_PROJECTION_GROQ}
`

export const FOUNDATIONS_GROQ_QUERY = `
  *[_type == "foundationReading"
    && !(_id in path("drafts.**"))
    && !(_id in path("versions.**"))
    && publicationStatus == "released"
    && withdrawn != true
  ] | order(sortOrder asc, _id asc) {${FOUNDATION_READING_FIELDS_GROQ}
  }
`

export const FOUNDATION_BY_SLUG_GROQ_QUERY = `
  *[_type == "foundationReading"
    && !(_id in path("drafts.**"))
    && !(_id in path("versions.**"))
    && slug.current == $slug
    && publicationStatus == "released"
    && withdrawn != true
  ][0] {${FOUNDATION_READING_FIELDS_GROQ}
  }
`

/**
 * Parameterized GROQ query for currently released catalog summaries.
 */
export const CATALOG_GROQ_QUERY = `
  *[_type == "challenge"
    && !(_id in path("drafts.**"))
    &&${DUAL_PATH_RELEASE_FILTER_GROQ}
  ] | order(releaseAt asc) {
    _id,
    _type,
    title,
    "slug": slug.current,
    challengeType,
    "seriesRef": series._ref,
    "series": series->{
      _id,
      title,
      "slug": slug.current
    },
    sequence,
    releaseAt,
    ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ},
    withdrawn,
    summary,
    primaryScripture{
      reference,
      translation,
      textStatus,
      passage,
      practiceStatus
    },
    ${CHALLENGE_SCREENS_PROJECTION_GROQ},
    ${COMPANION_LINKS_PROJECTION_GROQ},
    ${MONTHLY_ASSIGNMENTS_PROJECTION_GROQ}
  }
`


const CHALLENGE_DETAIL_FIELDS_GROQ = `
    _id,
    _type,
    title,
    "slug": slug.current,
    challengeType,
    "seriesRef": series._ref,
    "series": series->{
      _id,
      title,
      "slug": slug.current
    },
    sequence,
    releaseAt,
    ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ},
    withdrawn,
    summary,
    primaryScripture{
      reference,
      translation,
      textStatus,
      passage,
      practiceStatus
    },
    ${CHALLENGE_SCREENS_PROJECTION_GROQ},
    ${COMPANION_LINKS_PROJECTION_GROQ},
    ${MONTHLY_ASSIGNMENTS_PROJECTION_GROQ}
`

/**
 * Parameterized GROQ query for a single released Challenge with reader screens.
 */
export const CHALLENGE_BY_SLUG_GROQ_QUERY = `
  *[_type == "challenge"
    && !(_id in path("drafts.**"))
    && slug.current == $slug
    &&${DUAL_PATH_RELEASE_FILTER_GROQ}
  ][0] {${CHALLENGE_DETAIL_FIELDS_GROQ}  }
`

/** Internal published-data read by stable Sanity ID. Reuses the reader's release and detail fields. */
export const TRUSTED_SCREEN_ORDER_CHALLENGE_GROQ_QUERY = `
  *[_type == "challenge"
    && _id == $challengeDocumentId
    &&${DUAL_PATH_RELEASE_FILTER_GROQ}
  ][0] {
    _rev,${CHALLENGE_DETAIL_FIELDS_GROQ}  }
`

const INTRO_SCREEN_PROJECTION_GROQ = `
  _key,
  _type,
  screenLabel,
  heading,
  ctaLabel,
  "blocks": blocks[]{
    _key,
    _type,
    text,
    label,
    body,
    scripture{
      reference,
      translation,
      textStatus,
      passage,
      practiceStatus
    }
  }
`

const MONTHLY_COVER_IMAGE_PROJECTION_GROQ = `
  "coverImage": select(defined(coverImage) => {
    "url": coverImage.asset->url,
    "alt": coverImage.alt
  }, null)
`

const LINKED_SCRIPTURE_CARD_PROJECTION_GROQ = `
  "rawCardRef": card._ref,
  "card": card->{
    _id,
    _type,
    title,
    "slug": slug.current,
    cardCategory,
    plannedYearMonth,
    assetRevision,
    "artwork": select(defined(artwork.asset) => {
      "url": artwork.asset->url
    }, null),
    illustrationAlt,
    accessibleTranscription,
    scriptureCitation{
      book,
      reference,
      translation
    },
    theologicalThemes,
    keywords,
    rightsAndAttribution{
      attribution,
      rightsStatus,
      usageRightsConfirmed
    },
    shareEligible,
    publicationStatus,
    editorialStatus,
    withdrawn
  }
`

/**
 * Parameterized GROQ query for advance-preview monthly publication metadata.
 * Fetches Welcome and Challenge screens for private validation. Omits discoveries, fullMonthCard, and Challenge slugs.
 */
export const MONTHLY_PREVIEW_BY_ID_GROQ_QUERY = `
  *[_type == "monthlyPublication"
    && !(_id in path("drafts.**"))
    && _id == $monthDocId
    && yearMonth == $yearMonth
    && coalesce(publicationStatus, editorialStatus) == "scheduled"
    && withdrawn != true
  ][0] {
    _id,
    _type,
    yearMonth,
    year,
    month,
    title,
    subtitle,
    ${MONTHLY_COVER_IMAGE_PROJECTION_GROQ},
    publicationStatus,
    editorialStatus,
    ${MONTH_RELEASE_EVIDENCE_GROQ},
    withdrawn,
    "introduction": {
      "previewScreens": introduction.previewScreens[]{
        ${INTRO_SCREEN_PROJECTION_GROQ}
      },
      "welcomeScreen": introduction.welcomeScreen{
        ${INTRO_SCREEN_PROJECTION_GROQ}
      }
    },
    "slots": slots[]{
      _key,
      dayOfMonth,
      date,
      slotStatus,
      "rawChallengeRef": challenge._ref,
      "hasWithdrawalReason": defined(withdrawalReason) && length(withdrawalReason) > 0,
      ${SLOT_RELEASE_EVIDENCE_GROQ},
      "challenge": challenge->{
        _id,
        _type,
        title,
        ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ},
        withdrawn,
        ${CHALLENGE_SCREENS_PROJECTION_GROQ},
        ${COMPANION_LINKS_PROJECTION_GROQ},
        primaryScripture{
          reference,
          translation,
          textStatus,
          passage,
          practiceStatus
        },
        "assignedMonthIds": *[_type == "monthlyPublication" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && ^._id in slots[].challenge._ref]._id
      }
    },
    "rosterFinalization": rosterFinalization{
      isFinalized,
      rosterVersion,
      finalizedChallengeIds
    }
  }
`

const MONTHLY_DETAIL_FIELDS_GROQ = `
    _id,
    _type,
    yearMonth,
    year,
    month,
    title,
    subtitle,
    ${MONTHLY_COVER_IMAGE_PROJECTION_GROQ},
    publicationStatus,
    editorialStatus,
    ${MONTH_RELEASE_EVIDENCE_GROQ},
    withdrawn,
    "introduction": {
      "previewScreens": introduction.previewScreens[]{
        ${INTRO_SCREEN_PROJECTION_GROQ}
      },
      "welcomeScreen": introduction.welcomeScreen{
        ${INTRO_SCREEN_PROJECTION_GROQ}
      }
    },
    "slots": slots[]{
      _key,
      dayOfMonth,
      date,
      slotStatus,
      "rawChallengeRef": challenge._ref,
      "hasWithdrawalReason": defined(withdrawalReason) && length(withdrawalReason) > 0,
      ${SLOT_RELEASE_EVIDENCE_GROQ},
      "challenge": challenge->{
        _id,
        _type,
        title,
        "slug": slug.current,
        challengeType,
        ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ},
        withdrawn,
        ${CHALLENGE_SCREENS_PROJECTION_GROQ},
        ${COMPANION_LINKS_PROJECTION_GROQ},
        primaryScripture{
          reference,
          translation,
          textStatus,
          passage,
          practiceStatus
        },
        "assignedMonthIds": *[_type == "monthlyPublication" && !(_id in path("drafts.**")) && !(_id in path("versions.**")) && ^._id in slots[].challenge._ref]._id
      }
    },
    "rosterFinalization": rosterFinalization{
      isFinalized,
      rosterVersion,
      finalizedAt,
      finalizedBy,
      finalizedChallengeIds,
      "priorRosters": priorRosters[]{ rosterVersion, finalizedChallengeIds, supersededAt }
    },
    "discoveries": discoveries[]{
      _key,
      discoverySlug,
      title,
      "qualifyingChallengeIds": qualifyingChallenges[]._ref,
      reservedCardId,
      ${LINKED_SCRIPTURE_CARD_PROJECTION_GROQ}
    },
    "fullMonthCard": fullMonthCard{
      title,
      reservedCardId,
      ${LINKED_SCRIPTURE_CARD_PROJECTION_GROQ}
    }`

/**
 * Parameterized GROQ query for active/historical monthly publication calendar and discovery evaluation.
 */
export const MONTHLY_DETAIL_BY_ID_GROQ_QUERY = `
  *[_type == "monthlyPublication"
    && !(_id in path("drafts.**"))
    && _id == $monthDocId
    && yearMonth == $yearMonth
    && coalesce(publicationStatus, editorialStatus) == "scheduled"
    && withdrawn != true
  ][0] {${MONTHLY_DETAIL_FIELDS_GROQ}
  }
`

/**
 * INTERNAL, SERVER-ONLY (R13-VERIFY1). Same validated detail projection as
 * `MONTHLY_DETAIL_BY_ID_GROQ_QUERY` plus `_rev` (bounded version stamp for the admission
 * attestation). Both queries share one private `rosterFinalization.priorRosters` projection
 * (historical evidence only, never exposed publicly), so roster validation cannot diverge. Used solely by
 * the trusted award verifier with `perspective=published`; never by a public Gateway route.
 */
export const TRUSTED_AWARD_VERIFICATION_MONTH_GROQ_QUERY = `
  *[_type == "monthlyPublication"
    && !(_id in path("drafts.**"))
    && !(_id in path("versions.**"))
    && _id == $monthDocId
    && yearMonth == $yearMonth
  ][0] {
    _rev,${MONTHLY_DETAIL_FIELDS_GROQ}
  }
`

/**
 * Parameterized GROQ query for bounded, newest-first historical Library month index candidates.
 * Projects the full validation fields so the gateway can re-verify publication, slot,
 * and roster invariants fail-closed before projecting minimal reader-safe Library summaries.
 */
export const LIBRARY_MONTHS_GROQ_QUERY = `
  *[_type == "monthlyPublication"
    && !(_id in path("drafts.**"))
    && !(_id in path("versions.**"))
    && _id == "month-" + yearMonth
    && yearMonth < $upperBoundYearMonth
    && coalesce(publicationStatus, editorialStatus) == "scheduled"
    && withdrawn != true
  ] | order(yearMonth desc, _id asc) [0...$fetchLimit] {${MONTHLY_DETAIL_FIELDS_GROQ}
  }
`

/**
 * Parameterized GROQ query for published, non-withdrawn ministry news articles.
 */
export const NEWS_ARTICLES_GROQ_QUERY = `
  *[_type == "newsArticle"
    && !(_id in path("drafts.**"))
    && !(_id in path("versions.**"))
    && withdrawn != true
    && publishOnDate <= $authorizedLocalDate
    && ($category == "" || category == $category)
  ] | order(publishOnDate desc, _id asc) {
    _id,
    _type,
    title,
    "slug": slug.current,
    category,
    summary,
    body,
    ${MONTHLY_COVER_IMAGE_PROJECTION_GROQ},
    publishOnDate,
    withdrawn,
    "relatedMonth": relatedMonth->{
      _id,
      yearMonth,
      year,
      month,
      title,
      subtitle,
      ${MONTHLY_COVER_IMAGE_PROJECTION_GROQ},
      publicationStatus,
      editorialStatus,
      ${MONTH_RELEASE_EVIDENCE_GROQ},
      withdrawn,
      "introduction": {
        "previewScreens": introduction.previewScreens[]{
          ${INTRO_SCREEN_PROJECTION_GROQ}
        }
      },
      "slots": slots[]{
        _key,
        dayOfMonth,
        date,
        slotStatus,
        "rawChallengeRef": challenge._ref,
        "hasWithdrawalReason": defined(withdrawalReason) && length(withdrawalReason) > 0,
        ${SLOT_RELEASE_EVIDENCE_GROQ},
        "challenge": challenge->{
          _id,
          ${CHALLENGE_RELEASE_POLICY_EVIDENCE_GROQ}
        }
      }
    }
  }
`

/**
 * Builds the authenticated Sanity query URL with parameterized GROQ inputs.
 */
export function buildSanityQueryUrl(
  projectId: string,
  dataset: string,
  apiVersion: string = DEFAULT_SANITY_API_VERSION,
  query: string,
  params: Record<string, string | number> = {},
): URL {
  const url = new URL(`https://${projectId}.api.sanity.io/v${apiVersion}/data/query/${dataset}`)
  url.searchParams.set('query', query)
  url.searchParams.set('perspective', 'published')

  for (const [key, value] of Object.entries(params)) {
    const paramKey = key.startsWith('$') ? key : `$${key}`
    // Sanity GROQ requires JSON-encoded values for query parameters
    url.searchParams.set(paramKey, JSON.stringify(value))
  }

  return url
}
