"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Metrics = exports.nowMs = void 0;
const nowMs = () => Number(process.hrtime.bigint()) / 1e6;
exports.nowMs = nowMs;
/** Rolling latency samples (milliseconds) with percentile read-out for /status. */
class Metrics {
    data = new Map();
    record(name, ms) {
        let a = this.data.get(name);
        if (!a) {
            a = [];
            this.data.set(name, a);
        }
        a.push(ms);
        if (a.length > 600)
            a.splice(0, 100);
    }
    stats(name) {
        const a = this.data.get(name);
        if (!a?.length)
            return null;
        const s = [...a].sort((x, y) => x - y);
        const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
        return { n: a.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: s[s.length - 1] };
    }
    names() {
        return [...this.data.keys()].sort();
    }
}
exports.Metrics = Metrics;
//# sourceMappingURL=metrics.js.map