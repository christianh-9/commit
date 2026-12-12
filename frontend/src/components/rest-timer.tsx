import { Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { clock, secondsLeft } from '@/lib/logic'

const PRESETS = [60, 90, 120, 180]
const KEY = 'rest-seconds'

export const restLength = () => Number(localStorage.getItem(KEY)) || 90

// render with key={endsAt} so each start gets a fresh countdown
export function RestTimer({ endsAt, onChange }: { endsAt: number; onChange: (endsAt: number | null) => void }) {
  const [now, setNow] = useState(() => Date.now())
  const left = secondsLeft(endsAt, now)
  const done = left === 0
  const length = restLength()

  useEffect(() => {
    if (done) return
    // a short tick so the display catches up quickly after the screen wakes
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [done])

  useEffect(() => {
    // android only, ios ignores vibration from websites
    if (done) navigator.vibrate?.([200, 100, 200])
  }, [done])

  function restart(seconds: number) {
    localStorage.setItem(KEY, String(seconds))
    onChange(Date.now() + seconds * 1000)
  }

  return (
    <section
      aria-label="Rest timer"
      className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mx-4 mt-5 grid gap-2 rounded-2xl border bg-card p-3 shadow-lg"
    >
      <div className="flex items-center gap-2">
        <p className="flex flex-1 items-baseline gap-2 pl-1">
          {/* only the finish is announced, not every tick */}
          <span role="status" className={done ? 'text-lg font-semibold text-primary' : 'text-sm text-muted-foreground'}>
            {done ? 'Rest over' : 'Rest'}
          </span>
          {!done && <span className="font-mono text-2xl font-bold tabular-nums">{clock(left)}</span>}
        </p>
        {!done && (
          <Button type="button" variant="outline" onClick={() => onChange(endsAt + 30_000)}>
            <Plus aria-hidden /> 30s
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon" aria-label="Dismiss rest timer" onClick={() => onChange(null)}>
          <X aria-hidden />
        </Button>
      </div>
      <div role="group" aria-label="Rest length" className="grid grid-cols-4 gap-2">
        {PRESETS.map((s) => (
          <Button
            key={s}
            type="button"
            variant={s === length ? 'secondary' : 'ghost'}
            aria-pressed={s === length}
            className="font-mono"
            onClick={() => restart(s)}
          >
            {clock(s)}
          </Button>
        ))}
      </div>
    </section>
  )
}
