import { TRUSTED_AWARD_VERIFICATION_MONTH_GROQ_QUERY } from '../gateway/query.ts'
import { createPublishedSanityReader, type PublishedSanityReaderConfig } from './publishedSanityReader.ts'
import type { TrustedMonthlyEditorialProvider } from './types.ts'

const YEAR_MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/

export type SanityTrustedMonthProviderConfig = PublishedSanityReaderConfig

/**
 * Privileged editorial provider for the R13-VERIFY1 verifier.
 * Reads the internal published month projection. Upstream failures never expose response bodies.
 */
export function createSanityTrustedMonthProvider(
  config: SanityTrustedMonthProviderConfig,
): TrustedMonthlyEditorialProvider {
  const sanity = createPublishedSanityReader(config)

  return {
    sanityProjectId: config.projectId,
    dataset: sanity.dataset,
    async fetchPublishedMonth(yearMonth) {
      if (!YEAR_MONTH.test(yearMonth)) {
        return { status: 'notFound' }
      }
      const result = await sanity.read(TRUSTED_AWARD_VERIFICATION_MONTH_GROQ_QUERY, {
        monthDocId: `month-${yearMonth}`,
        yearMonth,
      })
      return result.status === 'found' ? { ...result, dataset: sanity.dataset } : { status: result.status }
    },
  }
}
