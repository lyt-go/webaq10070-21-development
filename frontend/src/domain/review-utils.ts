/** 审查包内的锁定记录与缓存快照文件名。 */
export const REVIEW_PACKAGE_FILE_NAME = 'lock-review-package.json'

/** 以本地时间生成可读时间戳，形如 2026-12-10 09:41:00。 */
export function stamp(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function today(date: Date = new Date()): string {
  return stamp(date).slice(0, 10)
}

export function makePackageId(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `LOCK-REVIEW-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
