import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { useLoggedExercises, useProgress, useWeightUnit } from '@/api/queries'
import { PageHeader } from '@/components/layout'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatSet, markRecords, progressValue, showWeight, type ProgressPoint } from '@/lib/logic'

const shortDate = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const longDate = (d: string) =>
  new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

// /progress lists logged exercises, /progress/:exerciseId shows one
export default function Progress() {
  const { exerciseId } = useParams()
  return exerciseId ? <ExerciseProgress key={exerciseId} id={exerciseId} /> : <ExerciseList />
}

function ExerciseList() {
  const { data, isPending } = useLoggedExercises()
  return (
    <main>
      <PageHeader title="Progress" />
      <div className="grid gap-2 px-4">
        {isPending && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
        {data?.length === 0 && (
          <div className="grid justify-items-start gap-3 rounded-2xl border border-dashed p-6">
            <p className="text-lg font-semibold">Nothing to show yet</p>
            <p className="text-muted-foreground">Log a workout and each exercise you do shows up here.</p>
            <Button asChild>
              <Link to="/log">
                <Plus aria-hidden /> Log workout
              </Link>
            </Button>
          </div>
        )}
        {data && data.length > 0 && (
          <ul className="grid gap-2">
            {data.map(({ exercise, last_on }) => (
              <li key={exercise.id}>
                <Link
                  to={`/progress/${exercise.id}`}
                  className="flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-semibold">{exercise.name}</span>
                    <span className="text-sm text-muted-foreground capitalize">{exercise.muscle_group}</span>
                  </span>
                  <span className="font-mono text-xs text-muted-foreground uppercase">{shortDate(last_on)}</span>
                  <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}

function ExerciseProgress({ id }: { id: string }) {
  const exercise = useLoggedExercises().data?.find((e) => e.exercise.id === id)?.exercise
  const { data, isPending } = useProgress(id)
  const unit = useWeightUnit()
  const navigate = useNavigate()
  const back = (useLocation().state as { back?: string } | null)?.back
  const points = data ? markRecords(data) : []
  const value = progressValue(points)
  const best = points.reduce<ProgressPoint | undefined>((b, p) => (!b || value(p) > value(b) ? p : b), undefined)

  return (
    <main>
      <div className="px-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        {back ? (
          // came from another page (history), so go back to it as it was
          <Button variant="ghost" onClick={() => navigate(-1)}>
            <ChevronLeft aria-hidden /> {back}
          </Button>
        ) : (
          <Button asChild variant="ghost">
            <Link to="/progress">
              <ChevronLeft aria-hidden /> Progress
            </Link>
          </Button>
        )}
      </div>
      <PageHeader title={exercise?.name ?? 'Exercise'} />
      <div className="grid gap-4 px-4">
        {isPending && <Skeleton className="h-56 rounded-2xl" />}
        {!isPending && points.length === 0 && <p className="text-muted-foreground">No sets logged for this exercise.</p>}
        {best && (
          <section aria-label="Chart" className="grid gap-3 rounded-2xl border bg-card p-4">
            <p className="flex items-baseline justify-between gap-2">
              <span>
                <span className="text-sm text-muted-foreground">Best </span>
                <span className="font-mono text-2xl font-bold">{formatSet(best, unit)}</span>
              </span>
              <span className="font-mono text-xs text-muted-foreground uppercase">{longDate(best.day)}</span>
            </p>
            <Chart points={points} value={value} unit={best.weight == null ? 'reps' : 'weight'} />
          </section>
        )}
        {points.length > 0 && (
          <ol className="grid divide-y rounded-2xl border bg-card">
            {/* newest first, like history */}
            {[...points].reverse().map((p) => (
              <li key={p.day} className="flex items-center gap-3 px-4 py-3">
                <span className="flex-1 font-mono text-xs text-muted-foreground uppercase">{longDate(p.day)}</span>
                {p.pr && <Badge>PR</Badge>}
                <span className="font-mono">{formatSet(p, unit)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </main>
  )
}

const W = 320
const H = 140
const PAD = 8

// x by date so gaps between workouts show as gaps, y from the lowest to the highest value
function Chart({
  points,
  value,
  unit,
}: {
  points: (ProgressPoint & { pr: boolean })[]
  value: (p: ProgressPoint) => number
  unit: string
}) {
  const times = points.map((p) => new Date(`${p.day}T00:00`).getTime())
  const values = points.map(value)
  const [t0, t1] = [Math.min(...times), Math.max(...times)]
  const [v0, v1] = [Math.min(...values), Math.max(...values)]
  // a single day or a flat line sits in the middle instead of dividing by zero
  const x = (t: number) => (t1 === t0 ? W / 2 : PAD + ((t - t0) / (t1 - t0)) * (W - 2 * PAD))
  const y = (v: number) => (v1 === v0 ? H / 2 : H - PAD - ((v - v0) / (v1 - v0)) * (H - 2 * PAD))
  const xy = points.map((_, i) => [x(times[i]), y(values[i])] as const)

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Heaviest ${unit} per day, from ${showWeight(values[0])} to ${showWeight(values.at(-1)!)}, best ${showWeight(v1)}`}
      className="w-full text-primary"
    >
      <polyline
        points={xy.map((p) => p.join(',')).join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {xy.map(([cx, cy], i) => (
        <circle key={points[i].day} cx={cx} cy={cy} r={points[i].pr ? 4.5 : 3} fill={points[i].pr ? 'currentColor' : 'var(--card)'} stroke="currentColor" strokeWidth={2} />
      ))}
    </svg>
  )
}
