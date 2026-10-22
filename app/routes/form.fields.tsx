import { useEffect, useMemo, useState } from "react"
import { useFetcher, useLoaderData } from "react-router"
import { ArrowDown, ArrowUp, BarChart3, ChevronDown, ChevronRight, ListChecks, Plus, Sparkles, Trash2 } from "lucide-react"
import type { Route } from "./+types/form.fields"
import { Page } from "~/components/page-header"
import { Field, SwitchRow } from "~/components/field"
import { SaveBar } from "~/components/save-bar"
import { FieldInsightsSheet } from "~/components/field-insights-sheet"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { Switch } from "~/components/ui/switch"
import { Textarea } from "~/components/ui/textarea"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { FIELD_TYPE_LABELS, FIELD_TYPES, inferFields, sanitizeFieldDefs, validateSubmission, type FieldDef, type FieldType, type UnknownFieldsMode } from "~/lib/schema"
import { failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { updateSchema } from "~/server/forms.server"
import { recentData } from "~/server/submissions.server"

export const meta: Route.MetaFunction = () => [{ title: "Fields | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  return { formId: form.id, fields: form.fields, unknownFields: form.unknown_fields, enforced: form.schema_enforced, samples: await recentData(env, form.id, 50) }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const input = await formInput(request)
  let raw: unknown
  try {
    raw = JSON.parse(input.fields ?? "[]")
  } catch {
    return failed("The field list could not be read. Reload the page and try again.")
  }
  const result = sanitizeFieldDefs(raw)
  if (!result.fields) return failed(result.error)
  const mode = input.unknown_fields as UnknownFieldsMode
  if (!["reject", "strip", "keep"].includes(mode)) return failed("Choose what happens to unknown fields.")
  const enforced = input.schema_enforced === "true"
  if (enforced && result.fields.length === 0) return failed("Add at least one field before enforcing the schema.")
  await updateSchema(env, form.id, result.fields, mode, enforced)
  return ok(enforced ? "Fields saved. Submissions that break them are now rejected." : "Fields saved")
}

type Draft = FieldDef & { key: string; optionsText: string }

let counter = 0
const toDraft = (f: FieldDef): Draft => ({ ...f, key: `f${counter++}`, optionsText: (f.options ?? []).join("\n") })
const fromDraft = ({ key: _k, optionsText, ...f }: Draft): FieldDef => {
  const out: FieldDef = { ...f }
  if (f.type === "select") out.options = optionsText.split("\n").map((o) => o.trim()).filter(Boolean)
  else {
    delete out.options
    delete out.multiple
  }
  for (const k of ["label", "message", "pattern"] as const) if (!out[k]) delete out[k]
  if (out.min === undefined) delete out.min
  if (out.max === undefined) delete out.max
  return out
}

const UNKNOWN_HELP: Record<UnknownFieldsMode, string> = {
  reject: "The whole submission is rejected if it contains a field that is not listed. Strictest, best against junk.",
  strip: "The submission is accepted, and fields that are not listed are dropped before it is stored.",
  keep: "The submission is accepted and stored with every field. Only the listed fields are checked.",
}

function FieldRow({
  draft,
  index,
  count,
  open,
  onToggle,
  onChange,
  onMove,
  onRemove,
  onInspect,
}: {
  draft: Draft
  index: number
  count: number
  open: boolean
  onToggle: () => void
  onChange: (patch: Partial<Draft>) => void
  onMove: (dir: -1 | 1) => void
  onRemove: () => void
  onInspect: () => void
}) {
  const textLike = ["text", "textarea", "email", "url", "phone"].includes(draft.type)
  const numeric = draft.type === "number" || draft.type === "integer"
  const num = (v: string) => (v === "" ? undefined : Number(v))
  const rules = [draft.min !== undefined && "min", draft.max !== undefined && "max", draft.pattern && "pattern", draft.message && "message"].filter(Boolean).length

  return (
    <div className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 p-2 sm:flex-nowrap">
        <Button type="button" variant="ghost" size="icon-sm" onClick={onToggle} aria-label={open ? "Hide rules" : "Show rules"} aria-expanded={open}>
          {open ? <ChevronDown /> : <ChevronRight />}
        </Button>
        <Input value={draft.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="field_name" className="h-8 min-w-32 flex-1 font-mono text-sm" aria-label="Field name" />
        <NativeSelect value={draft.type} onChange={(e) => onChange({ type: e.target.value as FieldType })} aria-label="Field type" className="h-8" wrapperClassName="w-36 shrink-0">
          {FIELD_TYPES.map((t) => (
            <option key={t} value={t}>
              {FIELD_TYPE_LABELS[t]}
            </option>
          ))}
        </NativeSelect>
        <label className="flex items-center gap-2 px-1 text-sm whitespace-nowrap">
          <Switch checked={draft.required} onCheckedChange={(v) => onChange({ required: v })} />
          Required
        </label>
        <span className="hidden w-16 shrink-0 sm:block">{rules > 0 && !open && <Badge variant="secondary">{rules} rule{rules === 1 ? "" : "s"}</Badge>}</span>
        <div className="ml-auto flex items-center">
          <Button type="button" variant="ghost" size="icon-sm" onClick={onInspect} disabled={!draft.name} title="Field insights" aria-label="Field insights">
            <BarChart3 />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move up">
            <ArrowUp />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Move down">
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={onRemove} aria-label="Remove field">
            <Trash2 />
          </Button>
        </div>
      </div>

      {open && (
        <div className="grid gap-4 border-t bg-muted/30 p-4 sm:grid-cols-2">
          <Field label="Label" hint="Used in error messages instead of the field name.">
            <Input value={draft.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} placeholder={draft.name || "Your name"} />
          </Field>
          <Field label="Error message" hint="Replaces the default message for every problem with this field.">
            <Input value={draft.message ?? ""} onChange={(e) => onChange({ message: e.target.value })} placeholder="Leave empty for the default messages" />
          </Field>
          {(textLike || numeric) && (
            <>
              <Field label={numeric ? "Smallest value" : "Shortest length"}>
                <Input type="number" value={draft.min ?? ""} onChange={(e) => onChange({ min: num(e.target.value) })} />
              </Field>
              <Field label={numeric ? "Largest value" : "Longest length"}>
                <Input type="number" value={draft.max ?? ""} onChange={(e) => onChange({ max: num(e.target.value) })} />
              </Field>
            </>
          )}
          {textLike && (
            <Field label="Pattern" hint="A regular expression the whole value must match." className="sm:col-span-2">
              <Input value={draft.pattern ?? ""} onChange={(e) => onChange({ pattern: e.target.value })} placeholder="^[A-Z]{2}\d{4}$" className="font-mono" />
            </Field>
          )}
          {draft.type === "select" && (
            <div className="grid gap-3 sm:col-span-2">
              <Field label="Choices" hint="One per line.">
                <Textarea value={draft.optionsText} onChange={(e) => onChange({ optionsText: e.target.value })} placeholder={"Sales\nSupport\nOther"} rows={4} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={draft.multiple === true} onCheckedChange={(v) => onChange({ multiple: v })} />
                Allow several choices (checkboxes)
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function FieldsPage() {
  const { formId, fields, unknownFields, enforced: savedEnforced, samples } = useLoaderData<typeof loader>()
  const save = useFetcher<typeof action>()
  const { busy } = useActionFeedback(save)

  const savedKey = JSON.stringify({ fields, unknownFields, savedEnforced })
  const [drafts, setDrafts] = useState<Draft[]>(() => fields.map(toDraft))
  const [mode, setMode] = useState<UnknownFieldsMode>(unknownFields)
  const [enforced, setEnforced] = useState(savedEnforced)
  const reset = () => {
    setDrafts(fields.map(toDraft))
    setMode(unknownFields)
    setEnforced(savedEnforced)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reset, [savedKey])

  const [openKey, setOpenKey] = useState<string | null>(null)
  const [inspect, setInspect] = useState<string | null>(null)
  const [testInput, setTestInput] = useState(() => JSON.stringify(samples[0] ?? { email: "someone@example.com" }, null, 2))

  const defs = useMemo(() => drafts.map(fromDraft), [drafts])
  const dirty = JSON.stringify({ fields: defs, unknownFields: mode, savedEnforced: enforced }) !== JSON.stringify({ fields: fields.map((f) => fromDraft(toDraft(f))), unknownFields, savedEnforced })

  const patch = (key: string, p: Partial<Draft>) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...p } : x)))
  const move = (i: number, dir: -1 | 1) =>
    setDrafts((d) => {
      const next = [...d]
      ;[next[i], next[i + dir]] = [next[i + dir], next[i]]
      return next
    })
  const addField = () => {
    const d = toDraft({ name: "", type: "text", required: false })
    setDrafts((list) => [...list, d])
    setOpenKey(null)
  }
  const suggestions = useMemo(() => {
    const known = new Set(drafts.map((d) => d.name))
    return inferFields(samples).filter((f) => !known.has(f.name))
  }, [drafts, samples])

  const test = useMemo(() => {
    let parsed: unknown
    try {
      parsed = JSON.parse(testInput)
    } catch {
      return { problem: "This is not valid JSON yet." }
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { problem: "Enter a JSON object, like the body of a submission." }
    const clean = sanitizeFieldDefs(defs)
    if (!clean.fields) return { problem: clean.error }
    return { result: validateSubmission(clean.fields, mode, parsed as Record<string, unknown>) }
  }, [testInput, defs, mode])

  return (
    <Page>
      <Card>
        <CardHeader>
          <CardTitle>Fields</CardTitle>
          <CardDescription>Describe what a submission should contain. Until you switch on enforcement below, this is documentation only and every submission is accepted.</CardDescription>
          {drafts.length > 0 && (
            <CardAction className="flex gap-2">
              {suggestions.length > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={() => setDrafts((d) => [...d, ...suggestions.map(toDraft)])} title="Adds the field names found in your latest 50 submissions, with a guessed type">
                  <Sparkles /> Add {suggestions.length} found in submissions
                </Button>
              )}
              <Button type="button" size="sm" onClick={addField}>
                <Plus /> Add field
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="grid gap-2">
          {drafts.length === 0 ? (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ListChecks />
                </EmptyMedia>
                <EmptyTitle>No fields described</EmptyTitle>
                <EmptyDescription>This form stores whatever it receives. Describe the fields to document them, then enforce them when you are ready.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center">
                {suggestions.length > 0 && (
                  <Button type="button" variant="outline" onClick={() => setDrafts(suggestions.map(toDraft))}>
                    <Sparkles /> Use the {suggestions.length} fields found in submissions
                  </Button>
                )}
                <Button type="button" onClick={addField}>
                  <Plus /> Add field
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            drafts.map((d, i) => (
              <FieldRow
                key={d.key}
                draft={d}
                index={i}
                count={drafts.length}
                open={openKey === d.key}
                onToggle={() => setOpenKey(openKey === d.key ? null : d.key)}
                onChange={(p) => patch(d.key, p)}
                onMove={(dir) => move(i, dir)}
                onRemove={() => setDrafts((list) => list.filter((x) => x.key !== d.key))}
                onInspect={() => setInspect(d.name)}
              />
            ))
          )}
          <p className="pt-1 text-xs text-muted-foreground">Fields whose name starts with “_” are reserved for control values (like the honeypot) and are never stored.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Enforcement</CardTitle>
          <CardDescription>What happens to submissions that don't match the fields above.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <SwitchRow
            title="Reject submissions that don't match"
            description={enforced ? "On: they get a 422 answer with a list of problems, and nothing is stored." : "Off: everything is accepted and stored. Use the tester below to see what would be rejected."}
          >
            <Switch checked={enforced} onCheckedChange={setEnforced} aria-label="Enforce the fields" />
          </SwitchRow>
          <Field id="unknown" label="Fields that are not listed" hint={UNKNOWN_HELP[mode]} className={enforced ? "max-w-md" : "max-w-md opacity-60"}>
            <NativeSelect id="unknown" value={mode} disabled={!enforced} onChange={(e) => setMode(e.target.value as UnknownFieldsMode)}>
              <option value="reject">Reject the submission</option>
              <option value="strip">Drop those fields</option>
              <option value="keep">Keep them</option>
            </NativeSelect>
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Try a submission</CardTitle>
          <CardDescription>Paste a JSON body to see how it would be handled with the fields above, saved or not.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <Textarea value={testInput} onChange={(e) => setTestInput(e.target.value)} rows={10} className="font-mono text-xs" spellCheck={false} aria-label="Test submission (JSON)" />
          <div className="min-w-0 rounded-lg border p-3 text-sm">
            {"problem" in test ? (
              <p className="text-muted-foreground">{test.problem}</p>
            ) : test.result!.ok ? (
              <div className="space-y-2">
                <Badge variant="success">Accepted</Badge>
                <p className="text-xs text-muted-foreground">What would be stored:</p>
                <pre className="overflow-x-auto rounded bg-muted p-2 text-xs">{JSON.stringify(test.result!.data, null, 2)}</pre>
                {test.result!.stripped.length > 0 && <p className="text-xs text-muted-foreground">Dropped: {test.result!.stripped.join(", ")}</p>}
              </div>
            ) : (
              <div className="space-y-2">
                {enforced ? <Badge variant="destructive">Rejected (422)</Badge> : <Badge variant="warning">Accepted, because enforcement is off</Badge>}
                <p className="text-xs text-muted-foreground">{enforced ? "The answer lists these problems:" : "These would be rejected once enforcement is on:"}</p>
                <ul className="list-disc space-y-1 pl-4">
                  {test.result!.errors.map((e, i) => (
                    <li key={i}>
                      <span className="font-mono text-xs">{e.field}</span>: {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <save.Form method="post" id="fields" hidden>
        <input type="hidden" name="fields" value={JSON.stringify(defs)} />
        <input type="hidden" name="unknown_fields" value={mode} />
        <input type="hidden" name="schema_enforced" value={String(enforced)} />
      </save.Form>
      {/* Outside the form so it can stick to the bottom of the whole page. */}
      <SaveBar form="fields" dirty={dirty} busy={busy} onDiscard={reset} />

      <FieldInsightsSheet formId={formId} field={inspect} onClose={() => setInspect(null)} />
    </Page>
  )
}
