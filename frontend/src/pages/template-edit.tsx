import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { api, call } from '@/api/client'
import { keys, useTemplates } from '@/api/queries'
import type { components } from '@/api/schema'
import { Field } from '@/components/field'
import { PageHeader } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { Exercise } from '@/lib/logic'
import { ExercisePicker, NewExercise } from '@/pages/log'

type Template = components['schemas']['TemplateRead']

// /settings/templates/:id, under settings so its tab stays highlighted
export default function TemplateEdit() {
  const { id } = useParams()
  const { data, isPending } = useTemplates()
  const template = data?.find((t) => t.id === id)
  if (template) return <Editor key={template.id} template={template} />
  return (
    <main>
      <PageHeader title="Edit template" />
      {isPending ? (
        <div className="grid gap-5 px-4">
          <Skeleton className="h-[70px]" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      ) : (
        <p className="px-4 text-muted-foreground">
          This template doesn't exist anymore.{' '}
          <Link to="/settings" className="font-semibold text-primary underline-offset-4 hover:underline">
            Back to settings
          </Link>
        </p>
      )}
    </main>
  )
}

function Editor({ template }: { template: Template }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [name, setName] = useState(template.name)
  const [exercises, setExercises] = useState<Exercise[]>(template.exercises.map((te) => te.exercise))
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [creating, setCreating] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: () =>
      call(
        api.PUT('/templates/{template_id}', {
          params: { path: { template_id: template.id } },
          body: { name: name.trim(), exercise_ids: exercises.map((e) => e.id) },
        }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.templates })
      toast.success('Template saved')
      navigate('/settings')
    },
    onError: (err) => setError(err.message),
  })

  // swap with the neighbour above (-1) or below (+1)
  function move(i: number, by: -1 | 1) {
    const next = [...exercises]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    setExercises(next)
  }

  function add(ex: Exercise) {
    setExercises((list) => [...list, ex])
    setPicking(false)
  }

  return (
    <main>
      <PageHeader title="Edit template" />
      <form
        noValidate
        className="grid gap-5 px-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return setError('Enter a name')
          if (!exercises.length) return setError('Add at least one exercise')
          setError(null)
          mutation.mutate()
        }}
      >
        <Field id="template-name" label="Name">
          <Input id="template-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>

        <section aria-labelledby="template-exercises-heading" className="grid gap-3">
          <h2 id="template-exercises-heading" className="text-xl font-bold">
            Exercises
          </h2>
          {exercises.length > 0 && (
            <ol className="grid divide-y rounded-2xl border bg-card">
              {exercises.map((ex, i) => (
                <li key={`${ex.id}-${i}`} className="flex items-center gap-1 py-1 pr-1 pl-4">
                  <span className="w-6 font-mono text-sm text-muted-foreground">{i + 1}</span>
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-semibold">{ex.name}</span>
                    <span className="text-sm text-muted-foreground capitalize">{ex.muscle_group}</span>
                  </span>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Move ${ex.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${ex.name} down`}
                    disabled={i === exercises.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${ex.name}`}
                    onClick={() => setExercises((list) => list.filter((_, j) => j !== i))}
                  >
                    <X aria-hidden />
                  </Button>
                </li>
              ))}
            </ol>
          )}
          <Button type="button" variant="outline" className="h-14 border-dashed text-base" onClick={() => setPicking(true)}>
            <Plus aria-hidden /> Add exercise
          </Button>
        </section>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" size="lg" onClick={() => navigate('/settings')}>
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
      <ExercisePicker
        open={picking}
        onOpenChange={setPicking}
        onPick={add}
        onCreate={(n) => {
          setPicking(false)
          setCreating(n)
        }}
      />
      {creating !== null && <NewExercise name={creating} onClose={() => setCreating(null)} onCreated={add} />}
    </main>
  )
}
