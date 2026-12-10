/**
 * 锁定文件复查包（lock review package）。
 *
 * 流程：
 * 1. 从锁定文件列表按筛选条件挑出复查范围，钉住当前规则版本，生成可下载的审查包；
 * 2. 接手人在浏览器里打开包文件，浏览器才开始读取页面生成相关资源；
 * 3. 包内读取只依赖包里的锁定记录、缓存快照和逐条规则快照，离线可用；
 * 4. 已办理记录保留办理时适用的规则，新规则只能作用于包内仍未办理的记录；
 * 5. 恢复线上工作后，可把实际有效的结论回写工作台。
 *
 * 工作台自身的模块状态流转仍由 local-service 统一负责。
 */

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import type {
  ReviewCacheSnapshot,
  ReviewDecision,
  ReviewEvidenceCandidate,
  ReviewHandoff,
  ReviewHandoffSummary,
  ReviewLockSnapshot,
  ReviewPackageFile,
  ReviewPackageItem,
  ReviewRuleSnapshot,
  ReviewVerdict,
} from '@/data/review-types'
import {
  cloneRule,
  currentReviewRule,
  describeRule,
  eligibleEvidenceFor,
  evidenceCandidatesFor,
  reviewRuleByVersion,
  toCacheSnapshot,
  toLockSnapshot,
} from './review-rules'
import { REVIEW_PACKAGE_FILE_NAME, cloneJson, makePackageId, stamp } from './review-utils'
import type { ReviewHandoffSheet } from './review-results'

export const LOCK_PACKAGE_SIGN = 'build-trace-review-package'

export type BuildPackageOptions = {
  lockIds?: number[]
  filter?: Record<string, string>
  /** 新建审查包时钉住的规则，默认取现行规则。 */
  ruleVersion?: number
  createdBy?: string
  now?: Date
}

function resolveRule(version?: number): ReviewRuleSnapshot {
  const rule = version === undefined ? currentReviewRule() : reviewRuleByVersion(version)
  if (!rule) throw new Error(`没有登记版本为 ${version} 的复查规则`)
  return cloneRule(rule)
}

function snapshotCachePool(rows: EntryRow[]): ReviewCacheSnapshot[] {
  return rows.map(toCacheSnapshot)
}

function makeItem(lock: ReviewLockSnapshot, cachePool: ReviewCacheSnapshot[], rule: ReviewRuleSnapshot): ReviewPackageItem {
  return {
    lock,
    pinnedRule: cloneRule(rule),
    evidence: evidenceCandidatesFor(lock, cachePool, rule),
    status: 'pending',
  }
}

function selectLockRows(filter: Record<string, string>, lockIds?: number[]): EntryRow[] {
  let rows = listRows('lock')
  if (lockIds !== undefined) {
    const wanted = new Set(lockIds.map(Number))
    rows = rows.filter((row) => wanted.has(Number(row.id)))
  }
  const pairs = Object.entries(filter ?? {}).filter(([, value]) => value.trim() !== '')
  if (pairs.length) {
    rows = rows.filter((row) => pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())))
  }
  return rows
}

export function buildReviewPackage(options: BuildPackageOptions = {}): ReviewPackageFile {
  const now = options.now ?? new Date()
  const rule = resolveRule(options.ruleVersion)
  const lockRows = selectLockRows(options.filter ?? {}, options.lockIds)
  if (lockRows.length === 0) {
    throw new Error('当前复查范围内没有锁定文件记录，请调整筛选条件')
  }
  const cachePool = snapshotCachePool(listRows('cache2'))
  const items = lockRows.map((row) => makeItem(toLockSnapshot(row), cachePool, rule))
  const createdBy = options.createdBy?.trim() || '工作台'

  return {
    kind: LOCK_PACKAGE_SIGN,
    schemaVersion: 1,
    packageId: makePackageId(now),
    title: `锁定文件复查包（${items.length} 条）`,
    createdAt: stamp(now),
    createdBy,
    scope: {
      lockIds: lockRows.map((row) => Number(row.id)),
      filter: { ...(options.filter ?? {}) },
    },
    ruleAtCreation: cloneRule(rule),
    cachePool,
    items,
    handoffs: [makeHandoff('created', items, rule, createdBy, now)],
  }
}

export function summarizeHandoff(items: ReviewPackageItem[]): ReviewHandoffSummary {
  let checked = 0
  let accepted = 0
  let rejected = 0
  let acceptableNow = 0
  let needsRecheck = 0
  for (const item of items) {
    if (item.status === 'checked') {
      checked += 1
      if (item.decision?.verdict === 'accepted') accepted += 1
      else if (item.decision?.verdict === 'rejected') rejected += 1
    } else if (item.status === 'needs-recheck') {
      needsRecheck += 1
    } else if (item.recheck) {
      acceptableNow += 1
    }
  }
  return { total: items.length, checked, accepted, rejected, acceptableNow, needsRecheck }
}

function makeHandoff(
  action: ReviewHandoff['action'],
  items: ReviewPackageItem[],
  rule: ReviewRuleSnapshot,
  by: string,
  now: Date,
): ReviewHandoff {
  return {
    action,
    at: stamp(now),
    by,
    currentRuleVersion: rule.version,
    summary: summarizeHandoff(items),
  }
}

function isPackageFile(value: unknown): value is ReviewPackageFile {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<ReviewPackageFile>
  return candidate.kind === LOCK_PACKAGE_SIGN && Array.isArray(candidate.items)
}

/** 解析审查包文件；只读文件名里的锁定记录与缓存快照，不读取线上列表。 */
export function parseReviewPackage(raw: string): ReviewPackageFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('审查包不是合法的 JSON 文件')
  }
  if (!isPackageFile(parsed)) {
    throw new Error('不是锁定文件复查包（缺少 kind=build-trace-review-package）')
  }
  if (parsed.schemaVersion !== 1) {
    throw new Error(`审查包版本 ${String(parsed.schemaVersion)} 不受支持，期望 1`)
  }
  if (!Array.isArray(parsed.cachePool) || !parsed.ruleAtCreation) {
    throw new Error('审查包缺少缓存快照或规则快照，无法离线复核')
  }
  for (const item of parsed.items) {
    if (!item?.lock || !item.pinnedRule) {
      throw new Error('审查包存在缺少锁定记录或规则快照的条目')
    }
  }
  if (!Array.isArray(parsed.handoffs)) parsed.handoffs = []
  return parsed
}

export function resolveEvidenceCacheId(
  item: ReviewPackageItem,
  evidenceCacheId: number | null,
  rule: ReviewRuleSnapshot,
  cachePool: ReviewCacheSnapshot[],
): ReviewEvidenceCandidate | null {
  if (evidenceCacheId !== null) {
    const inPool = cachePool.find((cache) => cache.cacheId === evidenceCacheId)
    if (!inPool) return null
    const recomputed =
      evidenceCandidatesFor(item.lock, [inPool], rule)[0] ??
      item.evidence.find((candidate) => candidate.cache.cacheId === evidenceCacheId)
    return recomputed && recomputed.eligible ? recomputed : null
  }
  const eligible = eligibleEvidenceFor(item.lock, cachePool, rule)
  return eligible[0] ?? null
}

export type DecideOptions = {
  evidenceCacheId?: number | null
  by?: string
  now?: Date
}

/**
 * 为包内某条待办记录写入办理结论。
 *
 * 规则依据取该条记录当前挂着的规则：
 * - 从未继续交付的包 → 生成时的 pinnedRule；
 * - 继续交付过的包 → 继续交付时复核用的现行规则（recheck.rule），
 *   这样「本次能否按原范围接受」与实际写入的结论依据一致。
 * 已办理记录一律拒绝再次写入，其当时的规则快照不被新规则替换。
 */
export function decideReviewItem(
  pkg: ReviewPackageFile,
  lockId: number,
  verdict: ReviewVerdict,
  reason: string,
  options: DecideOptions = {},
): ReviewPackageFile {
  const next = cloneJson(pkg)
  const item = next.items.find((entry) => entry.lock.lockId === Number(lockId))
  if (!item) throw new Error(`审查包里没有编号为 ${lockId} 的锁定记录`)
  if (item.status === 'checked') {
    throw new Error(`LOCK 编号 ${lockId} 已办理（${item.decision?.verdict === 'accepted' ? '接受' : '拒绝'}），已办理记录保留原结论`)
  }
  const rule = cloneRule(item.recheck?.rule ?? item.pinnedRule)
  const evidence = resolveEvidenceCacheId(item, options.evidenceCacheId ?? null, rule, next.cachePool)
  if (verdict === 'accepted' && !evidence) {
    throw new Error(`按「${rule.title}」(v${rule.version})没有找到可作为证据的构建缓存记录，不能接受`)
  }
  const decision: ReviewDecision = {
    verdict,
    reason: reason.trim() || (verdict === 'accepted' ? '按包内规则认定缓存证据成立' : '按包内规则认定缓存证据不成立'),
    rule,
    decidedAt: stamp(options.now ?? new Date()),
    decidedBy: options.by?.trim() || '接手人',
    mode: item.recheck ? 'continuation' : 'manual',
    evidenceCacheId: evidence ? evidence.cache.cacheId : null,
    evidenceCacheKey: evidence ? evidence.cache.cacheKey : '',
  }
  item.status = 'checked'
  item.decision = decision
  if (decision.mode === 'manual') delete item.recheck
  return next
}

/**
 * 继续交付：按包内每条记录各自的规则重算待办条目。
 *
 * - 已办理（checked）记录原样保留，不因新规则被替换或失效；
 * - 仍未办理（pending）的记录在继续交付时按「现行规则」复核一次：
 *   现行规则有可用证据 → 本次可按原范围接受（recheck 记录判定理由），可直接办理接受；
 *   现行规则无可用证据 → 标记为需要重查，并说明原因。
 */
export function continueReviewPackage(
  pkg: ReviewPackageFile,
  options: { currentRule?: ReviewRuleSnapshot; by?: string; now?: Date } = {},
): ReviewPackageFile {
  const now = options.now ?? new Date()
  const currentRule = cloneRule(options.currentRule ?? currentReviewRule())
  const next = cloneJson(pkg)
  for (const item of next.items) {
    if (item.status === 'checked') continue
    const candidates = evidenceCandidatesFor(item.lock, next.cachePool, currentRule)
    const eligible = candidates.filter((candidate) => candidate.eligible)
    item.currentEvidence = candidates
    if (eligible.length > 0) {
      item.status = 'pending'
      item.recheck = {
        reasons: [`现行规则「${currentRule.title}」下可用证据：${eligible.map((entry) => entry.cache.cacheKey).join('、')}`],
        rule: cloneRule(currentRule),
        evaluatedAt: stamp(now),
      }
    } else {
      item.status = 'needs-recheck'
      const reasons = candidates.length
        ? candidates.flatMap((candidate) => candidate.reasons.map((reason) => `${candidate.cache.cacheKey}：${reason}`))
        : [`现行规则「${currentRule.title}」下没有关联到任何缓存记录`]
      item.recheck = { reasons, rule: cloneRule(currentRule), evaluatedAt: stamp(now) }
    }
    // 已办理记录不得被重查结论覆盖，这里只作用于仍未办理的记录。
    delete item.decision
  }
  next.handoffs = [
    ...next.handoffs,
    makeHandoff('continued', next.items, currentRule, options.by?.trim() || '接手人', now),
  ]
  return next
}

/** 继续交付时的离线说明：逐条写明保留结论和本次能否按原范围接受。 */
export function describePackageForHandoff(pkg: ReviewPackageFile): ReviewHandoffSheet {
  const head = [
    `审查包 ${pkg.packageId}（生成于 ${pkg.createdAt}，范围 ${pkg.items.length} 条锁定记录）`,
    `生成时规则：${describeRule(pkg.ruleAtCreation)}`,
    `当前包内已办理 ${pkg.items.filter((item) => item.status === 'checked').length} 条，需重查 ${pkg.items.filter((item) => item.status === 'needs-recheck').length} 条`,
  ]
  const items = pkg.items.map((item) => {
    const base = `LOCK #${item.lock.lockId} ${item.lock.filePath}（${item.lock.draftId || '无稿件标识'}）`
    if (item.status === 'checked' && item.decision) {
      const verdictText = item.decision.verdict === 'accepted' ? '接受' : '拒绝'
      const evidenceText = item.decision.evidenceCacheKey
        ? `，证据缓存 ${item.decision.evidenceCacheKey}`
        : '，无证据缓存'
      const ruleStatus = item.decision.rule.status === 'superseded'
        ? `（该规则现已停用，只对这条已办理记录有效${item.decision.rule.supersededBy ? `，被 v${item.decision.rule.supersededBy} 取代` : ''}）`
        : ''
      return {
        lockId: item.lock.lockId,
        filePath: item.lock.filePath,
        line: `${base}：已办理，结论「${verdictText}」${evidenceText}`,
        detail: `办理于 ${item.decision.decidedAt}（${item.decision.decidedBy}），适用规则 v${item.decision.rule.version}「${item.decision.rule.title}」${ruleStatus}：${item.decision.reason}`,
      }
    }
    const rule = item.recheck?.rule ?? item.pinnedRule
    if (item.status === 'needs-recheck') {
      return {
        lockId: item.lock.lockId,
        filePath: item.lock.filePath,
        line: `${base}：需要重查`,
        detail: `按现行规则 v${rule.version}「${rule.title}」：${item.recheck?.reasons.join('；') || '无可用缓存证据'}`,
      }
    }
    if (item.recheck) {
      return {
        lockId: item.lock.lockId,
        filePath: item.lock.filePath,
        line: `${base}：本次可按原范围接受（尚未办理）`,
        detail: `按现行规则 v${rule.version}「${rule.title}」：${item.recheck.reasons.join('；')}`,
      }
    }
    return {
      lockId: item.lock.lockId,
      filePath: item.lock.filePath,
      line: `${base}：仍未办理`,
      detail: `按生成时规则 v${item.pinnedRule.version}「${item.pinnedRule.title}」等待检查`,
    }
  })
  return { head, items }
}

/** 恢复线上工作后，挑出真正有效的已办理结论用于回写。 */
export { appliedReviewResults } from './review-results'
export type { ReviewHandoffSheet } from './review-results'

export function packageFileName(pkg: ReviewPackageFile): string {
  const scope = pkg.items.length ? `-${pkg.items[0].lock.lockId}${pkg.items.length > 1 ? `to${pkg.items[pkg.items.length - 1].lock.lockId}` : ''}` : ''
  return REVIEW_PACKAGE_FILE_NAME.replace('.json', `${scope}-${pkg.packageId.slice(-6)}.json`)
}

export function downloadReviewPackage(pkg: ReviewPackageFile): void {
  const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = packageFileName(pkg)
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}
