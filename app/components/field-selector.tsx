import { Link } from "react-router"
import { detailKey, DETAIL_NAMES } from "~/lib/field-selection"
import { DETAIL_LABELS } from "~/lib/labels"
import { cn } from "~/lib/utils"

export type FieldChoice = { mode: "all" | "only"; picked: string[] }

/**
 * "Fields to include" for a webhook or an email: all fields, or only the ticked ones. Offered while the
 * form has fields and enforces them. Submits `fields_mode` and `fields` (a JSON list) with its form.
 */
export function FieldSelector({
  formId,
  fieldNames,
  enforced,
  value,
  onChange,
  error,
  noun,
  showTime = false,
}: {
  formId: string
  fieldNames: string[]
  enforced: boolean
  value: FieldChoice
  onChange: (next: FieldChoice) => void
  error?: string
  noun: string
  /** Email only: the webhook always carries created_at. */
  showTime?: boolean
}) {
  if (!enforced || fieldNames.length === 0) {
    return (
      <div className="grid max-w-2xl gap-1">
        <p className="text-sm font-medium">Fields to include</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Enforce your fields to choose which ones are sent. Until then every field goes into the {noun}. Set them up on the{" "}
          <Link to={`/forms/${formId}/fields`} className="underline underline-offset-4">
            Fields tab
          </Link>
          .
        </p>
      </div>
    )
  }

  const toggle = (name: string) => onChange({ mode: "only", picked: value.picked.includes(name) ? value.picked.filter((n) => n !== name) : [...value.picked, name] })

  return (
    <fieldset className="grid max-w-2xl gap-3">
      <legend className="mb-2 text-sm font-medium">Fields to include</legend>
      <input type="hidden" name="fields_mode" value={value.mode} />
      <input type="hidden" name="fields" value={JSON.stringify(value.picked)} />
      {(
        [
          ["all", "All fields", `Everything the visitor sent goes into the ${noun}.`],
          ["only", "Only these", `Leave out the fields and details you do not tick. The pull API, exports and dashboard still show everything.`],
        ] as const
      ).map(([mode, title, hint]) => (
        <label key={mode} className="flex items-start gap-3">
          <input type="radio" name="fields_choice" className="mt-0.5 size-4 accent-primary" checked={value.mode === mode} onChange={() => onChange(mode === "all" ? { mode, picked: [] } : { ...value, mode })} />
          <span className="grid gap-0.5">
            <span className="text-sm font-medium">{title}</span>
            <span className="text-xs leading-relaxed text-muted-foreground">{hint}</span>
          </span>
        </label>
      ))}
      <div className={cn("ml-7 grid gap-2", value.mode === "all" && "opacity-50")}>
        {fieldNames.map((name) => (
          <label key={name} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={value.mode === "only" && value.picked.includes(name)} onChange={() => toggle(name)} />
            <span className="font-mono text-xs">{name}</span>
          </label>
        ))}
        <p className="mt-2 text-xs font-medium text-muted-foreground">Details</p>
        {DETAIL_NAMES.filter((n) => showTime || n !== "time").map((n) => (
          <label key={n} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={value.mode === "only" && value.picked.includes(detailKey(n))} onChange={() => toggle(detailKey(n))} />
            <span>{DETAIL_LABELS[n]}</span>
          </label>
        ))}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  )
}

/** The saved selection as the draft state: a stored selection means "Only these". */
export function choiceFrom(selection: string[] | null): FieldChoice {
  return selection && selection.length > 0 ? { mode: "only", picked: selection } : { mode: "all", picked: [] }
}
