import { describe, expect, test } from 'vitest'
import { buildHeatmap, clock, fieldErrors, formatSet, groupSets, showWeight, isoDate, markRecords, nextOffset, secondsLeft, toFormEntries, todayIn, workoutMinutes } from './logic'

describe('buildHeatmap', () => {
  test('fills every day of the past year ending today, oldest first', () => {
    const out = buildHeatmap([], '2026-10-11')
    expect(out).toHaveLength(365)
    expect(out[0].date).toBe('2025-10-12')
    expect(out.at(-1)).toEqual({ date: '2026-10-11', count: 0, level: 0 })
  })

  test('keeps counts for workout days and scales level 1-4 against the busiest day', () => {
    const out = buildHeatmap(
      [
        { day: '2026-10-01', count: 1 },
        { day: '2026-10-05', count: 2 },
        { day: '2026-10-10', count: 4 },
      ],
      '2026-10-11',
    )
    const byDate = Object.fromEntries(out.map((a) => [a.date, a]))
    expect(byDate['2026-10-01']).toEqual({ date: '2026-10-01', count: 1, level: 1 })
    expect(byDate['2026-10-05'].level).toBe(2)
    expect(byDate['2026-10-10'].level).toBe(4)
    expect(byDate['2026-10-02'].level).toBe(0)
  })

  test('a single workout per day is full intensity', () => {
    const out = buildHeatmap([{ day: '2026-10-11', count: 1 }], '2026-10-11')
    expect(out.at(-1)!.level).toBe(4)
  })

  test('crosses DST changes without skipping or repeating days', () => {
    const dates = buildHeatmap([], '2026-11-02').map((a) => a.date)
    expect(new Set(dates).size).toBe(365)
    expect(dates).toContain('2026-11-01')
    expect(dates).toContain('2026-03-08')
  })
})

describe('isoDate', () => {
  test('formats the local calendar date, not UTC', () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
  })
})

describe('fieldErrors', () => {
  test('maps FastAPI 422 detail to fields by the last loc item', () => {
    const detail = [
      { loc: ['body', 'password'], msg: 'String should have at least 8 characters', type: 'x' },
      { loc: ['body', 'sets', 0, 'reps'], msg: 'Input should be greater than or equal to 1', type: 'x' },
    ]
    expect(fieldErrors(detail)).toEqual({
      password: 'String should have at least 8 characters',
      reps: 'Input should be greater than or equal to 1',
    })
  })

  test("drops Pydantic's 'Value error, ' prefix", () => {
    expect(fieldErrors([{ loc: ['body', 'timezone'], msg: 'Value error, Unknown timezone' }])).toEqual({
      timezone: 'Unknown timezone',
    })
  })

  test('returns null when detail is a plain string', () => {
    expect(fieldErrors('Workout date cannot be in the future')).toBeNull()
  })
})

describe('groupSets', () => {
  test('groups sets by exercise in first-seen order, keeping set order', () => {
    const squat = { id: 'a', name: 'Squat', muscle_group: 'legs', user_id: null }
    const bench = { id: 'b', name: 'Bench', muscle_group: 'chest', user_id: null }
    const groups = groupSets([
      { id: '1', set_number: 1, reps: 5, weight: 100, exercise: squat },
      { id: '2', set_number: 2, reps: 8, weight: 60, exercise: bench },
      { id: '3', set_number: 3, reps: 5, weight: 105, exercise: squat },
    ])
    expect(groups.map((g) => g.exercise.name)).toEqual(['Squat', 'Bench'])
    expect(groups[0].sets.map((s) => s.id)).toEqual(['1', '3'])
  })
})

describe('showWeight', () => {
  test('hides drift from switching units', () => {
    expect(showWeight(404.99)).toBe('405')
    expect(showWeight(183.7)).toBe('183.7')
  })

  test('keeps real plate steps', () => {
    expect(showWeight(102.25)).toBe('102.25')
    expect(showWeight(62.5)).toBe('62.5')
    expect(showWeight(2.5)).toBe('2.5')
  })
})

describe('formatSet', () => {
  test('shows reps × weight, dropping trailing zeros', () => {
    expect(formatSet({ reps: 8, weight: 62.5 })).toBe('8 × 62.5')
    expect(formatSet({ reps: 5, weight: 100 })).toBe('5 × 100')
  })

  test('adds the unit when given', () => {
    expect(formatSet({ reps: 5, weight: 100 }, 'kg')).toBe('5 × 100 kg')
    expect(formatSet({ reps: 10, weight: null }, 'kg')).toBe('10 reps')
  })

  test('shows reps alone when weight is missing', () => {
    expect(formatSet({ reps: 12, weight: null })).toBe('12 reps')
  })
})

describe('toFormEntries', () => {
  const squat = { id: 'a', name: 'Squat', muscle_group: 'legs', user_id: null }
  const bench = { id: 'b', name: 'Bench', muscle_group: 'chest', user_id: null }

  test('groups consecutive sets of the same exercise, as strings for the inputs', () => {
    expect(
      toFormEntries([
        { id: '1', set_number: 1, reps: 5, weight: 100, exercise: squat },
        { id: '2', set_number: 2, reps: 5, weight: null, exercise: squat },
      ]),
    ).toEqual([{ exercise_id: 'a', name: 'Squat', sets: [{ reps: '5', weight: '100' }, { reps: '5', weight: '' }] }])
  })

  test('keeps the original order when an exercise comes back later', () => {
    const entries = toFormEntries([
      { id: '1', set_number: 1, reps: 5, weight: 100, exercise: squat },
      { id: '2', set_number: 2, reps: 8, weight: 60, exercise: bench },
      { id: '3', set_number: 3, reps: 5, weight: 105, exercise: squat },
    ])
    expect(entries.map((e) => e.name)).toEqual(['Squat', 'Bench', 'Squat'])
  })
})

describe('todayIn', () => {
  // 06:30 UTC on Nov 24 is still the evening of Nov 23 in Los Angeles
  const instant = new Date('2026-11-24T06:30:00Z')

  test('gives the calendar date in that timezone', () => {
    expect(todayIn('America/Los_Angeles', instant)).toBe('2026-11-23')
    expect(todayIn('Asia/Tokyo', instant)).toBe('2026-11-24')
  })

  test('falls back to the device date for an unknown timezone', () => {
    expect(todayIn('Mars/Olympus', instant)).toBe(isoDate(instant))
  })
})

describe('nextOffset', () => {
  const page = (n: number) => Array.from({ length: n }, (_, i) => i)

  test('asks for the next page after a full one', () => {
    expect(nextOffset([page(30)], 30)).toBe(30)
    expect(nextOffset([page(30), page(30)], 30)).toBe(60)
  })

  test('stops after a short or empty page', () => {
    expect(nextOffset([page(30), page(12)], 30)).toBeUndefined()
    expect(nextOffset([page(0)], 30)).toBeUndefined()
  })
})

describe('secondsLeft', () => {
  test('rounds a partial second up so 0 only shows at the end', () => {
    expect(secondsLeft(10_000, 0)).toBe(10)
    expect(secondsLeft(10_000, 9_001)).toBe(1)
    expect(secondsLeft(10_000, 10_000)).toBe(0)
  })

  test('never goes below zero', () => {
    expect(secondsLeft(10_000, 60_000)).toBe(0)
  })
})

describe('clock', () => {
  test('formats minutes and padded seconds', () => {
    expect(clock(84)).toBe('1:24')
    expect(clock(60)).toBe('1:00')
    expect(clock(5)).toBe('0:05')
  })

  test('adds hours once past an hour', () => {
    expect(clock(3600)).toBe('1:00:00')
    expect(clock(3725)).toBe('1:02:05')
  })
})

describe('markRecords', () => {
  const point = (weight: number | null, reps = 5) => ({ day: '2026-01-01', weight, reps })
  const prs = (points: ReturnType<typeof point>[]) => markRecords(points).map((p) => p.pr)

  test('marks the first day and each new heaviest weight', () => {
    expect(prs([point(100), point(110), point(105), point(115)])).toEqual([true, true, false, true])
  })

  test('matching the best is not a new record', () => {
    expect(prs([point(100), point(100)])).toEqual([true, false])
  })

  test('uses reps when the exercise has no weights', () => {
    expect(prs([point(null, 10), point(null, 12), point(null, 11)])).toEqual([true, true, false])
  })

  test('days without weight never beat weighted days', () => {
    expect(prs([point(10), point(null, 30)])).toEqual([true, false])
  })
})

describe('workoutMinutes', () => {
  const min = 60_000

  test('rounds to the nearest minute', () => {
    expect(workoutMinutes(0, 42 * min + 20_000)).toBe(42)
    expect(workoutMinutes(0, 42 * min + 40_000)).toBe(43)
  })

  test('never below 1 or above 3 hours', () => {
    expect(workoutMinutes(0, 10_000)).toBe(1)
    expect(workoutMinutes(0, 9 * 60 * min)).toBe(180)
  })
})
