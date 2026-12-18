import { useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { isoDate, PRESETS, type Period } from "~/lib/period"

/** Chooses the analytics period: a preset, all time, or a custom range of dates (UTC). */
export function PeriodPicker({ period }: { period: Period }) {
  const navigate = useNavigate()
  const [custom, setCustom] = useState(period.key === "custom")
  const [from, setFrom] = useState(isoDate(period.from))
  const [to, setTo] = useState(isoDate(period.to))
  const today = isoDate(Date.now())

  useEffect(() => {
    setCustom(period.key === "custom")
    setFrom(isoDate(period.from))
    setTo(isoDate(period.to))
  }, [period.key, period.from, period.to])

  const go = (query: string) => navigate(`?${query}`, { preventScrollReset: true })

  return (
    <div className="flex flex-wrap items-center gap-2">
      <NativeSelect
        aria-label="Period"
        wrapperClassName="w-44"
        value={custom ? "custom" : period.key}
        onChange={(e) => {
          if (e.target.value === "custom") setCustom(true)
          else {
            setCustom(false)
            go(`range=${e.target.value}`)
          }
        }}
      >
        {PRESETS.map((p) => (
          <option key={p.key} value={p.key}>
            {p.label}
          </option>
        ))}
        <option value="all">All time</option>
        <option value="custom">Custom range…</option>
      </NativeSelect>
      {custom && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (from && to) go(`from=${from}&to=${to}`)
          }}
        >
          <Input type="date" aria-label="From" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className="w-40" required />
          <span className="text-sm text-muted-foreground">to</span>
          <Input type="date" aria-label="To" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="w-40" required />
          <Button type="submit" variant="outline">
            Apply
          </Button>
        </form>
      )}
    </div>
  )
}
