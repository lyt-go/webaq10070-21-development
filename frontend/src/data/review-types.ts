/**
 * 锁定文件复查包的可序列化结构。
 *
 * 审查包必须自带锁定记录、构建缓存快照和逐条规则快照：
 * 接手人打开文件后不再依赖线上列表，离线也能看出每一条的办理结论。
 */

export type ReviewItemStatus = 'pending' | 'checked' | 'needs-recheck'
export type ReviewVerdict = 'accepted' | 'rejected'
export type ReviewDecisionMode = 'manual' | 'continuation'

/** 某一条记录办理时适用的「锁定-缓存」失效规则快照。 */
export type ReviewMatchMode = 'draft-reference' | 'cache-family'

/**
 * 规则快照自带生效时间与状态：同一个包里混有旧包记录和新规则记录时，
 * 接手人不用回工作台就能看出每条依据的是哪一版、为何停用。
 */
export type ReviewRuleSnapshot = {
  checkId: string
  version: number
  title: string
  acceptedInvalidationRules: string[]
  matchModes: ReviewMatchMode[]
  requireConfirmedCache: boolean
  minCacheHits: number
  description: string
  effectiveNote: string
  effectiveFrom: string
  status: 'active' | 'superseded'
  supersededBy?: number
  supersededReason?: string
}

export type ReviewLockSnapshot = {
  lockId: number
  filePath: string
  algorithm: string
  version: string
  draftId: string
  editor: string
  registeredAt: string
  note: string
}

export type ReviewCacheSnapshot = {
  cacheId: number
  cacheKey: string
  hits: number
  invalidationRule: string
  status: string
  draftId: string
  editor: string
  registeredAt: string
  note: string
}

/** 一条缓存记录能否作为某条锁定记录复查证据的判定结果。 */
export type ReviewEvidenceCandidate = {
  cache: ReviewCacheSnapshot
  matched: boolean
  matchedBy: string
  eligible: boolean
  reasons: string[]
}

export type ReviewDecision = {
  verdict: ReviewVerdict
  reason: string
  /** 办理当时实际适用的规则快照，之后不再被新规则替换。 */
  rule: ReviewRuleSnapshot
  decidedAt: string
  decidedBy: string
  mode: ReviewDecisionMode
  evidenceCacheId: number | null
  evidenceCacheKey: string
}

export type ReviewRecheck = {
  reasons: string[]
  rule: ReviewRuleSnapshot
  evaluatedAt: string
}

export type ReviewPackageItem = {
  lock: ReviewLockSnapshot
  /** 生成审查包时钉住的规则；待办记录据此可追溯原范围。 */
  pinnedRule: ReviewRuleSnapshot
  /** 生成包时按 pinnedRule 算出的缓存证据候选（仅列关联到的缓存）。 */
  evidence: ReviewEvidenceCandidate[]
  /** 继续交付时按现行规则另算的候选，不覆盖生成时的 evidence。 */
  currentEvidence?: ReviewEvidenceCandidate[]
  status: ReviewItemStatus
  decision?: ReviewDecision
  recheck?: ReviewRecheck
}

export type ReviewHandoffSummary = {
  total: number
  /** 已办理并原样保留的条数（含接受与拒绝）。 */
  checked: number
  /** 已办理中结论为接受的条数。 */
  accepted: number
  rejected: number
  /** 本次继续交付时按现行规则仍可按原范围接受、但尚未办理的条数。 */
  acceptableNow: number
  needsRecheck: number
}

export type ReviewHandoff = {
  action: 'created' | 'continued'
  at: string
  by: string
  /** 继续交付时此刻的现行规则版本，便于接手人判断包内规则是否已过期。 */
  currentRuleVersion: number
  summary: ReviewHandoffSummary
  note?: string
}

export type ReviewPackageFile = {
  kind: 'build-trace-review-package'
  schemaVersion: 1
  packageId: string
  title: string
  createdAt: string
  createdBy: string
  scope: {
    lockIds: number[]
    filter?: Record<string, string>
  }
  ruleAtCreation: ReviewRuleSnapshot
  /** 包内的构建缓存全量快照，接手人可据此复核证据取舍。 */
  cachePool: ReviewCacheSnapshot[]
  items: ReviewPackageItem[]
  handoffs: ReviewHandoff[]
}

/** 恢复线上工作后，可回写到工作台的「实际有效」结论。 */
export type ReviewResult = {
  packageId: string
  lockId: number
  draftId: string
  filePath: string
  verdict: ReviewVerdict
  ruleVersion: number
  ruleTitle: string
  reason: string
  evidenceCacheKey: string
  decidedAt: string
  decidedBy: string
  appliedAt: string
}
