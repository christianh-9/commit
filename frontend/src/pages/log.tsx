import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { BookmarkPlus, Play, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useFieldArray, useForm, type Control, type FieldErrors, type UseFormGetValues, type UseFormRegister } from 'react-hook-form'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { api, call } from '@/api/client'
import { keys, lastSetsQuery, useExercises, useMe, useTemplates, useToday, useWeightUnit, useWorkout } from '@/api/queries'
import type { components } from '@/api/schema'
import { Field } from '@/components/field'
import { PageHeader } from '@/components/layout'
import { RestTimer, restLength } from '@/components/rest-timer'
import { Button } from '@/components/ui/button'
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { showApiError } from '@/lib/forms'
import { clearDraft, loadDraft, saveDraft } from '@/lib/draft'
import { clock, showWeight, toFormEntries, workoutMinutes, type Exercise } from '@/lib/logic'

const optionalNumber = (schema: z.ZodNumber) =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? undefined : Number(v)))
    .pipe(schema.optional())

// per render: "today" depends on the account's timezone
const makeSchema = (today: string) =>
  z.object({
    performed_on: z.iso.date('Pick a date').refine((d) => d <= today, 'Date cannot be in the future'),
    duration_min: optionalNumber(z.number('Enter minutes').int('Whole minutes only').min(1).max(600)),
    notes: z.string().max(2000).transform((v) => v.trim() || undefined),
    entries: z
      .array(
        z.object({
          exercise_id: z.string(),
          name: z.string(),
          // last time's sets as gray placeholders, never saved
          hints: z.array(z.object({ reps: z.string(), weight: z.string() })).optional(),
          sets: z
            .array(
              z.object({
                reps: z.string().trim().min(1, 'Enter reps').transform(Number).pipe(z.number('Enter reps').int().min(1, 'At least 1').max(1000)),
                weight: optionalNumber(z.number('Enter a number').min(0).max(9999.99)),
              }),
            )
            .min(1),
        }),
      )
      .min(1, 'Add at least one exercise'),
  })
type FormIn = z.input<ReturnType<typeof makeSchema>>
type FormOut = z.output<ReturnType<typeof makeSchema>>

const emptySet = { reps: '', weight: '' }

type Workout = components['schemas']['WorkoutRead']
type Entry = FormIn['entries'][number]
type LastSet = components['schemas']['LastSet']

// one empty set per set last time with its numbers as hints, or one empty set
function hintedEntry(ex: { id: string; name: string }, last: LastSet[] = []): Entry {
  const hints = last.map((s) => ({ reps: String(s.reps), weight: s.weight == null ? '' : showWeight(s.weight) }))
  return { exercise_id: ex.id, name: ex.name, hints, sets: hints.length ? hints.map(() => emptySet) : [emptySet] }
}

// /log for a new workout, ?from=:id to repeat one, ?template=:id to start from a template, /workouts/:id/edit to change one
export default function Log() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const from = params.get('from')
  const template = params.get('template')
  // key: a fresh form per workout
  if (id) return <EditWorkout key={id} id={id} />
  if (from) return <RepeatWorkout key={from} id={from} />
  if (template) return <TemplateWorkout key={template} id={template} />
  return <NewWorkout />
}

function RepeatWorkout({ id }: { id: string }) {
  const { data, isPending } = useWorkout(id)
  // unknown workout gives a blank form
  return <NewWorkout start={data && toFormEntries(data.sets)} loading={isPending} />
}

function TemplateWorkout({ id }: { id: string }) {
  const { data, isPending } = useTemplates()
  const exercises = data?.find((t) => t.id === id)?.exercises.map((te) => te.exercise) ?? []
  // failed lookups just mean no hints
  const last = useQueries({ queries: exercises.map((ex) => ({ ...lastSetsQuery(ex.id), retry: false })) })
  const loading = isPending || last.some((q) => q.isPending)
  return <NewWorkout start={loading ? undefined : exercises.map((ex, i) => hintedEntry(ex, last[i].data))} loading={loading} />
}

// waits for the account so the default date uses its timezone
function NewWorkout({ start, loading = false }: { start?: Entry[]; loading?: boolean }) {
  const { data: me, isPending } = useMe()
  if (!isPending && !loading) return <WorkoutForm start={start?.length ? start : undefined} userId={me?.id} />
  return (
    <main>
      <PageHeader title="Log workout" />
      <div className="grid gap-5 px-4">
        <Skeleton className="h-[70px]" />
        <Skeleton className="h-14 rounded-lg" />
      </div>
    </main>
  )
}

function EditWorkout({ id }: { id: string }) {
  const { data, isPending, isError } = useWorkout(id)
  if (data) return <WorkoutForm workout={data} />
  return (
    <main>
      <PageHeader title="Edit workout" />
      {isPending ? (
        <div className="grid gap-5 px-4">
          <Skeleton className="h-[70px]" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      ) : (
        isError && (
          <p className="px-4 text-muted-foreground">
            This workout doesn't exist anymore.{' '}
            <Link to="/history" className="font-semibold text-primary underline-offset-4 hover:underline">
              Back to history
            </Link>
          </p>
        )
      )}
    </main>
  )
}

// start: entries to prefill. userId: new workouts only, saved as a draft
function WorkoutForm({ workout, start, userId }: { workout?: Workout; start?: Entry[]; userId?: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [picking, setPicking] = useState(false)
  // name typed in the picker that matched nothing
  const [creating, setCreating] = useState<string | null>(null)
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const today = useToday()
  const schema = useMemo(() => makeSchema(today), [today])
  // read once, an unfinished workout wins over a repeat
  const [draft] = useState(() => (userId ? loadDraft<FormIn>(userId) : null))
  const [startedAt, setStartedAt] = useState(draft?.startedAt ?? null)
  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    // onBlur so a newly added set isn't flagged as empty right away
    mode: 'onBlur',
    reValidateMode: 'onBlur',
    defaultValues: workout
      ? {
          performed_on: workout.performed_on,
          duration_min: workout.duration_min?.toString() ?? '',
          notes: workout.notes ?? '',
          entries: toFormEntries(workout.sets),
        }
      : (draft?.values ?? { performed_on: today, duration_min: '', notes: '', entries: start ?? [] }),
  })

  // autosave, but only after a change or start so opening the page leaves no draft
  useEffect(() => {
    if (!userId) return
    const unsubscribe = form.subscribe({ formState: { values: true }, callback: ({ values }) => saveDraft(userId, { startedAt, values }) })
    if (startedAt) saveDraft(userId, { startedAt, values: form.getValues() })
    return unsubscribe
  }, [form, userId, startedAt])
  const entries = useFieldArray({ control: form.control, name: 'entries' })
  const { errors } = form.formState

  const mutation = useMutation({
    mutationFn: ({ entries, ...rest }: FormOut) => {
      const body = {
        ...rest,
        // server numbers the sets in this order
        sets: entries.flatMap((e) => e.sets.map((s) => ({ exercise_id: e.exercise_id, reps: s.reps, weight: s.weight }))),
      }
      return workout
        ? call(api.PUT('/workouts/{workout_id}', { params: { path: { workout_id: workout.id } }, body }))
        : call(api.POST('/workouts', { body }))
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stats'] })
      queryClient.invalidateQueries({ queryKey: keys.workouts })
      if (userId) clearDraft(userId)
      toast.success(workout ? 'Workout updated' : 'Workout saved')
      navigate(workout ? '/history' : '/')
    },
    onError: (err) => showApiError(err, form.setError, ['performed_on', 'duration_min', 'notes']),
  })

  function discard() {
    if (!userId || !confirm('Discard this workout? What you logged so far will be lost.')) return
    clearDraft(userId)
    navigate('/')
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    // timed workouts fill in an empty duration
    if (startedAt && !form.getValues('duration_min').trim()) form.setValue('duration_min', String(workoutMinutes(startedAt, Date.now())))
    return form.handleSubmit((v) => mutation.mutate(v))(e)
  }

  async function addExercise(ex: Exercise) {
    const last = await queryClient.fetchQuery(lastSetsQuery(ex.id)).catch(() => [])
    entries.append(hintedEntry(ex, last))
    form.clearErrors('entries')
    setPicking(false)
  }

  return (
    <main>
      <PageHeader title={workout ? 'Edit workout' : 'Log workout'} />
      <form noValidate onSubmit={submit} className="grid gap-5 px-4">
        {userId && (
          <LiveBar
            startedAt={startedAt}
            onStart={() => {
              // timed workouts are today's
              form.setValue('performed_on', today)
              setStartedAt(Date.now())
            }}
            onDiscard={discard}
            // repeat was asked for but the draft was kept
            keptDraft={!!(draft && start)}
          />
        )}
        <Field id="performed_on" label="Date" error={errors.performed_on?.message} hint={startedAt ? 'Timed workouts are logged for the day you start them' : undefined}>
          <Input id="performed_on" type="date" max={today} readOnly={!!startedAt} aria-invalid={!!errors.performed_on} aria-describedby="performed_on-error" {...form.register('performed_on')} />
        </Field>

        <section aria-labelledby="exercises-heading" className="grid gap-3">
          <h2 id="exercises-heading" className="text-xl font-bold">
            Exercises
          </h2>
          {entries.fields.map((entry, i) => (
            <ExerciseBlock
              key={entry.id}
              index={i}
              name={entry.name}
              hints={entry.hints}
              control={form.control}
              register={form.register}
              getValues={form.getValues}
              errors={errors}
              onRemove={() => entries.remove(i)}
              onSetAdded={() => setRestEndsAt(Date.now() + restLength() * 1000)}
            />
          ))}
          <Button type="button" variant="outline" className="h-14 border-dashed text-base" onClick={() => setPicking(true)}>
            <Plus aria-hidden /> Add exercise
          </Button>
          {entries.fields.length > 0 && (
            <Button type="button" variant="ghost" className="justify-self-start text-primary" onClick={() => setSavingTemplate(true)}>
              <BookmarkPlus aria-hidden /> Save as template
            </Button>
          )}
          {errors.entries?.root?.message || errors.entries?.message ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.entries?.root?.message ?? errors.entries?.message}
            </p>
          ) : null}
        </section>

        <Field
          id="duration_min"
          label="Duration in minutes (optional)"
          error={errors.duration_min?.message}
          hint={startedAt ? 'Leave empty to use the timer, up to 3 hours' : undefined}
        >
          <Input id="duration_min" inputMode="numeric" aria-invalid={!!errors.duration_min} aria-describedby="duration_min-error" {...form.register('duration_min')} />
        </Field>
        <Field id="notes" label="Notes (optional)" error={errors.notes?.message}>
          <Textarea id="notes" rows={3} aria-invalid={!!errors.notes} aria-describedby="notes-error" {...form.register('notes')} />
        </Field>

        <Button type="submit" size="lg" disabled={mutation.isPending}>
          {mutation.isPending ? 'Saving…' : workout ? 'Save changes' : startedAt ? 'Finish workout' : 'Save workout'}
        </Button>
      </form>
      {restEndsAt && <RestTimer key={restEndsAt} endsAt={restEndsAt} onChange={setRestEndsAt} />}
      <ExercisePicker
        open={picking}
        onOpenChange={setPicking}
        onPick={addExercise}
        onCreate={(name) => {
          setPicking(false)
          setCreating(name)
        }}
      />
      {savingTemplate && <SaveTemplate exerciseIds={form.getValues('entries').map((e) => e.exercise_id)} onClose={() => setSavingTemplate(false)} />}
      {creating !== null && <NewExercise name={creating} onClose={() => setCreating(null)} onCreated={addExercise} />}
    </main>
  )
}

function ExerciseBlock({
  index,
  name,
  control,
  register,
  getValues,
  errors,
  onRemove,
  onSetAdded,
  hints = [],
}: {
  index: number
  name: string
  hints?: { reps: string; weight: string }[]
  control: Control<FormIn, unknown, FormOut>
  register: UseFormRegister<FormIn>
  getValues: UseFormGetValues<FormIn>
  errors: FieldErrors<FormIn>
  onRemove: () => void
  onSetAdded: () => void
}) {
  const sets = useFieldArray({ control, name: `entries.${index}.sets` })
  const unit = useWeightUnit()
  const setErrors = errors.entries?.[index]?.sets
  return (
    <div className="rounded-2xl border bg-card">
      <div className="flex items-center justify-between gap-2 py-1 pr-1 pl-4">
        <h3 className="truncate text-lg font-bold">{name}</h3>
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${name}`} onClick={onRemove}>
          <Trash2 aria-hidden />
        </Button>
      </div>
      <ol className="grid gap-2 px-4 pb-3">
        <li aria-hidden className="grid grid-cols-[2.5rem_1fr_1fr_2.75rem] gap-2 text-xs font-semibold text-muted-foreground">
          <span>Set</span>
          <span>Reps</span>
          <span>Weight ({unit})</span>
        </li>
        {sets.fields.map((s, j) => {
          const err = setErrors?.[j]
          const id = `entries-${index}-sets-${j}`
          return (
            <li key={s.id} className="grid gap-1">
              <div className="grid grid-cols-[2.5rem_1fr_1fr_2.75rem] items-center gap-2">
                <span className="font-mono text-sm text-muted-foreground">{j + 1}</span>
                <Input
                  id={`${id}-reps`}
                  inputMode="numeric"
                  placeholder={hints[j]?.reps}
                  aria-label={`Set ${j + 1} reps`}
                  aria-invalid={!!err?.reps}
                  className="font-mono"
                  {...register(`entries.${index}.sets.${j}.reps`)}
                />
                <Input
                  id={`${id}-weight`}
                  inputMode="decimal"
                  placeholder={hints[j]?.weight || '—'}
                  aria-label={`Set ${j + 1} weight in ${unit} (optional)`}
                  aria-invalid={!!err?.weight}
                  className="font-mono"
                  {...register(`entries.${index}.sets.${j}.weight`)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove set ${j + 1}`}
                  disabled={sets.fields.length === 1}
                  onClick={() => sets.remove(j)}
                >
                  <X aria-hidden />
                </Button>
              </div>
              {(err?.reps || err?.weight) && (
                <p role="alert" className="pl-12 text-sm text-destructive">
                  {err.reps?.message ?? err.weight?.message}
                </p>
              )}
            </li>
          )
        })}
      </ol>
      <Button
        type="button"
        variant="ghost"
        className="h-12 w-full rounded-t-none border-t text-primary"
        // copy the previous set
        onClick={() => {
          const last = getValues(`entries.${index}.sets`).at(-1)
          sets.append(last ? { ...last } : emptySet)
          // starts the rest timer
          onSetAdded()
        }}
      >
        <Plus aria-hidden /> Add set
      </Button>
    </div>
  )
}

export function ExercisePicker({
  open,
  onOpenChange,
  onPick,
  onCreate,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  onPick: (e: Exercise) => void
  onCreate: (name: string) => void
}) {
  const { data, isPending } = useExercises()
  const [search, setSearch] = useState('')
  const groups: Record<string, Exercise[]> = {}
  for (const e of data ?? []) (groups[e.muscle_group] ??= []).push(e)
  const name = search.trim()
  // offered unless the exact name exists
  const canAdd = !!name && !isPending && !data?.some((e) => e.name.toLowerCase() === name.toLowerCase())
  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setSearch('')
        onOpenChange(o)
      }}
      title="Add exercise" description="Search exercises by name or muscle group" className="top-4">
      {/* cmdk's fuzzy match is too loose */}
      <Command filter={(value, search) => (value.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0)}>
      <CommandInput placeholder="Search exercises" value={search} onValueChange={setSearch} />
      <CommandList className="max-h-[min(70dvh,32rem)]">
        <CommandEmpty>{isPending ? 'Loading exercises…' : 'No exercise matches that search.'}</CommandEmpty>
        {Object.entries(groups).map(([group, list]) => (
          <CommandGroup key={group} heading={group} className="capitalize">
            {list.map((e) => (
              <CommandItem key={e.id} value={`${e.name} ${group}`} onSelect={() => onPick(e)} className="min-h-12 text-base">
                {e.name}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        {canAdd && (
          <CommandGroup heading="Not in the list?">
            {/* key remounts it per search, cmdk ignores a changed value otherwise */}
            <CommandItem
              key={name}
              value={`${name} add new exercise`}
              onSelect={() => {
                setSearch('')
                onCreate(name)
              }}
              className="min-h-12 text-base font-semibold text-primary"
            >
              <Plus aria-hidden /> Add “{name}”
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
      </Command>
    </CommandDialog>
  )
}

const MUSCLE_GROUPS = ['arms', 'back', 'chest', 'core', 'legs', 'shoulders'] as const

export function NewExercise({ name, onClose, onCreated }: { name: string; onClose: () => void; onCreated: (e: Exercise) => void }) {
  const queryClient = useQueryClient()
  const [value, setValue] = useState(name)
  const [group, setGroup] = useState<(typeof MUSCLE_GROUPS)[number] | ''>('')
  const [error, setError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: () => call(api.POST('/exercises', { body: { name: value.trim(), muscle_group: group as (typeof MUSCLE_GROUPS)[number] } })),
    onSuccess: (exercise) => {
      queryClient.invalidateQueries({ queryKey: keys.exercises })
      onCreated(exercise)
      onClose()
    },
    // 409 means the name is taken, shown under the field
    onError: (err) => setError(err.message),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New exercise</DialogTitle>
          <DialogDescription>Only you see exercises you add.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!value.trim()) return setError('Enter a name')
            if (!group) return setError('Pick a muscle group')
            setError(null)
            mutation.mutate()
          }}
        >
          <Field id="new-exercise-name" label="Name">
            <Input id="new-exercise-name" maxLength={100} value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <Field id="new-exercise-group" label="Muscle group">
            <select
              id="new-exercise-group"
              value={group}
              onChange={(e) => setGroup(e.target.value as (typeof MUSCLE_GROUPS)[number])}
              className="h-11 w-full rounded-lg border border-input bg-card px-3 text-base capitalize outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            >
              <option value="" disabled>
                Choose one
              </option>
              {MUSCLE_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Adding…' : 'Add exercise'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function SaveTemplate({ exerciseIds, onClose }: { exerciseIds: string[]; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: () => call(api.POST('/templates', { body: { name: name.trim(), exercise_ids: exerciseIds } })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.templates })
      toast.success('Template saved')
      onClose()
    },
    onError: (err) => setError(err.message),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save as template</DialogTitle>
          <DialogDescription>Saves these exercises in this order. Start from it on the home screen.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return setError('Enter a name')
            setError(null)
            mutation.mutate()
          }}
        >
          <Field id="template-name" label="Name" error={error ?? undefined}>
            <Input
              id="template-name"
              autoFocus
              maxLength={100}
              placeholder="Leg day"
              value={name}
              aria-invalid={!!error}
              aria-describedby="template-name-error"
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Saving…' : 'Save template'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function LiveBar({
  startedAt,
  onStart,
  onDiscard,
  keptDraft,
}: {
  startedAt: number | null
  onStart: () => void
  onDiscard: () => void
  keptDraft: boolean
}) {
  return (
    <section aria-label="Workout timer" className="grid gap-2 rounded-2xl border bg-card p-3">
      {keptDraft && <p className="px-1 text-sm text-muted-foreground">You have a workout in progress. Save or discard it to repeat another.</p>}
      <div className="flex items-center gap-2">
        {startedAt ? (
          <p className="flex flex-1 items-baseline gap-2 pl-1">
            <span className="text-sm text-muted-foreground">In progress</span>
            <Elapsed since={startedAt} />
          </p>
        ) : (
          <p className="flex-1 pl-1 text-sm text-muted-foreground">Time this workout. Duration fills in when you save.</p>
        )}
        {!startedAt && (
          <Button type="button" variant="outline" onClick={onStart}>
            <Play aria-hidden /> Start
          </Button>
        )}
        <Button type="button" variant="ghost" className="text-destructive" onClick={onDiscard}>
          Discard
        </Button>
      </div>
    </section>
  )
}

// counts from a fixed start so it survives a lock or reload
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="font-mono text-2xl font-bold tabular-nums">{clock(Math.max(0, Math.floor((now - since) / 1000)))}</span>
}
