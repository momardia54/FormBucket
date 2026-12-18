import { useState } from "react"
import { useFetcher, useLoaderData } from "react-router"
import { formatDistanceToNow } from "date-fns"
import { KeyRound, Loader2, Plus, Trash2 } from "lucide-react"
import type { Route } from "./+types/keys"
import { Page, PageTitle, TopBar } from "~/components/page-header"
import { CopyField } from "~/components/code-block"
import { Field } from "~/components/field"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty"
import { Input } from "~/components/ui/input"
import { NativeSelect } from "~/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { requireAuth } from "~/server/auth.server"
import { failed, formInput, ok } from "~/server/dashboard.server"
import { getForm, listForms } from "~/server/forms.server"
import { KEY_PERMISSIONS, type KeyPermission } from "~/lib/api-keys"
import { createKey, listKeys, revokeKey, type ApiKey } from "~/server/keys.server"

export const meta: Route.MetaFunction = () => [{ title: "API keys | FormBucket" }]

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const [, keys, forms] = await Promise.all([requireAuth(request, env), listKeys(env), listForms(env)])
  return { keys, forms }
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  await requireAuth(request, env)
  const input = await formInput(request)

  if (input.intent === "create") {
    const name = (input.name ?? "").trim().slice(0, 60)
    if (!name) return failed("Give the key a name.", 400, { name: "Give the key a name, for example n8n production." })
    const permission = input.permission as KeyPermission
    if (!KEY_PERMISSIONS.includes(permission)) return failed("Choose what the key may do.")
    let formId: string | null = null
    if (input.form) {
      if (!(await getForm(env, input.form))) return failed("That form no longer exists.", 404)
      formId = input.form
    }
    const { secret } = await createKey(env, name, formId, permission)
    return ok(undefined, { secret })
  }
  if (input.intent === "revoke") {
    return (await revokeKey(env, input.id ?? "")) ? ok("Key revoked") : failed("That key no longer exists.", 404)
  }
  return failed("Unknown action")
}

const PERMISSION_TEXT: Record<KeyPermission, { label: string; hint: string }> = {
  consume: { label: "Read and consume", hint: "Read submissions, and pull and acknowledge with consumers. What most apps need." },
  read: { label: "Read only", hint: "List forms and submissions, and see consumers. Cannot pull with a consumer or move a cursor." },
}

export default function KeysPage() {
  const { keys, forms } = useLoaderData<typeof loader>()
  const create = useFetcher<typeof action>()
  const revoke = useFetcher<typeof action>()
  const [creating, setCreating] = useState(false)
  const [permission, setPermission] = useState<KeyPermission>("consume")
  const [secret, setSecret] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiKey | null>(null)
  const { busy: createBusy, errors } = useActionFeedback(create, {
    onSuccess: (d) => {
      setCreating(false)
      setSecret(String((d as { secret?: string }).secret ?? ""))
    },
  })
  const { busy: revokeBusy } = useActionFeedback(revoke, { onSuccess: () => setRevoking(null) })

  return (
    <>
      <TopBar crumbs={[{ label: "API keys" }]} />
      <Page wide>
        <PageTitle
          title="API keys"
          description="Keys let your apps use the pull API. They never change forms, settings or submissions. Only a hash is stored, so a key is shown once."
          actions={
            keys.length > 0 && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> New key
              </Button>
            )
          }
        />

        {keys.length === 0 ? (
          <Empty className="border border-dashed py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <KeyRound />
              </EmptyMedia>
              <EmptyTitle>No API keys</EmptyTitle>
              <EmptyDescription>Create a key for each app that reads submissions, so you can revoke one without touching the others.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={() => setCreating(true)}>
                <Plus /> New key
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead>Name</TableHead>
                  <TableHead>Key</TableHead>
                  <TableHead>Forms</TableHead>
                  <TableHead>Can</TableHead>
                  <TableHead>Last used</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((k) => (
                  <TableRow key={k.id}>
                    <TableCell className="font-medium">{k.name}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{k.prefix}…</TableCell>
                    <TableCell>{k.form_id ? <Badge variant="secondary">{k.form_name ?? k.form_id}</Badge> : <span className="text-sm text-muted-foreground">All forms</span>}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{PERMISSION_TEXT[k.permission].label}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{k.last_used_at ? formatDistanceToNow(k.last_used_at, { addSuffix: true }) : "Never"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDistanceToNow(k.created_at, { addSuffix: true })}</TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`Revoke ${k.name}`} onClick={() => setRevoking(k)}>
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Page>

      <Dialog open={creating} onOpenChange={(next) => !createBusy && setCreating(next)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New API key</DialogTitle>
            <DialogDescription>Limit a key to one form when the app only needs that one.</DialogDescription>
          </DialogHeader>
          <create.Form method="post" id="new-key" className="grid gap-4">
            <input type="hidden" name="intent" value="create" />
            <Field id="key-name" label="Name" error={errors.name}>
              <Input id="key-name" name="name" placeholder="n8n production" maxLength={60} autoFocus autoComplete="off" />
            </Field>
            <Field id="key-form" label="Forms">
              <NativeSelect id="key-form" name="form" defaultValue="">
                <option value="">All forms</option>
                {forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    Only {f.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="key-permission" label="Can" hint={PERMISSION_TEXT[permission].hint}>
              <NativeSelect id="key-permission" name="permission" value={permission} onChange={(e) => setPermission(e.target.value as KeyPermission)}>
                {KEY_PERMISSIONS.map((p) => (
                  <option key={p} value={p}>
                    {PERMISSION_TEXT[p].label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </create.Form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(false)} disabled={createBusy}>
              Cancel
            </Button>
            <Button type="submit" form="new-key" disabled={createBusy}>
              {createBusy && <Loader2 className="animate-spin" />} Create key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={secret !== null} onOpenChange={(next) => !next && setSecret(null)}>
        <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Copy your new key</DialogTitle>
            <DialogDescription>This is the only time it is shown. Store it in your app's secrets. If you lose it, revoke it and create a new one.</DialogDescription>
          </DialogHeader>
          {secret && <CopyField value={secret} label="Copy key" />}
          <DialogFooter>
            <Button onClick={() => setSecret(null)}>I've copied it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={revoking !== null} onOpenChange={(next) => !revokeBusy && !next && setRevoking(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke “{revoking?.name}”?</DialogTitle>
            <DialogDescription>Apps using this key get 401 from their next request. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevoking(null)} disabled={revokeBusy}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={revokeBusy} onClick={() => revoking && revoke.submit({ intent: "revoke", id: revoking.id }, { method: "post" })}>
              {revokeBusy && <Loader2 className="animate-spin" />} Revoke key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
