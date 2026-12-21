export const nowMs = (): number => Number(process.hrtime.bigint()) / 1e6;

/** Rolling latency samples (milliseconds) with percentile read-out for /status. */
export class Metrics {
  private readonly data = new Map<string, number[]>();

  record(name: string, ms: number): void {
    let a = this.data.get(name);
    if (!a) { a = []; this.data.set(name, a); }
    a.push(ms);
    if (a.length > 600) a.splice(0, 100);
  }

  stats(name: string): { n: number; p50: number; p95: number; p99: number; max: number } | null {
    const a = this.data.get(name);
    if (!a?.length) return null;
    const s = [...a].sort((x, y) => x - y);
    const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return { n: a.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: s[s.length - 1] };
  }

  names(): string[] {
    return [...this.data.keys()].sort();
  }
}
