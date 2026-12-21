/** Small TTL cache with a hard size cap (oldest entries evicted first). */
export class TTLCache<K, V> {
  private readonly map = new Map<K, { v: V; exp: number }>();

  constructor(private readonly ttlMs: number, private readonly max = 5000) {}

  get(key: K): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.exp < Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    return e.v;
  }

  has(key: K): boolean {
    return this.get(key) !== undefined;
  }

  set(key: K, value: V, ttlMs = this.ttlMs): V {
    if (this.map.size >= this.max) {
      this.sweep();
      if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value as K);
    }
    this.map.set(key, { v: value, exp: Date.now() + ttlMs });
    return value;
  }

  delete(key: K): void {
    this.map.delete(key);
  }

  sweep(): void {
    const now = Date.now();
    for (const [k, e] of this.map) if (e.exp < now) this.map.delete(k);
  }

  get size(): number {
    return this.map.size;
  }
}
