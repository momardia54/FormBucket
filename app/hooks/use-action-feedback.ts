import { useEffect, useRef } from "react"
import { toast } from "sonner"

export type ActionData = { ok: boolean; message?: string; error?: string; errors?: Record<string, string> }
type FetcherLike = { state: string; data?: unknown }

/**
 * Shows a toast when a fetcher's action finishes: the action's `message` on success, its `error` on failure.
 * Returns whether it is busy and the per-field errors of the last attempt, for inline messages.
 */
export function useActionFeedback(fetcher: FetcherLike, opts: { onSuccess?: (data: ActionData & Record<string, unknown>) => void } = {}) {
  const handled = useRef<unknown>(null)
  const onSuccess = useRef(opts.onSuccess)
  onSuccess.current = opts.onSuccess

  const data = fetcher.data as (ActionData & Record<string, unknown>) | undefined
  useEffect(() => {
    if (fetcher.state !== "idle" || !data || typeof data !== "object" || handled.current === data) return
    handled.current = data
    if (data.ok) {
      if (data.message) toast.success(data.message)
      onSuccess.current?.(data)
    } else if (data.error) {
      toast.error(data.error)
    }
  }, [fetcher.state, data])

  return {
    busy: fetcher.state !== "idle",
    errors: data && !data.ok ? (data.errors ?? {}) : ({} as Record<string, string>),
  }
}
