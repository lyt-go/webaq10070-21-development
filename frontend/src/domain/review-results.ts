/**
 * 从审查包里挑出「实际有效」的结论：只有真正办理过（checked）的条目。
 * 未办理、需要重查的条目不能当成复查证据回写工作台。
 */

import type { ReviewDecision, ReviewPackageFile, ReviewPackageItem, ReviewResult } from '@/data/review-types'
import { stamp } from './review-utils'

export type ReviewHandoffSheet = {
  head: string[]
  items: { lockId: number; filePath: string; line: string; detail: string }[]
}

export function appliedReviewResults(pkg: ReviewPackageFile, now: Date = new Date()): ReviewResult[] {
  return pkg.items
    .filter((item): item is ReviewPackageItem & { decision: ReviewDecision } => item.status === 'checked' && !!item.decision)
    .map((item) => ({
      packageId: pkg.packageId,
      lockId: item.lock.lockId,
      draftId: item.lock.draftId,
      filePath: item.lock.filePath,
      verdict: item.decision.verdict,
      ruleVersion: item.decision.rule.version,
      ruleTitle: item.decision.rule.title,
      reason: item.decision.reason,
      evidenceCacheKey: item.decision.evidenceCacheKey,
      decidedAt: item.decision.decidedAt,
      decidedBy: item.decision.decidedBy,
      appliedAt: stamp(now),
    }))
}
