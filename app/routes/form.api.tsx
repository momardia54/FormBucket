import { useState } from "react"
import { Link, useFetcher, useLoaderData } from "react-router"
import { formatDistanceToNow } from "date-fns"
import { KeyRound, Loader2, MoreHorizontal } from "lucide-react"
import type { Route } from "./+types/form.api"
import { Page } from "~/components/page-header"
import { CodeBlock, CopyField, InlineCode } from "~/components/code-block"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "~/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs"
import { useActionFeedback } from "~/hooks/use-action-feedback"
import { failed, formInput, ok, requireForm } from "~/server/dashboard.server"
import { deleteConsumer, latestCursor, listConsumers, setConsumerCursor } from "~/server/consumers.server"

export const meta: Route.MetaFunction = () => [{ title: "Pull API | FormBucket" }]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  return { formId: form.id, origin: new URL(request.url).origin, consumers: await listConsumers(env, form.id) }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const env = context.cloudflare.env
  const form = await requireForm(request, env, params.formId)
  const input = await formInput(request)
  const name = input.name ?? ""
  if (input.intent === "replay") {
    await setConsumerCursor(env, form.id, name, 0)
    return ok(`${name} will receive every submission again`)
  }
  if (input.intent === "skip") {
    await setConsumerCursor(env, form.id, name, await latestCursor(env, form.id))
    return ok(`${name} is now up to date`)
  }
  if (input.intent === "delete") {
    await deleteConsumer(env, form.id, name)
    return ok(`${name} deleted`)
  }
  return failed("Unknown action")
}

type Pending = { intent: "replay" | "skip" | "delete"; name: string } | null

const CONFIRM: Record<"replay" | "skip" | "delete", { title: (n: string) => string; text: string; button: string }> = {
  replay: { title: (n) => `Replay everything for ${n}?`, text: "Its next pulls return every submission of this form again, from the first one.", button: "Replay all" },
  skip: { title: (n) => `Mark everything as read for ${n}?`, text: "Its next pull only returns submissions that arrive from now on. The skipped ones are not deleted.", button: "Mark as read" },
  delete: { title: (n) => `Delete ${n}?`, text: "Its position is forgotten. If the app pulls again with this name, it starts over from the beginning.", button: "Delete" },
}

export default function ApiPage() {
  const { formId, origin, consumers } = useLoaderData<typeof loader>()
  const fetcher = useFetcher<typeof action>()
  const [pending, setPending] = useState<Pending>(null)
  const { busy } = useActionFeedback(fetcher, { onSuccess: () => setPending(null) })
  const base = `${origin}/api/v1/forms/${formId}`

  const curl = `# Pull what is new for the consumer "n8n" (created on first use)
curl -H "Authorization: Bearer $FORMBUCKET_KEY" \\
  "${base}/consumers/n8n/pull?limit=100"

# After processing, acknowledge up to the cursor you got back
curl -X POST -H "Authorization: Bearer $FORMBUCKET_KEY" \\
  -H "Content-Type: application/json" -d '{"cursor":"42"}' \\
  "${base}/consumers/n8n/ack"

# Pull and acknowledge in one call (simpler, but a crash loses the batch)
curl -H "Authorization: Bearer $FORMBUCKET_KEY" "${base}/consumers/n8n/pull?ack=true"

# Wait up to 25 seconds for something new (long polling)
curl -H "Authorization: Bearer $FORMBUCKET_KEY" "${base}/consumers/n8n/pull?wait=25"`

  const node = `const API = "${base}"
const headers = { Authorization: "Bearer " + process.env.FORMBUCKET_KEY }

for (;;) {
  // Answers as soon as there is something new, or after 25 s with an empty list
  const res = await fetch(\`\${API}/consumers/my-app/pull?wait=25&limit=100\`, { headers })
  const { data, cursor } = await res.json()

  for (const submission of data) await handle(submission) // { id, seq, created_at, data, meta }

  // Acknowledge only after processing: a crash means a retry, never a lost entry
  if (data.length > 0) {
    await fetch(\`\${API}/consumers/my-app/ack\`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ cursor }),
    })
  }
}`

  const python = `import os, requests

API = "${base}"
HEADERS = {"Authorization": f"Bearer {os.environ['FORMBUCKET_KEY']}"}

while True:
    r = requests.get(f"{API}/consumers/my-app/pull", params={"wait": 25, "limit": 100}, headers=HEADERS, timeout=40)
    r.raise_for_status()
    body = r.json()
    for submission in body["data"]:
        handle(submission)
    if body["data"]:
        requests.post(f"{API}/consumers/my-app/ack", json={"cursor": body["cursor"]}, headers=HEADERS).raise_for_status()`

  const stateless = `# Without a consumer: you keep the cursor yourself
curl -H "Authorization: Bearer $FORMBUCKET_KEY" "${base}/submissions?after=0&limit=100"
# { "data": [...], "cursor": "42", "has_more": false }
curl -H "Authorization: Bearer $FORMBUCKET_KEY" "${base}/submissions?after=42"`

  return (
    <Page>
      <Card>
        <CardHeader>
          <CardTitle>Read submissions from your apps</CardTitle>
          <CardDescription>
            Give each app a <strong className="font-medium text-foreground">consumer</strong> name. FormBucket remembers how far each one has read, so every pull returns only what it has not acknowledged yet.
          </CardDescription>
          <CardAction>
            <Button asChild variant="outline" size="sm">
              <Link to="/keys">
                <KeyRound /> API keys
              </Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="grid gap-4">
          <CopyField value={base} label="Copy base URL" />
          <Tabs defaultValue="curl">
            <TabsList>
              <TabsTrigger value="curl">cURL</TabsTrigger>
              <TabsTrigger value="node">Node.js</TabsTrigger>
              <TabsTrigger value="python">Python</TabsTrigger>
              <TabsTrigger value="stateless">Without a consumer</TabsTrigger>
            </TabsList>
            <TabsContent value="curl" className="mt-2">
              <CodeBlock code={curl} language="bash" />
            </TabsContent>
            <TabsContent value="node" className="mt-2">
              <CodeBlock code={node} language="javascript" />
            </TabsContent>
            <TabsContent value="python" className="mt-2">
              <CodeBlock code={python} language="python" />
            </TabsContent>
            <TabsContent value="stateless" className="mt-2">
              <CodeBlock code={stateless} language="bash" />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Consumers</CardTitle>
          <CardDescription>Apps that have pulled from this form, and how many submissions each has not acknowledged yet.</CardDescription>
        </CardHeader>
        <CardContent>
          {consumers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              None yet. A consumer appears the first time an app calls <InlineCode>/consumers/&lt;name&gt;/pull</InlineCode>.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead>Name</TableHead>
                    <TableHead>Unread</TableHead>
                    <TableHead>Last pull</TableHead>
                    <TableHead>Last acknowledged</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {consumers.map((c) => (
                    <TableRow key={c.name}>
                      <TableCell>
                        <span className="font-mono text-sm">{c.name}</span>
                        <span className="block text-xs text-muted-foreground" title="The cursor: seq of the last acknowledged submission">
                          cursor {c.cursor}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={c.pending === 0 ? "success" : "warning"}>{c.pending === 0 ? "Up to date" : c.pending.toLocaleString("en-US")}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{c.last_pull_at ? formatDistanceToNow(c.last_pull_at, { addSuffix: true }) : "Never"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{c.last_ack_at ? formatDistanceToNow(c.last_ack_at, { addSuffix: true }) : "Never"}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c.name}`}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setPending({ intent: "replay", name: c.name })}>Replay all</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setPending({ intent: "skip", name: c.name })}>Mark all as read</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => setPending({ intent: "delete", name: c.name })}>
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Endpoints</CardTitle>
          <CardDescription>
            Relative to <InlineCode>{origin}/api/v1</InlineCode>. <strong className="font-medium text-foreground">Read</strong> keys can use the GET endpoints except pull; <strong className="font-medium text-foreground">consume</strong> keys can use all of them.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableBody>
                {[
                  ["GET", "/forms", "Forms with their fields"],
                  ["GET", "/forms/:id", "One form and its latest cursor"],
                  ["GET", "/forms/:id/submissions?after=&limit=&since=&wait=", "Submissions after a cursor, oldest first"],
                  ["GET", "/forms/:id/submissions/:submissionId", "One submission"],
                  ["GET", "/forms/:id/consumers", "Consumers and their unread counts"],
                  ["GET", "/forms/:id/consumers/:name/pull?limit=&wait=&ack=&from=", "What this consumer has not acknowledged. from=latest starts a new consumer at the end"],
                  ["POST", "/forms/:id/consumers/:name/ack", 'Body { "cursor": "42" }. Only moves forward. Optional "expect" for compare-and-set'],
                  ["POST", "/forms/:id/consumers/:name/reset", 'Body { "cursor": "beginning" | "latest" | "42" } or { "back": 10 } to replay the last 10'],
                  ["DELETE", "/forms/:id/consumers/:name", "Forget a consumer"],
                ].map(([method, path, desc]) => (
                  <TableRow key={method + path}>
                    <TableCell className="w-16 align-top">
                      <Badge variant={method === "GET" ? "secondary" : "outline"} className="font-mono">
                        {method}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs break-all whitespace-normal align-top">{path}</TableCell>
                    <TableCell className="text-sm whitespace-normal text-muted-foreground">{desc}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={pending !== null} onOpenChange={(next) => !busy && !next && setPending(null)}>
        {pending && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{CONFIRM[pending.intent].title(pending.name)}</DialogTitle>
              <DialogDescription>{CONFIRM[pending.intent].text}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>
                Cancel
              </Button>
              <Button variant={pending.intent === "delete" ? "destructive" : "default"} disabled={busy} onClick={() => fetcher.submit(pending, { method: "post" })}>
                {busy && <Loader2 className="animate-spin" />} {CONFIRM[pending.intent].button}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </Page>
  )
}
