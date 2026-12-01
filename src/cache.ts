/**
 * Simple in-memory TTL cache (spec 00-context.md §6). Persistence is not needed.
 */
export class TtlCache {
  private readonly store = new Map<string, { value: string; expiresAt: number }>()

  constructor (private readonly ttlMs: number) {}

  get (key: string): string | undefined {
    const hit = this.store.get(key)
    if (hit === undefined) return undefined
    if (hit.expiresAt <= Date.now()) {
      this.store.delete(key)
      return undefined
    }
    // refresh LRU-ish ordering
    this.store.delete(key)
    this.store.set(key, hit)
    return hit.value
  }

  set (key: string, value: string): void {
    if (this.ttlMs <= 0) return
    this.prune()
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs })
  }

  get size (): number {
    return this.store.size
  }

  private prune (): void {
    const now = Date.now()
    for (const [key, hit] of this.store) {
      if (hit.expiresAt <= now) this.store.delete(key)
    }
  }
}

/**
 * Cache that never expires (geocoding of the default city, D5).
 */
export class PermanentCache {
  private readonly store = new Map<string, string>()

  get (key: string): string | undefined {
    const hit = this.store.get(key)
    if (hit === undefined) return undefined
    this.store.delete(key)
    this.store.set(key, hit)
    return hit
  }

  set (key: string, value: string): void {
    this.store.set(key, value)
  }
}
