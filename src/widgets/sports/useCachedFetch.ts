import { useEffect, useState } from 'react'

// Loading the standings and team schedules without a "Loading…" flash:
// - Answers are remembered for 10 minutes (in memory; a reload starts fresh), so opening
//   the same standings or team again shows it at once, on the very first draw.
// - A first load says "Loading…" only if it's slow (over SLOW_MS). A normal one just
//   leaves the space empty for a moment, then the list appears.

const MAX_AGE_MS = 10 * 60_000   // standings and schedules only change when a game ends
const SLOW_MS = 500

type Entry = { at: number; promise: Promise<unknown>; value?: unknown }
const saved = new Map<string, Entry>()

function fresh(key: string): Entry | undefined {
    const entry = saved.get(key)
    return entry && Date.now() - entry.at < MAX_AGE_MS ? entry : undefined
}

function load<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
    const existing = fresh(key)
    if (existing) return existing.promise as Promise<T>
    const entry: Entry = { at: Date.now(), promise: fetcher() }
    entry.promise.then(value => { entry.value = value }, () => saved.delete(key))   // a failure isn't kept: the next open tries again
    saved.set(key, entry)
    return entry.promise as Promise<T>
}

export type CachedFetch<T> =
    | { status: 'loading'; slow: boolean }   // slow: worth saying "Loading…"
    | { status: 'error' }
    | { status: 'ready'; data: T }

// `key` names the request (e.g. 'standings:nba'); `fetcher` makes it. Changing the key loads anew.
export function useCachedFetch<T>(key: string, fetcher: () => Promise<T>): CachedFetch<T> {
    // only what a fetch finishing (or turning slow) tells us; an answer already remembered
    // is read straight from the cache while drawing, so it shows on the very first draw
    const [result, setResult] = useState<{ key: string; state: CachedFetch<T> } | null>(null)
    const remembered = fresh(key)?.value

    useEffect(() => {
        if (fresh(key)?.value !== undefined) return
        let ignore = false
        const slowTimer = setTimeout(() => {
            if (!ignore) setResult({ key, state: { status: 'loading', slow: true } })
        }, SLOW_MS)
        load(key, fetcher)
            .then(data => { if (!ignore) setResult({ key, state: { status: 'ready', data } }) })
            .catch(error => { console.error(error); if (!ignore) setResult({ key, state: { status: 'error' } }) })
            .finally(() => clearTimeout(slowTimer))
        return () => { ignore = true; clearTimeout(slowTimer) }
        // fetcher is a new function every render; the key says when it's a different request
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key])

    if (remembered !== undefined) return { status: 'ready', data: remembered as T }
    if (result?.key === key) return result.state   // (a result for an older key is ignored)
    return { status: 'loading', slow: false }
}
