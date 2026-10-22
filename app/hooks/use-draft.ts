import { useCallback, useEffect, useMemo, useState } from "react"

/**
 * Local edits of saved values. `dirty` is true while the draft differs from what was loaded; when the
 * loader returns new values (after a save) the draft follows them.
 */
export function useDraft<T extends Record<string, unknown>>(saved: T) {
  const key = JSON.stringify(saved)
  const [draft, setDraft] = useState(saved)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(saved), [key])

  const set = useCallback(<K extends keyof T>(name: K, value: T[K]) => setDraft((d) => ({ ...d, [name]: value })), [])
  const reset = useCallback(() => setDraft(JSON.parse(key)), [key])
  const dirty = useMemo(() => JSON.stringify(draft) !== key, [draft, key])
  return { draft, set, reset, dirty }
}
