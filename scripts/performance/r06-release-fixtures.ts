/**
 * Willow Circuit (Issue #37 / R21):
 * Isolated synthetic gateway fixtures and guest storage seeds for profiling the
 * actual guest-only R06 release artifact.
 *
 * Design invariants:
 * - Zero `@playwright/test` imports so Node unit tests validate every payload directly
 *   against the production gateway providers and `mapSanityChallenge`.
 * - Isolated from Saffron Pavilion's (`tests/readerShell/`) G09 acceptance harness.
 * - Exercises all nine supported instructional content blocks (CB1–CB9) and companion
 *   links in a representative long-form multi-screen synthetic teaching without
 *   inventing theological manuscripts or unconfirmed Bible translations.
 */

export const R06_FIXTURE_TIME = '2026-11-19T17:00:00Z';
export const R06_FIXTURE_TIME_ZONE = 'America/New_York';
export const R06_AUTHORIZED_DATE = '2026-11-19';
export const R06_TODAY_DAY = 19;

export const R06_BLOCKED_FONT_STYLESHEET =
  'https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600&family=Poppins:wght@400;500;600&display=swap';

export const R06_CURRENT_MONTH = '2026-11';
export const R06_CURRENT_MONTH_TITLE = 'Synthetic November Active Study';
export const R06_HISTORICAL_MONTH = '2026-10';
export const R06_HISTORICAL_MONTH_TITLE = 'Synthetic October Historical Study';

export const R06_CHALLENGE_SLUG = 'r21-r06-today-long-teaching';
export const R06_CHALLENGE_PATH = `/api/challenges/${R06_CHALLENGE_SLUG}`;
export const R06_CHALLENGE_DOCUMENT_ID = 'r21-r06-today-long-teaching-doc';
export const R06_CHALLENGE_ID = `cms:${R06_CHALLENGE_DOCUMENT_ID}`;
export const R06_CHALLENGE_TITLE = 'Synthetic Long-Form Teaching Across All Blocks';

export const R06_SCREEN_OPENING = 'opening';
export const R06_SCREEN_DEEPENING = 'deepening';
export const R06_SCREEN_CLOSING = 'closing';

export const R06_PROFILE_KEY = 'bibleberry-reader-profile-v1';
export const R06_PARTICIPATION_KEY = 'bibleberry-reader-participation-v1';
export const R06_SHELF_KEY = 'bibleberry-guest-shelf-v1';

export const R06_EXPECTED_INSTRUCTIONAL_BLOCK_TYPES = [
  'scriptureBlock',
  'richTextBlock',
  'statementBlock',
  'comparisonBlock',
  'visualCardsBlock',
  'connectedSequenceBlock',
  'reflectionBlock',
  'optionalStudyBlock',
  'prayerBlock',
] as const;

export const R06_LONGFORM_STATEMENT_COUNT = 18;

const serverContext = Object.freeze({
  authorizedLocalDate: R06_AUTHORIZED_DATE,
  effectiveTimeZone: R06_FIXTURE_TIME_ZONE,
});

function ptParagraph(key: string, text: string, style: 'normal' | 'h2' | 'h3' | 'blockquote' = 'normal') {
  return {
    _key: key,
    _type: 'block' as const,
    style,
    markDefs: [],
    children: [{ _key: `${key}-span`, _type: 'span' as const, text, marks: [] }],
  };
}

const primaryScripture = {
  reference: 'Psalm 119:105',
  translation: 'WEBP',
  textStatus: 'provided' as const,
  passage: 'Your word is a lamp to my feet, and a light for my path.',
  usageRightsConfirmed: true,
  practiceStatus: 'configured' as const,
};

const secondaryReferenceOnlyScripture = {
  _key: 'optional-ref-1',
  _type: 'scriptureReference' as const,
  reference: 'Psalm 19:7–8',
  translation: 'WEBP',
  textStatus: 'referenceOnly' as const,
  usageRightsConfirmed: false,
  practiceStatus: 'notConfigured' as const,
};

const longParagraphText =
  'This synthetic long-form paragraph exercises realistic mobile line wrapping, vertical scroll height, '
  + 'and typography layout across a narrow 390-pixel viewport without substituting or shortening '
  + 'any real editorial manuscript. Multiple full sentences ensure the browser performs genuine block '
  + 'layout, paint, and scroll work comparable to a substantive daily reading.';

const todayCatalogEntry = {
  _id: R06_CHALLENGE_DOCUMENT_ID,
  title: R06_CHALLENGE_TITLE,
  slug: R06_CHALLENGE_SLUG,
  challengeType: 'teaching' as const,
  series: {
    _id: 'r21-synthetic-series-november',
    title: 'Synthetic R21 Performance Series',
    slug: 'r21-synthetic-series-november',
  },
  sequence: R06_TODAY_DAY,
  releaseAt: `${R06_AUTHORIZED_DATE}T00:00:00Z`,
  calendarSlot: {
    monthId: R06_CURRENT_MONTH,
    documentId: `month-${R06_CURRENT_MONTH}`,
    monthTitle: R06_CURRENT_MONTH_TITLE,
    publicationDate: R06_AUTHORIZED_DATE,
    dayOfMonth: R06_TODAY_DAY,
  },
  primaryScripture,
  editorialEligibility: {
    adaptationReviewed: true,
    reviewedAt: '2026-11-01T12:00:00Z',
  },
};

export const r06SyntheticChallenge = {
  ...todayCatalogEntry,
  _type: 'challenge' as const,
  screens: [
    {
      _key: R06_SCREEN_OPENING,
      _type: 'challengeScreen' as const,
      screenLabel: 'Part 1 of 3',
      heading: `${R06_CHALLENGE_TITLE} — Opening`,
      blocks: [
        // CB1: Scripture block
        {
          _key: 'cb1-scripture',
          _type: 'scriptureBlock' as const,
          scripture: primaryScripture,
        },
        // CB2: Rich text block exercising headings, emphasis, strong, blockquote, lists, and external link mark
        {
          _key: 'cb2-richtext',
          _type: 'richTextBlock' as const,
          body: [
            ptParagraph('rt-h2', 'Synthetic Rich Teaching Section', 'h2'),
            {
              _key: 'rt-p1',
              _type: 'block' as const,
              style: 'normal' as const,
              markDefs: [{ _key: 'ref-link', _type: 'link' as const, href: 'https://example.invalid/r21-reference' }],
              children: [
                { _key: 'rt-s1', _type: 'span' as const, text: 'Synthetic Portable Text with ', marks: [] },
                { _key: 'rt-s2', _type: 'span' as const, text: 'strong emphasis', marks: ['strong'] },
                { _key: 'rt-s3', _type: 'span' as const, text: ', ', marks: [] },
                { _key: 'rt-s4', _type: 'span' as const, text: 'italic text', marks: ['em'] },
                { _key: 'rt-s5', _type: 'span' as const, text: ', and a ', marks: [] },
                { _key: 'rt-s6', _type: 'span' as const, text: 'formatted reference link', marks: ['ref-link'] },
                { _key: 'rt-s7', _type: 'span' as const, text: ' to exercise PortableText rendering.', marks: [] },
              ],
            },
            ptParagraph('rt-quote', 'Synthetic pull quotation block verifying blockquote styling and vertical rhythm.', 'blockquote'),
            ptParagraph('rt-h3', 'Structured Reading Points', 'h3'),
            {
              _key: 'rt-b1',
              _type: 'block' as const,
              style: 'normal' as const,
              listItem: 'bullet' as const,
              level: 1,
              markDefs: [],
              children: [{ _key: 'rt-b1-s', _type: 'span' as const, text: 'First bulleted layout observation for mobile reading.', marks: [] }],
            },
            {
              _key: 'rt-b2',
              _type: 'block' as const,
              style: 'normal' as const,
              listItem: 'bullet' as const,
              level: 1,
              markDefs: [],
              children: [{ _key: 'rt-b2-s', _type: 'span' as const, text: 'Second bulleted layout observation for long-form prose.', marks: [] }],
            },
            {
              _key: 'rt-n1',
              _type: 'block' as const,
              style: 'normal' as const,
              listItem: 'number' as const,
              level: 1,
              markDefs: [],
              children: [{ _key: 'rt-n1-s', _type: 'span' as const, text: 'First numbered layout step in Portable Text.', marks: [] }],
            },
            {
              _key: 'rt-n2',
              _type: 'block' as const,
              style: 'normal' as const,
              listItem: 'number' as const,
              level: 1,
              markDefs: [],
              children: [{ _key: 'rt-n2-s', _type: 'span' as const, text: 'Second numbered layout step in Portable Text.', marks: [] }],
            },
          ],
        },
        // CB3: Labeled statement + long-form paragraphs
        {
          _key: 'cb3-statement-lead',
          _type: 'statementBlock' as const,
          label: 'Key Benchmark Statement',
          text: 'Substantive multi-block readings must remain smooth to render and scroll on inexpensive Android hardware.',
        },
        // CB4: Comparison / contrast block
        {
          _key: 'cb4-comparison',
          _type: 'comparisonBlock' as const,
          left: {
            title: 'Synthetic Pattern A',
            body: [ptParagraph('cmp-l1', 'Left-hand comparison text exercising two-column desktop and stacked mobile layout.')],
          },
          right: {
            title: 'Synthetic Pattern B',
            body: [ptParagraph('cmp-r1', 'Right-hand comparison text exercising parallel formatting and border rhythm.')],
          },
          footer: 'Synthetic comparison summary footer.',
          reviewStatus: 'approved' as const,
        },
        // CB5: Visual cards block
        {
          _key: 'cb5-visual-cards',
          _type: 'visualCardsBlock' as const,
          cards: [
            { _key: 'vc-1', _type: 'visualCard' as const, title: 'Synthetic Card One', body: 'First visual card body exercising card grid layout.' },
            { _key: 'vc-2', _type: 'visualCard' as const, title: 'Synthetic Card Two', body: 'Second visual card body exercising multi-card spacing.' },
            { _key: 'vc-3', _type: 'visualCard' as const, title: 'Synthetic Card Three', body: 'Third visual card body exercising wrapping on narrow viewports.' },
          ],
          reviewStatus: 'approved' as const,
        },
        // CB6: Connected sequence block (cycle)
        {
          _key: 'cb6-sequence',
          _type: 'connectedSequenceBlock' as const,
          steps: [
            { _key: 'seq-1', _type: 'sequenceStep' as const, title: 'Step One', body: 'Opening synthetic step in the connected sequence.' },
            { _key: 'seq-2', _type: 'sequenceStep' as const, title: 'Step Two', body: 'Second synthetic step with directional icon connectors.' },
            { _key: 'seq-3', _type: 'sequenceStep' as const, title: 'Step Three', body: 'Third synthetic step testing vertical flow on mobile.' },
            { _key: 'seq-4', _type: 'sequenceStep' as const, title: 'Step Four', body: 'Fourth synthetic step completing the cycle diagram.' },
          ],
          cycle: true,
          returnCaption: 'Synthetic cycle return caption.',
          conclusion: 'Synthetic sequence conclusion text.',
          reviewStatus: 'approved' as const,
        },
        // Long-form body paragraphs exercising genuine multi-viewport scroll height
        ...Array.from({ length: R06_LONGFORM_STATEMENT_COUNT }, (_, index) => ({
          _key: `cb3-longform-${index + 1}`,
          _type: 'statementBlock' as const,
          text: `Long-form synthetic section ${index + 1} of ${R06_LONGFORM_STATEMENT_COUNT}. ${longParagraphText}`,
        })),
        // CB7: Interactive reflection block
        {
          _key: 'cb7-reflection',
          _type: 'reflectionBlock' as const,
          question: 'Synthetic reflection prompt: which part of this layout test are you inspecting?',
          choices: [
            { _key: 'ref-c1', _type: 'reflectionChoice' as const, label: 'Startup responsiveness', prompt: 'Inspecting initial load and rendering responsiveness.' },
            { _key: 'ref-c2', _type: 'reflectionChoice' as const, label: 'Long-form scrolling', prompt: 'Inspecting scrolling frame pacing across all nine block types.' },
            { _key: 'ref-c3', _type: 'reflectionChoice' as const, label: 'Position resume', prompt: 'Inspecting persistence and resume across reload.' },
          ],
          closing: 'Synthetic reflection closing note.',
          reviewStatus: 'approved' as const,
        },
        // CB8: Expandable optional study block with nested Portable Text and Scripture reference
        {
          _key: 'cb8-optional-study',
          _type: 'optionalStudyBlock' as const,
          title: 'Synthetic Optional Deeper Study Panel',
          body: [
            ptParagraph('opt-p1', 'Expanded optional study content rendered inside the disclosure panel without blocking initial reading.'),
            ptParagraph('opt-p2', 'Second paragraph inside optional deeper study verifying expansion responsiveness.'),
          ],
          scriptures: [secondaryReferenceOnlyScripture],
          reviewStatus: 'approved' as const,
        },
        // CB9: Prayer block
        {
          _key: 'cb9-prayer',
          _type: 'prayerBlock' as const,
          paragraphs: [
            'Synthetic closing prayer paragraph one exercising prayer-section typography and spacing.',
            'Synthetic closing prayer paragraph two verifying multi-paragraph prayer block layout.',
          ],
        },
      ],
    },
    {
      _key: R06_SCREEN_DEEPENING,
      _type: 'challengeScreen' as const,
      screenLabel: 'Part 2 of 3',
      heading: `${R06_CHALLENGE_TITLE} — Deepening`,
      blocks: [
        {
          _key: 'screen2-richtext',
          _type: 'richTextBlock' as const,
          body: [
            ptParagraph('s2-h2', 'Synthetic Screen Two Content', 'h2'),
            ptParagraph('s2-p1', 'This second screen verifies multi-screen Challenge navigation, durable reading-position persistence, and reload resume.'),
          ],
        },
        {
          _key: 'screen2-statement',
          _type: 'statementBlock' as const,
          label: 'Resume Checkpoint',
          text: 'Persisted screen identity "deepening" should restore directly after reload and Today resume.',
        },
      ],
    },
    {
      _key: R06_SCREEN_CLOSING,
      _type: 'challengeScreen' as const,
      screenLabel: 'Part 3 of 3',
      heading: `${R06_CHALLENGE_TITLE} — Closing`,
      blocks: [
        {
          _key: 'screen3-statement',
          _type: 'statementBlock' as const,
          text: 'Synthetic final screen retained for complete multi-screen Challenge structure.',
        },
        {
          _key: 'screen3-prayer',
          _type: 'prayerBlock' as const,
          paragraphs: ['Synthetic final screen closing prayer placeholder.'],
        },
      ],
    },
  ],
  companionLinks: [
    {
      _key: 'comp-link-1',
      _type: 'companionLink' as const,
      provider: 'podcast' as const,
      label: 'Synthetic Companion Audio Note',
      description: 'Exercises companion link list rendering at the end of a Challenge.',
      url: 'https://example.invalid/r21-companion',
      availability: 'Synthetic fixture only',
    },
  ],
};

function buildMonthDetail(yearMonth: string, title: string, phase: 'active' | 'historical') {
  const [year, month] = yearMonth.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const slots = Array.from({ length: daysInMonth }, (_, index) => {
    const dayOfMonth = index + 1;
    const date = `${yearMonth}-${String(dayOfMonth).padStart(2, '0')}`;
    if (yearMonth === R06_CURRENT_MONTH && dayOfMonth === R06_TODAY_DAY) {
      return {
        dayOfMonth,
        date,
        availability: 'available' as const,
        title: R06_CHALLENGE_TITLE,
        slug: R06_CHALLENGE_SLUG,
        challengeId: R06_CHALLENGE_ID,
        challengeType: 'teaching' as const,
      };
    }
    if (phase === 'active' && dayOfMonth > R06_TODAY_DAY) {
      return {
        dayOfMonth,
        date,
        availability: 'comingSoon' as const,
        title: `Upcoming Synthetic Challenge ${dayOfMonth}`,
      };
    }
    return {
      dayOfMonth,
      date,
      availability: 'available' as const,
      title: `Synthetic ${title} Day ${dayOfMonth}`,
      slug: `r21-${yearMonth}-day-${String(dayOfMonth).padStart(2, '0')}`,
      challengeId: `cms:r21-${yearMonth}-day-${String(dayOfMonth).padStart(2, '0')}`,
      challengeType: 'teaching' as const,
    };
  });

  const discoveries = yearMonth === R06_CURRENT_MONTH
    ? [
        {
          discoveryId: `discovery:${yearMonth}:r21-thematic`,
          title: 'Synthetic Thematic Discovery',
          kind: 'thematic' as const,
          targetCount: 7,
        },
        {
          discoveryId: `discovery:${yearMonth}:r21-full-month`,
          title: 'Synthetic Full Month Discovery',
          kind: 'fullMonth' as const,
          targetCount: daysInMonth,
        },
      ]
    : [
        {
          discoveryId: `discovery:${yearMonth}:r21-historical`,
          title: 'Synthetic Historical Discovery',
          kind: 'thematic' as const,
          targetCount: 5,
        },
      ];

  return {
    monthId: yearMonth,
    documentId: `month-${yearMonth}`,
    year,
    month,
    title,
    daysInMonth,
    phase,
    rosterVersion: 1,
    totalChallenges: slots.length,
    introduction: {
      version: `r21-r06-${yearMonth}-v1`,
      previewScreens: [{
        id: 'overview',
        stepLabel: 'Overview',
        title: `Entering ${title}`,
        blocks: [{ _key: 'intro-1', _type: 'statementBlock' as const, text: 'Synthetic month overview screen.' }],
      }],
      welcomeScreen: {
        id: 'welcome',
        stepLabel: 'Welcome',
        title: `Welcome to ${title}`,
        ctaLabel: 'Begin the Month',
        blocks: [{ _key: 'welcome-1', _type: 'statementBlock' as const, text: 'Synthetic month welcome screen.' }],
      },
    },
    slots,
    discoveries,
  };
}

const currentMonthDetail = buildMonthDetail(R06_CURRENT_MONTH, R06_CURRENT_MONTH_TITLE, 'active');
const historicalMonthDetail = buildMonthDetail(R06_HISTORICAL_MONTH, R06_HISTORICAL_MONTH_TITLE, 'historical');
const allMonths = [currentMonthDetail, historicalMonthDetail];

const newsArticles = [
  {
    id: 'r21-news-1',
    documentId: 'r21-news-1',
    category: 'announcement' as const,
    title: 'Synthetic Ministry Update',
    summary: 'Synthetic news summary for R06 release baseline isolation.',
    publishedOn: '2026-11-15',
  },
];

const gatewayHandlers = new Map<string, (body: unknown) => object>([
  ['GET /api/challenges', () => ({ ok: true, serverContext, challenges: [todayCatalogEntry] })],
  [`GET ${R06_CHALLENGE_PATH}`, () => ({ ok: true, serverContext, challenge: r06SyntheticChallenge })],
  ['GET /api/news', () => ({ ok: true, serverContext, articles: newsArticles })],
  ['GET /api/news?category=monthlyPreview', () => ({ ok: true, serverContext, articles: [] })],
  ['GET /api/library/months?limit=12', () => ({
    ok: true,
    serverContext,
    items: [
      {
        yearMonth: historicalMonthDetail.monthId,
        year: historicalMonthDetail.year,
        month: historicalMonthDetail.month,
        title: historicalMonthDetail.title,
      },
    ],
    page: { limit: 12, hasMore: false, nextCursor: null },
  })],
]);

for (const month of allMonths) {
  gatewayHandlers.set(`GET /api/months/${month.monthId}`, () => ({ ok: true, serverContext, month }));
  gatewayHandlers.set(`POST /api/months/${month.monthId}/progress`, body => {
    const ids = (body as { completedChallengeIds?: unknown } | null)?.completedChallengeIds;
    if (!Array.isArray(ids)) {
      throw new Error('Expected completedChallengeIds array in progress request');
    }
    const uniqueCount = new Set(ids.filter((id): id is string => typeof id === 'string')).size;
    return {
      ok: true,
      serverContext,
      monthId: month.monthId,
      rosterVersion: month.rosterVersion,
      completedInMonthCount: uniqueCount,
      totalChallenges: month.totalChallenges,
      thematicEarnedCount: 0,
      thematicTotalCount: month.discoveries.filter(d => d.kind === 'thematic').length,
      discoveries: month.discoveries.map(discovery => ({
        ...discovery,
        achievedCount: 0,
        isEarned: false,
      })),
    };
  });
}

export const r06GuestStorageSeed = Object.freeze({
  [R06_PROFILE_KEY]: {
    schemaVersion: 1,
    origin: 'defaults',
    profile: {
      introStatus: 'completed',
      tutorialStatus: 'completed',
      guestInviteDismissed: false,
      appearance: { mode: 'followSeasons', chosenPaletteId: null },
      contrastMode: 'system',
      textScale: 'default',
      reminder: { enabled: false, time: '08:00' },
    },
  },
  [R06_PARTICIPATION_KEY]: {
    schemaVersion: 1,
    data: {
      completedChallenges: {},
      inProgressChallenges: {},
      savedChallenges: {},
      savedScriptures: [],
      lastOpenedChallenge: null,
      earnedAwards: {},
    },
  },
  [R06_SHELF_KEY]: {
    schemaVersion: 1,
    state: {
      activeFocusMonth: R06_CURRENT_MONTH,
      months: [],
    },
  },
});

export type R06GatewayResolution =
  | { kind: 'fixture'; key: string; payload: object }
  | { kind: 'missing'; key: string };

export function resolveR06GatewayFixture(
  method: string,
  pathname: string,
  search: string,
  rawBody: string | null,
): R06GatewayResolution {
  const key = `${method.toUpperCase()} ${pathname}${search}`;
  const handler = gatewayHandlers.get(key);
  if (!handler) {
    return { kind: 'missing', key };
  }
  const parsedBody = rawBody && rawBody.trim().length > 0 ? JSON.parse(rawBody) : null;
  return { kind: 'fixture', key, payload: handler(parsedBody) };
}
