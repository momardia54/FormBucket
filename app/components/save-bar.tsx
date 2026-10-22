import { Loader2 } from "lucide-react"
import { Button } from "~/components/ui/button"

/**
 * Sticks to the bottom of a settings page while there are unsaved changes.
 * The save button submits the form whose id is `form`.
 */
export function SaveBar({ form, dirty, busy, onDiscard }: { form: string; dirty: boolean; busy: boolean; onDiscard: () => void }) {
  if (!dirty && !busy) return null
  return (
    <div className="sticky bottom-4 z-20 flex animate-in items-center justify-between gap-3 rounded-lg border bg-popover px-4 py-3 shadow-lg fade-in slide-in-from-bottom-2">
      <span className="text-sm text-muted-foreground">You have unsaved changes</span>
      <div className="flex gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDiscard} disabled={busy}>
          Discard
        </Button>
        <Button type="submit" form={form} size="sm" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Saving..." : "Save changes"}
        </Button>
      </div>
    </div>
  )
}
