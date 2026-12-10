/**
 * 规则修订记录。
 *
 * v1：按稿件标识（LOCK-xxxx）把锁定记录和缓存记录关联起来。
 * v2：不再采信稿件标识的注释式关联，只认同目录的缓存族
 *     （package-lock.json/yarn.lock/... 对应各自的缓存键）。
 *
 * 关键约束：修订只影响之后新建的审查包或包内尚未办理的记录；
 * 任何已办理记录都保留当时写进包里的规则快照。
 */

import type { EntryRow } from '@/data/types'
import type {
  ReviewCacheSnapshot,
  ReviewEvidenceCandidate,
  ReviewLockSnapshot,
  ReviewRuleSnapshot,
} from '@/data/review-types'

export const REVIEW_RULE_CHECK_ID = 'lock-cache-review'

export const REVIEW_RULES: ReviewRuleSnapshot[] = [
  {
    checkId: REVIEW_RULE_CHECK_ID,
    version: 1,
    title: '按稿件标识核对缓存',
    acceptedInvalidationRules: ['内容哈希变更', '版本号变更', '手动清理'],
    matchModes: ['draft-reference'],
    requireConfirmedCache: true,
    minCacheHits: 10,
    description: '锁定记录与缓存记录通过稿件标识（LOCK-xxxx）互相引用',
    effectiveNote: '初始规则：锁定记录备注里引用同一稿件标识的缓存，即可作为复查证据',
    effectiveFrom: '2025-11-01',
    status: 'superseded',
    supersededBy: 2,
    supersededReason: '跨目录的注释引用不可靠，改为按同目录缓存族核对',
  },
  {
    checkId: REVIEW_RULE_CHECK_ID,
    version: 2,
    title: '按同目录缓存族核对',
    acceptedInvalidationRules: ['内容哈希变更', '版本号变更', '配置变更'],
    matchModes: ['cache-family'],
    requireConfirmedCache: true,
    minCacheHits: 10,
    description: '锁定文件只认同目录缓存族的缓存键，稿件标识关联不再算数',
    effectiveNote: '规则更正：跨目录的注释引用不再作为复查证据，弱失效规则（手动清理）被移除',
    effectiveFrom: '2025-12-01',
    status: 'active',
  },
]

export function currentReviewRule(): ReviewRuleSnapshot {
  return REVIEW_RULES[REVIEW_RULES.length - 1]
}

export function reviewRuleByVersion(version: number): ReviewRuleSnapshot | undefined {
  return REVIEW_RULES.find((rule) => rule.version === version)
}

export function cloneRule(rule: ReviewRuleSnapshot): ReviewRuleSnapshot {
  return {
    ...rule,
    acceptedInvalidationRules: [...rule.acceptedInvalidationRules],
    matchModes: [...rule.matchModes],
  }
}

/** 缓存键按包管理器归类，用于「同目录缓存族」匹配。 */
export function cacheFamilyOf(cacheKey: string): string {
  const key = cacheKey.toLowerCase()
  if (key.includes('pnpm')) return 'pnpm'
  if (key.includes('yarn')) return 'yarn'
  if (key.includes('npm') || key.includes('node-modules') || key.includes('node_modules')) return 'npm'
  if (key.includes('cargo') || key.includes('rust')) return 'cargo'
  if (key.includes('gem') || key.includes('bundler')) return 'bundler'
  if (key.includes('poetry') || key.includes('python') || key.includes('pip')) return 'poetry'
  if (key.includes('go-') || key.includes('golang') || key.includes('gomod')) return 'go'
  if (key.includes('docker')) return 'docker'
  return 'other'
}

/** 锁定文件路径按类型归类；integrity.shasum 是多包管理器共用的通用校验清单。 */
export function lockFamilyOf(filePath: string): string {
  const name = filePath.split('/').pop() || filePath
  const lower = name.toLowerCase()
  if (lower.includes('package-lock')) return 'npm'
  if (lower === 'yarn.lock' || lower.includes('yarn')) return 'yarn'
  if (lower.includes('pnpm-lock') || lower.includes('pnpm')) return 'pnpm'
  if (lower.includes('cargo')) return 'cargo'
  if (lower.includes('gemfile')) return 'bundler'
  if (lower.includes('poetry')) return 'poetry'
  if (lower.endsWith('go.sum') || lower === 'go.sum') return 'go'
  if (lower.includes('integrity') || lower.includes('shasum') || lower.includes('checksum')) return 'generic'
  return 'other'
}

export function cacheFamilyMatchesLock(filePath: string, cacheKey: string): boolean {
  const lockFamily = lockFamilyOf(filePath)
  if (lockFamily === 'generic') return true
  if (lockFamily === 'other') return false
  return cacheFamilyOf(cacheKey) === lockFamily
}

export function toLockSnapshot(row: EntryRow): ReviewLockSnapshot {
  return {
    lockId: Number(row.id),
    filePath: String(row['文件路径'] ?? ''),
    algorithm: String(row['锁定算法'] ?? ''),
    version: String(row['锁定版本'] ?? ''),
    draftId: String(row['稿件标识'] ?? ''),
    editor: String(row['经手编辑'] ?? ''),
    registeredAt: String(row['登记日期'] ?? ''),
    note: String(row['备注'] ?? ''),
  }
}

export function toCacheSnapshot(row: EntryRow): ReviewCacheSnapshot {
  return {
    cacheId: Number(row.id),
    cacheKey: String(row['缓存键'] ?? ''),
    hits: Number(row['命中次数'] ?? 0),
    invalidationRule: String(row['失效规则'] ?? ''),
    status: String(row.status ?? ''),
    draftId: String(row['稿件标识'] ?? ''),
    editor: String(row['经手编辑'] ?? ''),
    registeredAt: String(row['登记日期'] ?? ''),
    note: String(row['备注'] ?? ''),
  }
}

export function cacheReferencesDraft(cache: ReviewCacheSnapshot, draftId: string): boolean {
  return draftId.trim() !== '' && cache.note.includes(draftId) && cache.draftId !== draftId
}

export function lockReferencesCache(lock: ReviewLockSnapshot, cache: ReviewCacheSnapshot): boolean {
  const keys = [cache.cacheKey, cache.cacheKey.replace(/-/g, ''), cache.cacheKey.replace(/-/g, '_')]
  return keys.some((key) => key.length >= 3 && lock.note.toLowerCase().includes(key.toLowerCase()))
}

export function matchCacheToLock(
  lock: ReviewLockSnapshot,
  cache: ReviewCacheSnapshot,
  rule: ReviewRuleSnapshot,
): { matched: boolean; matchedBy: string } {
  const bothReferenceDraft =
    rule.matchModes.includes('draft-reference') &&
    (cacheReferencesDraft(cache, lock.draftId) ||
      (lockReferencesCache(lock, cache) && cache.draftId !== lock.draftId))
  if (bothReferenceDraft) {
    return { matched: true, matchedBy: `稿件标识 ${lock.draftId} 与缓存键 ${cache.cacheKey}` }
  }
  if (rule.matchModes.includes('cache-family') && cacheFamilyMatchesLock(lock.filePath, cache.cacheKey)) {
    return { matched: true, matchedBy: `同目录缓存族 ${lockFamilyOf(lock.filePath)} → ${cache.cacheKey}` }
  }
  return { matched: false, matchedBy: '' }
}

/** 按指定规则，对某条锁定记录列出所有关联到的缓存及其可采信理由。 */
export function evidenceCandidatesFor(
  lock: ReviewLockSnapshot,
  cachePool: ReviewCacheSnapshot[],
  rule: ReviewRuleSnapshot,
): ReviewEvidenceCandidate[] {
  const candidates: ReviewEvidenceCandidate[] = []
  for (const cache of cachePool) {
    const { matched, matchedBy } = matchCacheToLock(lock, cache, rule)
    if (!matched) continue
    const reasons: string[] = []
    if (rule.requireConfirmedCache && cache.status !== '已确认') {
      reasons.push(`缓存状态为「${cache.status || '未知'}」，要求已确认`)
    }
    if (cache.hits < rule.minCacheHits) {
      reasons.push(`命中次数 ${cache.hits} 低于下限 ${rule.minCacheHits}`)
    }
    if (!rule.acceptedInvalidationRules.includes(cache.invalidationRule)) {
      reasons.push(`失效规则「${cache.invalidationRule}」不在本规则允许范围`)
    }
    candidates.push({ cache, matched, matchedBy, eligible: reasons.length === 0, reasons })
  }
  return candidates
}

export function eligibleEvidenceFor(
  lock: ReviewLockSnapshot,
  cachePool: ReviewCacheSnapshot[],
  rule: ReviewRuleSnapshot,
): ReviewEvidenceCandidate[] {
  return evidenceCandidatesFor(lock, cachePool, rule).filter((candidate) => candidate.eligible)
}

export function describeRule(rule: ReviewRuleSnapshot): string {
  const status = rule.status === 'active' ? '现行' : `已被 v${rule.supersededBy ?? '?'} 取代`
  return `v${rule.version} ${rule.title}（${status}，${rule.effectiveFrom} 起）：${rule.description}；允许失效规则 ${rule.acceptedInvalidationRules.join('、') || '无'}；要求缓存已确认=${rule.requireConfirmedCache ? '是' : '否'}；命中次数≥${rule.minCacheHits}${rule.supersededReason ? `；停用原因：${rule.supersededReason}` : ''}`
}
