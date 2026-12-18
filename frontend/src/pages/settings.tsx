import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogOut, Monitor, Moon, Pencil, Sun, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { api, call, token } from '@/api/client'
import { keys, useExercises, useMe, useTemplates } from '@/api/queries'
import { DaysPicker, Field, TimezoneSelect } from '@/components/field'
import { PageHeader } from '@/components/layout'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { showApiError } from '@/lib/forms'
import type { components } from '@/api/schema'
import type { Exercise } from '@/lib/logic'
import { useTheme, type Preference } from '@/lib/theme'

const schema = z.object({
  display_name: z.string().trim().min(1, 'Enter a name').max(50),
  target_days_per_week: z.number().int().min(1).max(7),
  timezone: z.string().min(1, 'Enter a timezone'),
})
type Values = z.infer<typeof schema>

export default function Settings() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const me = useMe()
  const form = useForm<Values>({ resolver: zodResolver(schema) })
  const timezone = useWatch({ control: form.control, name: 'timezone' })
  const { errors, isDirty } = form.formState

  useEffect(() => {
    if (me.data) form.reset({ display_name: me.data.display_name, target_days_per_week: me.data.target_days_per_week, timezone: me.data.timezone })
  }, [me.data, form])

  const mutation = useMutation({
    mutationFn: (body: Values) => call(api.PATCH('/users/me', { body })),
    onSuccess: (user) => {
      queryClient.setQueryData(keys.me, user)
      // target and timezone both affect the streak
      queryClient.invalidateQueries({ queryKey: ['stats'] })
      toast.success('Settings saved')
    },
    onError: (err) => showApiError(err, form.setError, ['display_name', 'target_days_per_week', 'timezone']),
  })

  function logout() {
    token.clear()
    queryClient.clear()
    navigate('/login', { replace: true })
  }

  return (
    <main>
      <PageHeader title="Settings" />
      <div className="grid gap-8 px-4">
        {me.data ? (
          <form noValidate onSubmit={form.handleSubmit((v) => mutation.mutate(v))} className="grid gap-5">
            <p className="text-sm text-muted-foreground">
              Signed in as <span className="font-semibold text-foreground">{me.data.email}</span>
            </p>
            <Field id="display_name" label="Name" error={errors.display_name?.message}>
              <Input id="display_name" autoComplete="nickname" aria-invalid={!!errors.display_name} aria-describedby="display_name-error" {...form.register('display_name')} />
            </Field>
            <Field id="target_days_per_week" label="Days per week you want to train" error={errors.target_days_per_week?.message}>
              <Controller
                control={form.control}
                name="target_days_per_week"
                render={({ field }) => <DaysPicker id="target_days_per_week" value={field.value} onChange={field.onChange} />}
              />
            </Field>
            <Field id="timezone" label="Timezone" error={errors.timezone?.message} hint="Used to decide which day a workout counts for">
              <TimezoneSelect
                id="timezone"
                current={timezone}
                aria-invalid={!!errors.timezone}
                aria-describedby="timezone-error"
                {...form.register('timezone')}
              />
            </Field>
            <Button type="submit" size="lg" disabled={!isDirty || mutation.isPending}>
              {mutation.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </form>
        ) : (
          <div className="grid gap-5">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-[70px]" />
            <Skeleton className="h-[78px]" />
            <Skeleton className="h-[70px]" />
          </div>
        )}
        <YourExercises />
        <YourTemplates />
        <Units />
        <Appearance />
        <Button variant="outline" size="lg" className="text-destructive" onClick={logout}>
          <LogOut aria-hidden /> Log out
        </Button>
        <DeleteAccount />
      </div>
    </main>
  )
}

function DeleteAccount() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [confirmText, setConfirmText] = useState('')
  const mutation = useMutation({
    mutationFn: () => call(api.DELETE('/users/me')),
    onSuccess: () => {
      token.clear()
      queryClient.clear()
      navigate('/', { replace: true })
      toast.success('Your account was deleted')
    },
    onError: (err) => toast.error(err.message),
  })

  return (
    <section aria-labelledby="delete-heading" className="grid gap-3 border-t pt-6">
      <h2 id="delete-heading" className="text-xl font-bold">
        Delete account
      </h2>
      <p className="text-sm text-muted-foreground">
        Permanently deletes your account and every workout you've logged. This can't be undone.
      </p>
      <AlertDialog onOpenChange={(open) => !open && setConfirmText('')}>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" size="lg" className="justify-self-start">
            <Trash2 aria-hidden /> Delete account
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              Your account, workouts and streak will be deleted for good. Type <b>delete</b> to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            aria-label="Type delete to confirm"
            autoComplete="off"
            autoCapitalize="none"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my account</AlertDialogCancel>
            {/* a plain button, so the dialog stays open while the request runs */}
            <Button
              variant="destructive"
              disabled={confirmText.trim().toLowerCase() !== 'delete' || mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {mutation.isPending ? 'Deleting…' : 'Delete account'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

const themes: { value: Preference; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
]

const UNITS = [
  { value: 'lb', label: 'Pounds (lb)' },
  { value: 'kg', label: 'Kilograms (kg)' },
] as const

function Units() {
  const queryClient = useQueryClient()
  const { data: me } = useMe()
  const mutation = useMutation({
    mutationFn: (weight_unit: 'lb' | 'kg') => call(api.PATCH('/users/me', { body: { weight_unit } })),
    onSuccess: (user) => {
      queryClient.setQueryData(keys.me, user)
      // every logged weight was converted
      for (const queryKey of [keys.workouts, ['stats']]) queryClient.invalidateQueries({ queryKey })
      toast.success(`Weights are now in ${user.weight_unit}`)
    },
    onError: (err) => toast.error(err.message),
  })
  if (!me) return null

  function choose(unit: 'lb' | 'kg') {
    if (unit === me?.weight_unit) return
    const example = unit === 'kg' ? '225 lb becomes 102.06 kg' : '100 kg becomes 220.46 lb'
    if (confirm(`Switch to ${unit}? Every weight you've logged is converted, so ${example}.`)) mutation.mutate(unit)
  }

  return (
    <section aria-labelledby="units-heading" className="grid gap-3">
      <h2 id="units-heading" className="text-sm font-semibold">
        Weight unit
      </h2>
      <div role="radiogroup" aria-labelledby="units-heading" className="grid grid-cols-2 gap-1.5">
        {UNITS.map(({ value, label }) => (
          <label key={value}>
            <input
              type="radio"
              name="weight-unit"
              value={value}
              checked={me.weight_unit === value}
              disabled={mutation.isPending}
              onChange={() => choose(value)}
              className="peer sr-only"
            />
            <span className="flex h-12 cursor-pointer items-center justify-center rounded-lg border border-input bg-card text-sm font-semibold transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-disabled:opacity-60">
              {label}
            </span>
          </label>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">Switching converts the weights you've already logged.</p>
    </section>
  )
}

function Appearance() {
  const { preference, setPreference } = useTheme()
  return (
    <section aria-labelledby="appearance-heading" className="grid gap-3">
      <h2 id="appearance-heading" className="text-sm font-semibold">
        Appearance
      </h2>
      <div role="radiogroup" aria-labelledby="appearance-heading" className="grid grid-cols-3 gap-1.5">
        {themes.map(({ value, label, icon: Icon }) => (
          <label key={value}>
            <input
              type="radio"
              name="theme"
              value={value}
              checked={preference === value}
              onChange={() => setPreference(value)}
              className="peer sr-only"
            />
            <span className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border border-input bg-card text-sm font-semibold transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50">
              <Icon className="size-4" aria-hidden />
              {label}
            </span>
          </label>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">System matches your phone or computer. Saved on this device.</p>
    </section>
  )
}

function YourExercises() {
  const { data } = useExercises()
  const mine = data?.filter((e) => e.user_id != null) ?? []
  return (
    <section aria-labelledby="exercises-heading" className="grid gap-3">
      <h2 id="exercises-heading" className="text-sm font-semibold">
        Your exercises
      </h2>
      {mine.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          When an exercise isn't in the list, add it while logging a workout. It shows up here so you can rename or delete it.
        </p>
      ) : (
        <ul className="grid divide-y rounded-2xl border bg-card">
          {mine.map((e) => (
            <ExerciseRow key={e.id} exercise={e} />
          ))}
        </ul>
      )}
    </section>
  )
}

function ExerciseRow({ exercise }: { exercise: Exercise }) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => call(api.DELETE('/exercises/{exercise_id}', { params: { path: { exercise_id: exercise.id } } })),
    onSuccess: () => {
      // it also leaves your templates
      for (const queryKey of [keys.exercises, keys.templates]) queryClient.invalidateQueries({ queryKey })
      toast.success('Exercise deleted')
    },
    onError: (err) => toast.error(err.message),
  })
  return (
    <NameRow
      id={`rename-${exercise.id}`}
      name={exercise.name}
      detail={<span className="capitalize">{exercise.muscle_group}</span>}
      rename={(name) => call(api.PATCH('/exercises/{exercise_id}', { params: { path: { exercise_id: exercise.id } }, body: { name } }))}
      onRenamed={() => {
        // past workouts, progress and templates show the name too
        for (const queryKey of [keys.exercises, keys.workouts, keys.templates, ['stats']]) queryClient.invalidateQueries({ queryKey })
        toast.success('Exercise renamed')
      }}
      actions={
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-destructive"
          aria-label={`Delete ${exercise.name}`}
          disabled={remove.isPending}
          onClick={() =>
            confirm(`Delete "${exercise.name}"? Workouts you've logged with it keep it, and you can add it again later.`) && remove.mutate()
          }
        >
          <Trash2 aria-hidden />
        </Button>
      }
    />
  )
}

type Template = components['schemas']['TemplateRead']

function YourTemplates() {
  const { data } = useTemplates()
  return (
    <section aria-labelledby="templates-heading" className="grid gap-3">
      <h2 id="templates-heading" className="text-sm font-semibold">
        Your templates
      </h2>
      {!data?.length ? (
        <p className="text-sm text-muted-foreground">Save a workout's exercises as a template from the log page, then start from it on the home screen.</p>
      ) : (
        <ul className="grid divide-y rounded-2xl border bg-card">
          {data.map((t) => (
            <TemplateRow key={t.id} template={t} />
          ))}
        </ul>
      )}
    </section>
  )
}

function TemplateRow({ template }: { template: Template }) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: () => call(api.DELETE('/templates/{template_id}', { params: { path: { template_id: template.id } } })),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.templates })
      toast.success('Template deleted')
    },
    onError: (err) => toast.error(err.message),
  })
  return (
    <li className="flex items-center gap-1 py-1 pr-1 pl-4">
      <span className="grid min-w-0 flex-1">
        <span className="truncate font-semibold">{template.name}</span>
        <span className="truncate text-sm text-muted-foreground">{template.exercises.map((te) => te.exercise.name).join(', ')}</span>
      </span>
      <Button asChild variant="ghost" size="icon">
        <Link to={`/settings/templates/${template.id}`} aria-label={`Edit ${template.name}`}>
          <Pencil aria-hidden />
        </Link>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-destructive"
        aria-label={`Delete ${template.name}`}
        disabled={remove.isPending}
        onClick={() => confirm(`Delete the template "${template.name}"? Your workouts aren't affected.`) && remove.mutate()}
      >
        <Trash2 aria-hidden />
      </Button>
    </li>
  )
}

// a list row whose name can be edited in place
function NameRow({
  id,
  name: current,
  detail,
  rename,
  onRenamed,
  actions,
}: {
  id: string
  name: string
  detail: ReactNode
  rename: (name: string) => Promise<unknown>
  onRenamed: () => void
  actions?: ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(current)
  const [error, setError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: () => rename(name.trim()),
    onSuccess: () => {
      setEditing(false)
      onRenamed()
    },
    onError: (err) => setError(err.message),
  })

  if (!editing)
    return (
      <li className="flex items-center gap-1 py-1 pr-1 pl-4">
        <span className="grid min-w-0 flex-1">
          <span className="truncate font-semibold">{current}</span>
          <span className="truncate text-sm text-muted-foreground">{detail}</span>
        </span>
        <Button type="button" variant="ghost" size="icon" aria-label={`Rename ${current}`} onClick={() => setEditing(true)}>
          <Pencil aria-hidden />
        </Button>
        {actions}
      </li>
    )

  return (
    <li className="p-3">
      <form
        noValidate
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return setError('Enter a name')
          setError(null)
          mutation.mutate()
        }}
      >
        <Field id={id} label={`Rename ${current}`} error={error ?? undefined}>
          <Input id={id} autoFocus maxLength={100} value={name} aria-invalid={!!error} aria-describedby={`${id}-error`} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setName(current)
              setError(null)
              setEditing(false)
            }}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </li>
  )
}
