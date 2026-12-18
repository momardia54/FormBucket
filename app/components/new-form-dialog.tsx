import { useEffect, useState } from "react"
import { useFetcher, useLocation } from "react-router"
import { Loader2 } from "lucide-react"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { Field } from "~/components/field"
import { slugify } from "~/lib/form-settings"

/** Creates a form in a website through the action of its overview, which redirects to the new form. */
export function NewFormDialog({ open, onOpenChange, siteId }: { open: boolean; onOpenChange: (open: boolean) => void; siteId: string }) {
  const fetcher = useFetcher<{ ok: false; error: string }>()
  const [name, setName] = useState("")
  const busy = fetcher.state !== "idle"
  const id = slugify(name)

  useEffect(() => {
    if (!open) setName("")
  }, [open])

  // The dialog lives in the sidebar, which stays mounted when the action redirects to the new page: close it then.
  const { pathname } = useLocation()
  useEffect(() => {
    onOpenChange(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New form</DialogTitle>
          <DialogDescription>Each form gets its own endpoint and keeps its submissions separate.</DialogDescription>
        </DialogHeader>
        <fetcher.Form method="post" action={`/sites/${siteId}`} id="new-form" className="grid gap-4">
          <input type="hidden" name="intent" value="create" />
          <Field
            id="new-form-name"
            label="Name"
            error={fetcher.data?.error}
            hint={id ? <>Endpoint: <span className="font-mono text-foreground">/f/{id}</span>. The id never changes, so you can rename the form later.</> : "For example Contact or Newsletter."}
          >
            <Input id="new-form-name" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Contact" maxLength={80} required autoFocus autoComplete="off" />
          </Field>
        </fetcher.Form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="new-form" disabled={busy || !id}>
            {busy && <Loader2 className="animate-spin" />}
            Create form
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
