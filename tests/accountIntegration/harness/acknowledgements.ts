import type { MergeAcknowledgements } from '../../../src/accountFeedback/mergeFeedbackModel.ts'
import type { MergeReceiptIdentity } from '../../../src/accountFeedback/verifiedMerge.ts'

const storeName = 'claims'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bibleberry-timber-union-test-ack', 1)
    request.onupgradeneeded = () => { request.result.createObjectStore(storeName) }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Local acknowledgement storage is unavailable.'))
  })
}

async function receiptKey({ accountId, durableRevision }: MergeReceiptIdentity): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([accountId, durableRevision]))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function access(receipt: MergeReceiptIdentity, signal: AbortSignal, claim: boolean): Promise<boolean> {
  signal.throwIfAborted()
  const key = await receiptKey(receipt)
  const database = await openDatabase()
  try {
    signal.throwIfAborted()
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, claim ? 'readwrite' : 'readonly', { durability: 'strict' })
      const store = transaction.objectStore(storeName)
      const request = store.getKey(key)
      let result = false
      const cancel = () => {
        try { transaction.abort() } catch { /* The transaction already completed. */ }
      }
      signal.addEventListener('abort', cancel, { once: true })
      request.onsuccess = () => {
        const exists = request.result !== undefined
        if (claim && !exists) store.add(true, key)
        result = claim ? !exists : exists
      }
      transaction.oncomplete = () => {
        signal.removeEventListener('abort', cancel)
        resolve(result)
      }
      transaction.onabort = () => {
        signal.removeEventListener('abort', cancel)
        reject(new Error('Local acknowledgement transaction did not complete.'))
      }
    })
  } finally {
    database.close()
  }
}

/** Dedicated browser test origin only. Concurrent read-write transactions serialize the claim. */
export const testAcknowledgements: MergeAcknowledgements = {
  isAcknowledged: (receipt, signal) => access(receipt, signal, false),
  claim: (receipt, signal) => access(receipt, signal, true),
}
