import { useEffect, useState } from "react"
import { useFetcher, useLocation } from "react-router"
import { Loader2 } from "lucide-react"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { Field } from "~/components/field"

/** Creates a website through POST /sites, which redirects to the new website. */
export function NewSiteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const fetcher = useFetcher<{ ok: false; error: string; errors?: Record<string, string> }>()
  const [name, setName] = useState("")
  const busy = fetcher.state !== "idle"
  const errors = fetcher.data?.errors ?? {}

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
          <DialogTitle>New website</DialogTitle>
          <DialogDescription>A website groups forms and has its own mail server. Set the mail server on the website's settings page afterwards.</DialogDescription>
        </DialogHeader>
        <fetcher.Form method="post" action="/sites" id="new-site" className="grid gap-4">
          <input type="hidden" name="intent" value="create" />
          <Field id="new-site-name" label="Name" error={errors.name}>
            <Input id="new-site-name" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="My shop" maxLength={80} required autoFocus autoComplete="off" />
          </Field>
          <Field id="new-site-domain" label="Domain" hint="Optional. Only the domain, for example example.com." error={errors.domain}>
            <Input id="new-site-domain" name="domain" placeholder="example.com" autoComplete="off" />
          </Field>
        </fetcher.Form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="new-site" disabled={busy || !name.trim()}>
            {busy && <Loader2 className="animate-spin" />}
            Create website
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
