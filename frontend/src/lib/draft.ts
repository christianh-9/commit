// the new workout being logged, kept on this device so a reload or a locked phone doesn't lose it.
// keyed by user so a shared phone never shows someone else's draft
export type Draft<T> = { startedAt: number | null; values: T }

const key = (userId: string) => `commit.draft.${userId}`

// anything unreadable counts as no draft
export function parseDraft<T>(raw: string | null): Draft<T> | null {
  if (!raw) return null
  try {
    const d = JSON.parse(raw)
    if (typeof d !== 'object' || d === null || typeof d.values !== 'object' || d.values === null) return null
    return { startedAt: typeof d.startedAt === 'number' ? d.startedAt : null, values: d.values }
  } catch {
    return null
  }
}

export const loadDraft = <T>(userId: string) => parseDraft<T>(localStorage.getItem(key(userId)))
export const saveDraft = <T>(userId: string, draft: Draft<T>) => localStorage.setItem(key(userId), JSON.stringify(draft))
export const clearDraft = (userId: string) => localStorage.removeItem(key(userId))
