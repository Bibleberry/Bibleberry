import { z } from 'zod'

const STORAGE_KEY = 'bibleberry-foundations-progress-v1'

const recordSchema = z.strictObject({
  documentId: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  screenId: z.string().trim().min(1).optional(),
  completed: z.boolean(),
  updatedAt: z.string(),
})
const storeSchema = z.strictObject({
  version: z.literal(1),
  readings: z.record(z.string(), recordSchema),
})

export type FoundationProgress = z.infer<typeof recordSchema>
export interface FoundationProgressStorage {
  load(): Record<string, FoundationProgress>
  save(documentId: string, progress: FoundationProgress): boolean
}

function browserStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

export function createFoundationProgressStorage(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = browserStorage()): FoundationProgressStorage {
  let memory: Record<string, FoundationProgress> = {}

  const load = () => {
    if (!storage) return memory
    try {
      const parsed = storeSchema.safeParse(JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null'))
      memory = parsed.success ? { ...parsed.data.readings } : {}
    } catch {
      memory = {}
    }
    return memory
  }

  return {
    load,
    save(documentId, progress) {
      const parsed = recordSchema.safeParse(progress)
      if (!parsed.success) return false
      const next = { ...load(), [documentId]: parsed.data }
      if (!storage) return false
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, readings: next }))
        memory = next
        return true
      } catch {
        return false
      }
    },
  }
}

export function resolveResumableFoundation(
  readings: readonly { _id: string; slug: string }[],
  progress: Readonly<Record<string, FoundationProgress>>,
): FoundationProgress | undefined {
  const available = new Set(readings.map(reading => reading._id))
  return Object.values(progress)
    .filter(record => available.has(record.documentId) && !record.completed && Boolean(record.screenId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
}

export const defaultFoundationProgressStorage = createFoundationProgressStorage()
