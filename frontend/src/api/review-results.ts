/**
 * 复查结论回写工作台的本地持久化。
 *
 * 只保存真正办理过（checked）的结论；这些记录恢复线上工作后仍可接续。
 * 未办理、需要重查的条目不落盘，避免把中途状态当成复查证据。
 */

import type { ReviewResult } from '@/data/review-types'

const APPLIED_KEY = 'build-trace-desk:lock-review-results'

function hasStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

function readAll(): ReviewResult[] {
  if (!hasStorage()) return []
  const raw = window.localStorage.getItem(APPLIED_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as ReviewResult[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeAll(results: ReviewResult[]): void {
  if (!hasStorage()) return
  window.localStorage.setItem(APPLIED_KEY, JSON.stringify(results))
}

export function listAppliedResults(): ReviewResult[] {
  return readAll()
}

export function appliedResultsForLock(lockId: number): ReviewResult[] {
  return readAll().filter((result) => Number(result.lockId) === Number(lockId))
}

/**
 * 回写一批结论。同一审查包里同一锁定记录的结论只存一次；
 * 不同审查包对同一锁定记录的结论都保留，工作台按最新一条展示。
 */
export function saveAppliedResults(results: ReviewResult[]): { saved: number; skipped: number } {
  const existing = readAll()
  const byKey = new Map<string, ReviewResult>()
  for (const result of existing) {
    byKey.set(`${result.packageId}:${result.lockId}:${result.decidedAt}`, result)
  }
  let saved = 0
  let skipped = 0
  for (const result of results) {
    const key = `${result.packageId}:${result.lockId}:${result.decidedAt}`
    if (byKey.has(key)) {
      skipped += 1
      continue
    }
    byKey.set(key, result)
    saved += 1
  }
  writeAll([...byKey.values()])
  return { saved, skipped }
}

export { APPLIED_KEY }
