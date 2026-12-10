<template>
  <section class="page review-page" data-module="lock-review">
    <header class="page-head">
      <div>
        <h2>锁定文件复查</h2>
        <p class="page-desc">
          从锁定文件里挑出这次复查范围并导出审查包。审查包自带锁定记录、构建缓存快照和逐条规则快照；
          页面在打开审查包之前不会读取包内记录。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="build-package" type="button" :disabled="selectedIds.length === 0 || building" @click="buildAndDownload">
          生成并下载审查包({{ selectedIds.length }})
        </button>
        <label class="btn file-btn" data-testid="open-package-label">
          打开审查包
          <input data-testid="open-package" type="file" accept="application/json,.json" @change="openPackage" />
        </label>
      </div>
    </header>

    <p v-if="errorMessage" class="error-text" data-testid="review-error">{{ errorMessage }}</p>
    <p v-if="noticeMessage" class="notice-text" data-testid="review-notice">{{ noticeMessage }}</p>
    <p v-if="!pkg && busy" class="notice-text" data-testid="loading-package">正在读取审查包…</p>
    <p v-if="!pkg" class="hint-text" data-testid="package-empty-hint">
      尚未打开审查包；下方只列出线上锁定文件用于选择范围，打开包之前不会读取包内的缓存快照。
    </p>

    <details class="cross-module-panel" open>
      <summary>第 1 步：选择本次复查范围（按锁定文件筛选）</summary>
      <div class="rule-banner" data-testid="current-rule">
        <strong>现行规则 v{{ currentRule.version }}「{{ currentRule.title }}」</strong>
        <span>{{ currentRule.description }}</span>
        <small>{{ describeRule(currentRule) }}</small>
      </div>
      <form class="filter-bar" @submit.prevent>
        <label v-for="field in filterFields" :key="field" class="filter-item">
          <span>{{ field }}</span>
          <input v-model="filters[field]" :data-testid="`review-filter-${field}`" :placeholder="`按${field}筛选`" />
        </label>
        <button class="btn ghost" data-testid="review-filter-reset" type="button" @click="resetFilters">重置条件</button>
      </form>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>选择</th>
              <th v-for="field in lockMeta.fields" :key="field">{{ field }}</th>
              <th>当前状态</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in scopedRows" :key="String(row.id)" :data-testid="`review-scope-${row.id}`">
              <td>
                <input
                  type="checkbox"
                  :data-testid="`review-scope-check-${row.id}`"
                  :checked="selectedIds.includes(Number(row.id))"
                  @change="toggleSelection(Number(row.id), ($event.target as HTMLInputElement).checked)"
                />
              </td>
              <td v-for="field in lockMeta.fields" :key="field">{{ row[field] ?? '—' }}</td>
              <td>{{ row.status }}</td>
            </tr>
            <tr v-if="!scopedRows.length">
              <td :colspan="lockMeta.fields.length + 2" class="empty-state">当前条件下没有锁定文件记录</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint-text">默认全选筛选出的记录；取消勾选可把个别记录排除在本次复查之外。</p>
    </details>

    <template v-if="pkg">
      <details class="cross-module-panel" open>
        <summary>第 2 步：审查包内容（仅来自包文件，不读取线上列表）</summary>
        <div class="package-head" data-testid="package-head">
          <div><strong>包编号</strong>{{ pkg.packageId }}</div>
          <div><strong>生成时间</strong>{{ pkg.createdAt }}</div>
          <div><strong>范围</strong>{{ pkg.items.length }} 条锁定记录 · {{ pkg.cachePool.length }} 条缓存快照</div>
          <div><strong>生成时规则</strong>v{{ pkg.ruleAtCreation.version }}「{{ pkg.ruleAtCreation.title }}」</div>
        </div>

        <div class="page-actions package-actions">
          <button class="btn" data-testid="continue-package" type="button" :disabled="busy" @click="continuePackage">
            继续交付（按现行规则复核待办）
          </button>
          <button class="btn" data-testid="download-package" type="button" :disabled="busy" @click="downloadCurrentPackage">
            下载当前审查包
          </button>
          <button class="btn" data-testid="apply-results" type="button" :disabled="appliedCount === 0" @click="applyResults">
            恢复线上工作：回写有效结论({{ appliedCount }})
          </button>
        </div>
        <p v-if="appliedNotice" class="notice-text" data-testid="apply-notice">{{ appliedNotice }}</p>

        <div class="review-items">
          <article
            v-for="item in pkg.items"
            :key="item.lock.lockId"
            class="review-item"
            :data-testid="`package-item-${item.lock.lockId}`"
            :data-item-status="item.status"
          >
            <header class="review-item-head">
              <strong>LOCK #{{ item.lock.lockId }} {{ item.lock.filePath }}</strong>
              <span class="badge" :class="statusBadgeClass(item.status)">{{ statusText(item.status) }}</span>
            </header>
            <dl class="item-meta">
              <div><dt>锁定算法</dt><dd>{{ item.lock.algorithm }}</dd></div>
              <div><dt>锁定版本</dt><dd>{{ item.lock.version }}</dd></div>
              <div><dt>稿件标识</dt><dd>{{ item.lock.draftId || '—' }}</dd></div>
              <div><dt>经手编辑</dt><dd>{{ item.lock.editor || '—' }}</dd></div>
              <div>
                <dt>{{ item.decision ? '办理时适用规则' : '本条的规则依据' }}</dt>
                <dd>
                  v{{ (item.decision?.rule ?? item.pinnedRule).version }}「{{ (item.decision?.rule ?? item.pinnedRule).title }}」
                  <small v-if="item.recheck && item.status !== 'checked'">（现行复核 v{{ item.recheck.rule.version }}）</small>
                </dd>
              </div>
            </dl>

            <div v-if="item.status === 'checked' && item.decision" class="decision-box" :data-testid="`decision-${item.lock.lockId}`">
              <p>
                <strong>已办理：{{ item.decision.verdict === 'accepted' ? '接受' : '拒绝' }}</strong>
                <span class="muted"> · {{ item.decision.decidedAt }} · {{ item.decision.decidedBy }}</span>
              </p>
              <p>证据缓存：{{ item.decision.evidenceCacheKey || '无（拒绝）' }}</p>
              <p>理由：{{ item.decision.reason }}</p>
              <p class="muted">结论按办理时规则 v{{ item.decision.rule.version }} 保留，不受后续规则修订影响。</p>
            </div>

            <div v-else class="pending-box">
              <p v-if="item.recheck" class="recheck-line" :data-testid="`recheck-${item.lock.lockId}`">
                <template v-if="item.status === 'needs-recheck'">
                  <strong>需要重查：</strong>{{ item.recheck.reasons.join('；') }}
                </template>
                <template v-else>
                  <strong>本次可按原范围接受：</strong>{{ item.recheck.reasons.join('；') }}
                </template>
              </p>
              <p v-else class="muted">尚未检查，按包内规则 v{{ item.pinnedRule.version }} 等待办理。</p>

              <template v-if="item.currentEvidence">
                <p class="muted small-head">对照：按现行规则 v{{ item.recheck?.rule.version }} 重新挑出的候选（锁定版本 {{ item.lock.version }}）</p>
                <table v-if="item.currentEvidence.length" class="data-table evidence-table" data-testid="current-evidence">
                  <thead>
                    <tr><th>候选缓存</th><th>命中</th><th>失效规则</th><th>状态</th><th>关联依据</th><th>可用</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="candidate in item.currentEvidence" :key="candidate.cache.cacheId">
                      <td>{{ candidate.cache.cacheKey }}</td>
                      <td>{{ candidate.cache.hits }}</td>
                      <td>{{ candidate.cache.invalidationRule }}</td>
                      <td>{{ candidate.cache.status }}</td>
                      <td>{{ candidate.matchedBy }}</td>
                      <td>
                        <span v-if="candidate.eligible" class="badge badge-green">可采信</span>
                        <span v-else class="badge badge-red">{{ candidate.reasons.join('；') }}</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p v-else class="muted">按现行规则没有关联到缓存记录。</p>
              </template>

              <p class="muted small-head">生成审查包时按 v{{ item.pinnedRule.version }} 挑出的候选</p>
              <table v-if="item.evidence.length" class="data-table evidence-table" data-testid="pinned-evidence">
                <thead>
                  <tr><th>候选缓存</th><th>命中</th><th>失效规则</th><th>状态</th><th>关联依据</th><th>可用</th></tr>
                </thead>
                <tbody>
                  <tr v-for="candidate in item.evidence" :key="candidate.cache.cacheId">
                    <td>{{ candidate.cache.cacheKey }}</td>
                    <td>{{ candidate.cache.hits }}</td>
                    <td>{{ candidate.cache.invalidationRule }}</td>
                    <td>{{ candidate.cache.status }}</td>
                    <td>{{ candidate.matchedBy }}</td>
                    <td>
                      <span v-if="candidate.eligible" class="badge badge-green">可采信</span>
                      <span v-else class="badge badge-red">{{ candidate.reasons.join('；') }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p v-else class="muted">按生成时规则没有关联到缓存记录。</p>

              <div class="decide-bar">
                <label class="decide-field">
                  <span>证据缓存编号</span>
                  <input
                    v-model="decisionDrafts[item.lock.lockId].evidenceCacheId"
                    :data-testid="`evidence-${item.lock.lockId}`"
                    placeholder="留空取第一条可采信缓存"
                  />
                </label>
                <label class="decide-field grow">
                  <span>办理备注</span>
                  <input v-model="decisionDrafts[item.lock.lockId].reason" :data-testid="`reason-${item.lock.lockId}`" />
                </label>
                <label class="decide-field">
                  <span>办理人</span>
                  <input v-model="decidedBy" data-testid="decided-by" />
                </label>
                <button class="btn primary" :data-testid="`accept-${item.lock.lockId}`" type="button" :disabled="busy" @click="decide(item.lock.lockId, 'accepted')">
                  接受
                </button>
                <button class="btn" :data-testid="`reject-${item.lock.lockId}`" type="button" :disabled="busy" @click="decide(item.lock.lockId, 'rejected')">
                  拒绝
                </button>
              </div>
            </div>
          </article>
        </div>

        <div v-if="pkg.handoffs.length" class="handoff-log" data-testid="handoff-log">
          <h3>交付记录</h3>
          <ul>
            <li v-for="(handoff, index) in pkg.handoffs" :key="index">
              {{ handoff.at }} · {{ handoff.action === 'created' ? '新建审查包' : '继续交付' }} ·
              当时现行规则 v{{ handoff.currentRuleVersion }} ·
              已办理 {{ handoff.summary.checked }}/{{ handoff.summary.total }}（接受 {{ handoff.summary.accepted }}，拒绝 {{ handoff.summary.rejected }}），
              可按原范围接受 {{ handoff.summary.acceptableNow }}，
              需重查 {{ handoff.summary.needsRecheck }}
            </li>
          </ul>
        </div>

        <div class="handoff-sheet" data-testid="handoff-sheet">
          <h3>离线交接说明</h3>
          <p v-for="line in handoffSheet.head" :key="line">{{ line }}</p>
          <ul>
            <li v-for="entry in handoffSheet.items" :key="entry.lockId" :data-testid="`handoff-item-${entry.lockId}`">
              <strong>{{ entry.line }}</strong>
              <br />
              <small>{{ entry.detail }}</small>
            </li>
          </ul>
        </div>

        <div v-if="appliedCount > 0" class="applied-box" data-testid="applied-box">
          <h3>本次可接续的实际有效结论</h3>
          <ul>
            <li v-for="result in effectiveResults" :key="`${result.lockId}-${result.decidedAt}`">
              LOCK #{{ result.lockId }} {{ result.filePath }} ·
              {{ result.verdict === 'accepted' ? '接受' : '拒绝' }} ·
              规则 v{{ result.ruleVersion }}「{{ result.ruleTitle }}」 ·
              证据缓存 {{ result.evidenceCacheKey || '无' }} ·
              {{ result.decidedAt }} {{ result.decidedBy }}
            </li>
          </ul>
        </div>

        <div v-if="savedResults.length" class="applied-box" data-testid="saved-results">
          <h3>已回写工作台的复查结论（可接续）</h3>
          <ul>
            <li v-for="result in savedResults" :key="`${result.packageId}-${result.lockId}-${result.decidedAt}`">
              LOCK #{{ result.lockId }} {{ result.filePath }} ·
              {{ result.verdict === 'accepted' ? '接受' : '拒绝' }} ·
              规则 v{{ result.ruleVersion }}「{{ result.ruleTitle }}」 ·
              {{ result.decidedAt }}（来自 {{ result.packageId }}）
            </li>
          </ul>
        </div>
      </details>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'

import { moduleMeta } from '@/api/local-service'
import { listAppliedResults, saveAppliedResults } from '@/api/review-results'
import { listRows } from '@/data/local-store'
import type { ReviewPackageFile, ReviewResult, ReviewVerdict } from '@/data/review-types'
import type { EntryRow } from '@/data/types'
import { currentReviewRule, describeRule } from '@/domain/review-rules'
import { stamp } from '@/domain/review-utils'

// 重型的审查包读写模块只在真正生成或打开审查包时才加载。
type ReviewPackageModule = typeof import('@/domain/review-package')
let reviewModule: ReviewPackageModule | null = null
async function loadReviewModule(): Promise<ReviewPackageModule> {
  if (!reviewModule) reviewModule = await import('@/domain/review-package')
  return reviewModule
}

const lockMeta = moduleMeta('lock')
const filterFields = ['文件路径', '锁定算法', '锁定版本']
const currentRule = currentReviewRule()

const filters = reactive<Record<string, string>>({ '文件路径': '', '锁定算法': '', '锁定版本': '' })
const selectedIds = ref<number[]>([])
const errorMessage = ref('')
const noticeMessage = ref('')
const appliedNotice = ref('')
const pkg = ref<ReviewPackageFile | null>(null)
const decidedBy = ref('接手人')
const building = ref(false)
const busy = ref(false)
const decisionDrafts = reactive<Record<number, { evidenceCacheId: string; reason: string }>>({})

const scopedRows = computed(() => {
  const rows = listRows('lock')
  const pairs = Object.entries(filters).filter(([, value]) => value.trim() !== '')
  return pairs.length
    ? rows.filter((row: EntryRow) => pairs.every(([field, value]) => String(row[field] ?? '').includes(value.trim())))
    : rows
})

// 筛选范围变化后默认全选新的范围。
watch(scopedRows, (rows) => {
  selectedIds.value = rows.map((row) => Number(row.id))
})

onMounted(() => {
  selectedIds.value = scopedRows.value.map((row) => Number(row.id))
  refreshSavedResults()
})

function toggleSelection(id: number, checked: boolean) {
  const current = new Set(selectedIds.value)
  if (checked) current.add(id)
  else current.delete(id)
  selectedIds.value = [...current]
}

function resetFilters() {
  filters['文件路径'] = ''
  filters['锁定算法'] = ''
  filters['锁定版本'] = ''
  notices('已重置筛选条件')
}

function notices(message: string) {
  noticeMessage.value = message
  errorMessage.value = ''
}

function clearNotices() {
  errorMessage.value = ''
  noticeMessage.value = ''
}

function resultsOf(current: ReviewPackageFile): ReviewResult[] {
  return current.items
    .filter((item) => item.status === 'checked' && !!item.decision)
    .map((item) => ({
      packageId: current.packageId,
      lockId: item.lock.lockId,
      draftId: item.lock.draftId,
      filePath: item.lock.filePath,
      verdict: item.decision!.verdict,
      ruleVersion: item.decision!.rule.version,
      ruleTitle: item.decision!.rule.title,
      reason: item.decision!.reason,
      evidenceCacheKey: item.decision!.evidenceCacheKey,
      decidedAt: item.decision!.decidedAt,
      decidedBy: item.decision!.decidedBy,
      appliedAt: stamp(),
    }))
}

const effectiveResults = computed(() => (pkg.value ? resultsOf(pkg.value) : []))
const appliedCount = computed(() => effectiveResults.value.length)
const savedResults = ref<ReviewResult[]>([])

function refreshSavedResults() {
  savedResults.value = listAppliedResults()
}

const handoffSheet = computed(() => {
  const current = pkg.value
  if (!current) return { head: [] as string[], items: [] as { lockId: number; line: string; detail: string }[] }
  const head = [
    `审查包 ${current.packageId}（生成于 ${current.createdAt}，范围 ${current.items.length} 条锁定记录）`,
    `生成时规则：${describeRule(current.ruleAtCreation)}`,
  ]
  const items = current.items.map((item) => {
    const base = `LOCK #${item.lock.lockId} ${item.lock.filePath}（${item.lock.draftId || '无稿件标识'}）`
    if (item.status === 'checked' && item.decision) {
      const verdictText = item.decision.verdict === 'accepted' ? '接受' : '拒绝'
      const evidenceText = item.decision.evidenceCacheKey ? `，证据缓存 ${item.decision.evidenceCacheKey}` : '，无证据缓存'
      return {
        lockId: item.lock.lockId,
        line: `${base}：已办理，结论「${verdictText}」${evidenceText}`,
        detail: `办理于 ${item.decision.decidedAt}（${item.decision.decidedBy}），适用规则 v${item.decision.rule.version}「${item.decision.rule.title}」：${item.decision.reason}`,
      }
    }
    const rule = item.recheck?.rule ?? item.pinnedRule
    if (item.status === 'needs-recheck') {
      return {
        lockId: item.lock.lockId,
        line: `${base}：需要重查`,
        detail: `按现行规则 v${rule.version}「${rule.title}」：${item.recheck?.reasons.join('；') || '无可用缓存证据'}`,
      }
    }
    return {
      lockId: item.lock.lockId,
      line: `${base}：仍未办理`,
      detail: item.recheck
        ? `按现行规则 v${rule.version}「${rule.title}」本次可按原范围接受：${item.recheck.reasons.join('；')}`
        : `按生成时规则 v${item.pinnedRule.version}「${item.pinnedRule.title}」等待检查`,
    }
  })
  return { head, items }
})

async function buildAndDownload() {
  clearNotices()
  building.value = true
  try {
    const mod = await loadReviewModule()
    const built = mod.buildReviewPackage({
      filter: { ...filters },
      lockIds: selectedIds.value,
      createdBy: decidedBy.value.trim() || '工作台',
    })
    mod.downloadReviewPackage(built)
    noticeMessage.value = `已生成审查包 ${built.packageId}（${built.items.length} 条锁定记录，规则 v${built.ruleAtCreation.version}），开始下载。`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '生成审查包失败'
  } finally {
    building.value = false
  }
}

async function openPackage(event: Event) {
  clearNotices()
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = true
  try {
    const mod = await loadReviewModule()
    const raw = await file.text()
    const loaded = mod.parseReviewPackage(raw)
    pkg.value = loaded
    hydrateDrafts(loaded)
    appliedNotice.value = ''
    noticeMessage.value = `已打开审查包 ${loaded.packageId}，共 ${loaded.items.length} 条锁定记录。`
    // 包里的记录与线上不一致时提醒接手人，但包内容仍以包为准。
    const live = new Map(listRows('lock').map((row) => [Number(row.id), String(row['文件路径'] ?? '')]))
    const changed = loaded.items.filter((item) => live.has(item.lock.lockId) && live.get(item.lock.lockId) !== item.lock.filePath)
    if (changed.length) {
      noticeMessage.value += ` 注意：${changed.map((item) => `LOCK #${item.lock.lockId}`).join('、')} 与线上文件路径不同，本次仍按包内快照办理。`
    }
  } catch (error) {
    pkg.value = null
    errorMessage.value = error instanceof Error ? error.message : '读取审查包失败'
  } finally {
    input.value = ''
    busy.value = false
  }
}

function hydrateDrafts(loaded: ReviewPackageFile) {
  for (const key of Object.keys(decisionDrafts)) delete decisionDrafts[Number(key)]
  for (const item of loaded.items) {
    decisionDrafts[item.lock.lockId] = { evidenceCacheId: '', reason: '' }
  }
}

async function decide(lockId: number, verdict: ReviewVerdict) {
  if (!pkg.value) return
  clearNotices()
  appliedNotice.value = ''
  const draft = decisionDrafts[lockId] ?? { evidenceCacheId: '', reason: '' }
  const raw = draft.evidenceCacheId.trim()
  const evidenceCacheId = raw === '' ? null : Number(raw)
  if (raw !== '' && Number.isNaN(evidenceCacheId)) {
    errorMessage.value = '证据缓存编号需为数字'
    return
  }
  busy.value = true
  try {
    const mod = await loadReviewModule()
    pkg.value = mod.decideReviewItem(pkg.value, lockId, verdict, draft.reason, {
      evidenceCacheId,
      by: decidedBy.value,
    })
    noticeMessage.value = `LOCK #${lockId} 已登记办理结论。`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记办理结论失败'
  } finally {
    busy.value = false
  }
}

async function continuePackage() {
  if (!pkg.value) return
  clearNotices()
  appliedNotice.value = ''
  busy.value = true
  try {
    const mod = await loadReviewModule()
    pkg.value = mod.continueReviewPackage(pkg.value, { currentRule: currentReviewRule(), by: decidedBy.value })
    const summary = pkg.value.handoffs[pkg.value.handoffs.length - 1].summary
    noticeMessage.value = `已按现行规则 v${currentReviewRule().version} 继续交付：已办理保留 ${summary.checked} 条，需重查 ${summary.needsRecheck} 条。`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '继续交付失败'
  } finally {
    busy.value = false
  }
}

async function downloadCurrentPackage() {
  if (!pkg.value) return
  try {
    const mod = await loadReviewModule()
    mod.downloadReviewPackage(pkg.value)
    noticeMessage.value = `已下载当前审查包 ${mod.packageFileName(pkg.value)}。`
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '下载审查包失败'
  }
}

function applyResults() {
  if (!pkg.value) return
  clearNotices()
  const results = effectiveResults.value
  if (results.length === 0) {
    errorMessage.value = '审查包里还没有已办理的结论，无法回写'
    return
  }
  const { saved, skipped } = saveAppliedResults(results)
  refreshSavedResults()
  appliedNotice.value = `已回写 ${saved} 条有效结论（重复跳过 ${skipped} 条）；未办理、需要重查的条目不回写。`
}

function statusText(status: string) {
  if (status === 'checked') return '已办理'
  if (status === 'needs-recheck') return '需要重查'
  return '待办理'
}

function statusBadgeClass(status: string) {
  if (status === 'checked') return 'badge-green'
  if (status === 'needs-recheck') return 'badge-red'
  return 'badge-yellow'
}
</script>

<style scoped>
.review-page .rule-banner {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  margin: 10px 0;
  background: #eef4ef;
  border: 1px solid var(--border);
  border-radius: 10px;
  font-size: 13px;
}
.review-page .rule-banner small { color: var(--muted); }
.review-page .hint-text { color: var(--muted); font-size: 12px; margin: 8px 0 0; }
.review-page .notice-text { color: #166534; font-size: 13px; }
.review-page .file-btn { display: inline-flex; align-items: center; position: relative; overflow: hidden; }
.review-page .file-btn input[type='file'] { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.review-page .package-head { display: flex; flex-wrap: wrap; gap: 8px 24px; font-size: 13px; margin: 8px 0 12px; }
.review-page .package-head strong { color: var(--muted); font-weight: 500; margin-right: 6px; }
.review-page .package-actions { margin-bottom: 8px; }
.review-page .review-items { display: flex; flex-direction: column; gap: 14px; margin-top: 12px; }
.review-page .review-item { border: 1px solid var(--border); border-radius: 10px; padding: 14px; background: #fff; }
.review-page .review-item[data-item-status='needs-recheck'] { border-color: #dc2626; }
.review-page .review-item-head { display: flex; justify-content: space-between; gap: 12px; align-items: center; margin-bottom: 8px; }
.review-page .item-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin: 0 0 10px; }
.review-page .item-meta dt { color: var(--muted); font-size: 12px; }
.review-page .item-meta dd { margin: 2px 0 0; font-size: 13px; }
.review-page .decision-box, .review-page .pending-box { background: #f8faf9; border-radius: 8px; padding: 10px 12px; font-size: 13px; }
.review-page .decision-box p, .review-page .pending-box p { margin: 4px 0; }
.review-page .muted { color: var(--muted); }
.review-page .recheck-line { color: #92400e; }
.review-page .evidence-table { margin: 8px 0; font-size: 12px; }
.review-page .small-head { margin: 10px 0 4px; font-size: 12px; }
.review-page .decide-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; margin-top: 8px; }
.review-page .decide-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.review-page .decide-field.grow { flex: 1 1 220px; }
.review-page .decide-field input { border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; font: inherit; }
.review-page .handoff-log { margin-top: 16px; font-size: 13px; }
.review-page .handoff-log h3 { font-size: 14px; margin: 0 0 8px; }
.review-page .handoff-log ul { margin: 0; padding-left: 18px; color: var(--muted); }
.review-page .handoff-sheet { margin-top: 16px; padding: 12px 14px; background: #f8faf9; border: 1px solid var(--border); border-radius: 10px; font-size: 13px; }
.review-page .handoff-sheet h3 { font-size: 14px; margin: 0 0 8px; }
.review-page .handoff-sheet ul { margin: 8px 0 0; padding-left: 18px; }
.review-page .handoff-sheet li { margin-bottom: 8px; }
.review-page .handoff-sheet small { color: var(--muted); }
.review-page .applied-box { margin-top: 16px; padding: 12px 14px; background: #eef4ef; border: 1px solid var(--border); border-radius: 10px; font-size: 13px; }
.review-page .applied-box h3 { font-size: 14px; margin: 0 0 8px; }
.review-page .applied-box ul { margin: 0; padding-left: 18px; }
</style>
