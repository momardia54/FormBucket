import { Label } from "~/components/ui/label"
import { cn } from "~/lib/utils"

/** A labelled input with an optional hint and an inline error. */
export function Field({
  id,
  label,
  hint,
  error,
  className,
  children,
}: {
  id?: string
  label: React.ReactNode
  hint?: React.ReactNode
  error?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn("grid content-start gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={id ? `${id}-error` : undefined} className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

/** A switch row: title and explanation on the left, the control on the right. */
export function SwitchRow({ title, description, children }: { title: React.ReactNode; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex items-start justify-between gap-6 rounded-lg border p-4">
      <span className="grid gap-1">
        <span className="text-sm font-medium">{title}</span>
        {description && <span className="text-xs leading-relaxed text-muted-foreground">{description}</span>}
      </span>
      <span className="pt-0.5">{children}</span>
    </label>
  )
}
