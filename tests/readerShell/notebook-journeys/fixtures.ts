import type { Page } from '@playwright/test'
import {
  awardId,
  buildCurrentMonthProgressPayload,
  buildHistoricalMonthProgressPayload,
  currentThematicAwardId,
  currentThematicEarnedCard,
  monthId,
  readerProfileKey,
} from '../fixtures/m1aGatewayFixtures.ts'
import { SyntheticGateway } from '../g09-connected/g09Gateway.ts'

export const curatedTheme = 'Divine Guidance'
export const novemberCard = {
  ...currentThematicEarnedCard,
  theologicalThemes: [curatedTheme],
}
export const octoberCard = {
  ...currentThematicEarnedCard,
  cardDocumentId: 'card-october-reading',
  publicationYearMonth: monthId,
  title: 'October Reading Card',
  scripture: { ...currentThematicEarnedCard.scripture, book: 'John', reference: 'John 1:1' },
  imageUrl: 'https://cdn.sanity.io/images/80016lrq/staging/silver-october-800x1000.svg',
  accessibleTranscription: 'Synthetic October illustration transcription for Silver Trestle.',
}

export async function installNotebookFixtures(page: Page) {
  const gateway = new SyntheticGateway()
  await gateway.install(page)
  let progressContext = gateway.context
  // Keep the shared gateway's release/roster logic. Only enrich its earned payloads.
  await page.route('**/api/months/*/progress', async route => {
    const request = route.request()
    if (request.method() !== 'POST') return route.fallback()
    const month = new URL(request.url()).pathname.split('/')[3]
    if (month !== monthId && month !== novemberCard.publicationYearMonth) return route.fallback()
    const ids = request.postDataJSON().completedChallengeIds as string[]
    const payload = month === monthId
      ? buildHistoricalMonthProgressPayload(ids, progressContext)
      : buildCurrentMonthProgressPayload(ids, progressContext)
    await route.fulfill({ json: {
      ...payload,
      discoveries: payload.discoveries.map(discovery => {
        if (!('awardId' in discovery)) return discovery
        if (discovery.awardId === awardId) return { ...discovery, earnedCard: octoberCard }
        if (discovery.awardId === currentThematicAwardId) return { ...discovery, earnedCard: novemberCard }
        return discovery
      }),
    } })
  })
  // Only October fails: the persisted snapshot remains valid and readable.
  await page.route(octoberCard.imageUrl, route => route.fulfill({ status: 404, body: 'Synthetic missing art' }))
  await page.clock.setFixedTime(new Date('2026-11-10T12:00:00Z'))
  await page.addInitScript(({ key, profile }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(profile))
  }, {
    key: readerProfileKey,
    profile: {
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
  })
  const artRequests: string[] = []
  const errors: string[] = []
  page.on('request', request => {
    if (new URL(request.url()).hostname === 'cdn.sanity.io') artRequests.push(request.url())
  })
  page.on('pageerror', error => errors.push(error.message))
  return {
    artRequests,
    errors,
    setAuthorizedProgressDate(authorizedLocalDate: string) {
      progressContext = { ...gateway.context, authorizedLocalDate }
    },
  }
}
