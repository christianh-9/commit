import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { nextOffset, todayIn } from '@/lib/logic'
import { api, call } from './client'

export const keys = {
  me: ['me'],
  streak: ['stats', 'streak'],
  heatmap: ['stats', 'heatmap'],
  // under 'stats' so saving a workout refreshes them
  loggedExercises: ['stats', 'exercises'],
  exercises: ['exercises'],
  workouts: ['workouts'],
  templates: ['templates'],
} as const

export const useMe = () => useQuery({ queryKey: keys.me, queryFn: () => call(api.GET('/users/me')) })

// lb or kg, every weight is stored and shown in it
export const useWeightUnit = () => useMe().data?.weight_unit ?? 'lb'

// today in the account's timezone, which is what the server checks dates against
export function useToday() {
  const { data } = useMe()
  return todayIn(data?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
}
export const useStreak = () => useQuery({ queryKey: keys.streak, queryFn: () => call(api.GET('/stats/streak')) })
export const useHeatmap = () => useQuery({ queryKey: keys.heatmap, queryFn: () => call(api.GET('/stats/heatmap')) })
export const useLoggedExercises = () =>
  useQuery({ queryKey: keys.loggedExercises, queryFn: () => call(api.GET('/stats/exercises')) })
export const useProgress = (id: string) =>
  useQuery({
    queryKey: [...keys.loggedExercises, id],
    queryFn: () => call(api.GET('/stats/exercises/{exercise_id}/progress', { params: { path: { exercise_id: id } } })),
  })
// under 'stats' so saving a workout refreshes it
export const lastSetsQuery = (id: string) => ({
  queryKey: ['stats', 'last', id],
  queryFn: () => call(api.GET('/stats/exercises/{exercise_id}/last', { params: { path: { exercise_id: id } } })),
})
export const useExercises = () =>
  useQuery({ queryKey: keys.exercises, queryFn: () => call(api.GET('/exercises')), staleTime: Infinity })
export const useTemplates = () => useQuery({ queryKey: keys.templates, queryFn: () => call(api.GET('/templates')) })
const PAGE_SIZE = 30

// newest first, 30 at a time
export const useWorkouts = () =>
  useInfiniteQuery({
    queryKey: keys.workouts,
    queryFn: ({ pageParam }) =>
      call(api.GET('/workouts', { params: { query: { limit: PAGE_SIZE, offset: pageParam } } })),
    initialPageParam: 0,
    getNextPageParam: (_last, pages) => nextOffset(pages, PAGE_SIZE),
  })
export const useWorkout = (id: string) =>
  useQuery({
    queryKey: [...keys.workouts, id],
    queryFn: () => call(api.GET('/workouts/{workout_id}', { params: { path: { workout_id: id } } })),
  })
