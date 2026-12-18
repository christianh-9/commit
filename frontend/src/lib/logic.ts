import type { components } from '@/api/schema'

type Schemas = components['schemas']
export type SetRead = Schemas['SetRead']
export type ProgressPoint = Schemas['ProgressPoint']
export type Exercise = Schemas['ExerciseRead']
export type Activity = { date: string; count: number; level: number }

const DAY_MS = 86_400_000

// local date, not UTC
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// fills in missing days with 0. level is relative to the busiest day
export function buildHeatmap(days: { day: string; count: number }[], today: string, length = 365): Activity[] {
  const counts = new Map(days.map((d) => [d.day, d.count]))
  const max = Math.max(1, ...counts.values())
  // UTC so DST doesn't skip or repeat a day
  const end = Date.parse(`${today}T00:00:00Z`)
  return Array.from({ length }, (_, i) => {
    const date = new Date(end - (length - 1 - i) * DAY_MS).toISOString().slice(0, 10)
    const count = counts.get(date) ?? 0
    return { date, count, level: count && Math.ceil((count / max) * 4) }
  })
}

type ValidationItem = { loc: (string | number)[]; msg: string }

export function fieldErrors(detail: unknown): Record<string, string> | null {
  if (!Array.isArray(detail)) return null
  return Object.fromEntries((detail as ValidationItem[]).map((e) => [String(e.loc.at(-1)), e.msg.replace(/^Value error, /, '')]))
}

export function groupSets(sets: SetRead[]) {
  const groups = new Map<string, { exercise: Exercise; sets: SetRead[] }>()
  for (const s of sets) {
    const g = groups.get(s.exercise.id) ?? { exercise: s.exercise, sets: [] }
    g.sets.push(s)
    groups.set(s.exercise.id, g)
  }
  return [...groups.values()]
}

// nearest 0.05: hides the ±0.01 left by unit conversion, keeps plate steps like 102.25
export const showWeight = (w: number) => String(Math.round(w * 20) / 20)

export function formatSet({ reps, weight }: { reps: number; weight?: number | null }, unit?: string): string {
  return weight == null ? `${reps} reps` : `${reps} × ${showWeight(weight)}${unit ? ` ${unit}` : ''}`
}

// saved sets -> form entries, grouping only consecutive sets to keep the order
export function toFormEntries(sets: SetRead[]) {
  const entries: { exercise_id: string; name: string; sets: { reps: string; weight: string }[] }[] = []
  for (const s of sets) {
    const last = entries.at(-1)
    const set = { reps: String(s.reps), weight: s.weight == null ? '' : showWeight(s.weight) }
    if (last?.exercise_id === s.exercise.id) last.sets.push(set)
    else entries.push({ exercise_id: s.exercise.id, name: s.exercise.name, sets: [set] })
  }
  return entries
}

// yyyy-MM-dd in the given timezone (en-CA formats dates that way)
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone }).format(now)
  } catch {
    return isoDate(now)
  }
}

// a full last page means there may be more, a short one means we've reached the end
export function nextOffset(pages: unknown[][], pageSize: number): number | undefined {
  return pages.at(-1)?.length === pageSize ? pages.length * pageSize : undefined
}

// from a fixed end time so a locked screen doesn't drift
export function secondsLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000))
}

// 84 -> "1:24", 3725 -> "1:02:05"
export function clock(seconds: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h ? `${h}:${pad(m)}:${pad(seconds % 60)}` : `${m}:${pad(seconds % 60)}`
}

// timer -> duration, 1 to 180 minutes so a forgotten workout isn't saved as 9 hours
export const MAX_TIMED_MINUTES = 180
export function workoutMinutes(startedAt: number, now: number): number {
  return Math.min(MAX_TIMED_MINUTES, Math.max(1, Math.round((now - startedAt) / 60_000)))
}

// the number a progress point is judged by: weight when the exercise has any, otherwise reps
export function progressValue(points: ProgressPoint[]): (p: ProgressPoint) => number {
  return points.some((p) => p.weight != null) ? (p) => p.weight ?? -1 : (p) => p.reps
}

// a day is a PR when it beats every earlier day, so the first day always is
export function markRecords(points: ProgressPoint[]) {
  const value = progressValue(points)
  let best = -Infinity
  return points.map((p) => {
    const pr = value(p) > best
    if (pr) best = value(p)
    return { ...p, pr }
  })
}
