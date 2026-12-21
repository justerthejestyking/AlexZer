"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KeyedQueue = exports.ActionQueue = exports.CommandLimiter = exports.TokenBucket = exports.SlidingWindow = void 0;
/** Sliding-window counter: O(window) per key, no global scans (unlike list-based antispam libraries). */
class SlidingWindow {
    hits = new Map();
    hit(key, windowMs, now = Date.now()) {
        const arr = this.hits.get(key) ?? [];
        const cutoff = now - windowMs;
        let drop = 0;
        while (drop < arr.length && arr[drop] <= cutoff)
            drop++;
        if (drop)
            arr.splice(0, drop);
        arr.push(now);
        this.hits.set(key, arr);
        return arr.length;
    }
    count(key, windowMs, now = Date.now()) {
        const arr = this.hits.get(key);
        if (!arr)
            return 0;
        const cutoff = now - windowMs;
        return arr.reduce((n, t) => (t > cutoff ? n + 1 : n), 0);
    }
    clear(key) {
        this.hits.delete(key);
    }
    sweep(maxAgeMs = 600_000, now = Date.now()) {
        for (const [k, arr] of this.hits)
            if (!arr.length || arr[arr.length - 1] <= now - maxAgeMs)
                this.hits.delete(k);
    }
    get size() {
        return this.hits.size;
    }
}
exports.SlidingWindow = SlidingWindow;
/** Token bucket: `capacity` burst, refilled at `refillPerSec`. */
class TokenBucket {
    capacity;
    refillPerSec;
    buckets = new Map();
    constructor(capacity, refillPerSec) {
        this.capacity = capacity;
        this.refillPerSec = refillPerSec;
    }
    take(key, cost = 1, now = Date.now()) {
        const b = this.buckets.get(key) ?? { tokens: this.capacity, at: now };
        b.tokens = Math.min(this.capacity, b.tokens + ((now - b.at) / 1000) * this.refillPerSec);
        b.at = now;
        this.buckets.set(key, b);
        if (b.tokens >= cost) {
            b.tokens -= cost;
            return { ok: true, retryAfterMs: 0 };
        }
        return { ok: false, retryAfterMs: Math.ceil(((cost - b.tokens) / this.refillPerSec) * 1000) };
    }
    sweep(now = Date.now()) {
        for (const [k, b] of this.buckets)
            if (now - b.at > 600_000)
                this.buckets.delete(k);
    }
}
exports.TokenBucket = TokenBucket;
/** Per-command cooldowns + a global per-user burst bucket + a penalty box for repeat offenders. */
class CommandLimiter {
    last = new Map();
    burst = new TokenBucket(6, 0.5);
    strikes = new SlidingWindow();
    penalty = new Map();
    check(userId, command, cooldownSec, bypass = false, now = Date.now()) {
        if (bypass)
            return { ok: true };
        const until = this.penalty.get(userId);
        if (until && until > now)
            return { ok: false, retryAfterMs: until - now, reason: 'penalty' };
        if (until)
            this.penalty.delete(userId);
        const key = `${userId}:${command}`;
        const cd = cooldownSec * 1000;
        const since = now - (this.last.get(key) ?? 0);
        if (since < cd)
            return this.reject(userId, cd - since, 'cooldown', now);
        const b = this.burst.take(userId, 1, now);
        if (!b.ok)
            return this.reject(userId, b.retryAfterMs, 'burst', now);
        this.last.set(key, now);
        return { ok: true };
    }
    reject(userId, retryAfterMs, reason, now) {
        if (this.strikes.hit(userId, 60_000, now) >= 8) {
            this.penalty.set(userId, now + 60_000);
            this.strikes.clear(userId);
            return { ok: false, retryAfterMs: 60_000, reason: 'penalty' };
        }
        return { ok: false, retryAfterMs, reason };
    }
    sweep(now = Date.now()) {
        for (const [k, t] of this.last)
            if (now - t > 3_600_000)
                this.last.delete(k);
        for (const [u, t] of this.penalty)
            if (t < now)
                this.penalty.delete(u);
        this.burst.sweep(now);
        this.strikes.sweep();
    }
}
exports.CommandLimiter = CommandLimiter;
/** Global concurrency-limited queue for bulk Discord REST work (restores, role fixes, raid cleanup). */
class ActionQueue {
    concurrency;
    gapMs;
    waiting = [];
    active = 0;
    constructor(concurrency = 2, gapMs = 120) {
        this.concurrency = concurrency;
        this.gapMs = gapMs;
    }
    add(fn) {
        return new Promise((resolve, reject) => {
            this.waiting.push(() => {
                this.active++;
                Promise.resolve()
                    .then(fn)
                    .then(resolve, reject)
                    .finally(() => setTimeout(() => { this.active--; this.pump(); }, this.gapMs));
            });
            this.pump();
        });
    }
    pump() {
        while (this.active < this.concurrency && this.waiting.length)
            this.waiting.shift()?.();
    }
    get pending() {
        return this.waiting.length + this.active;
    }
}
exports.ActionQueue = ActionQueue;
/** Runs tasks sequentially per key with a minimum gap (keeps log channels ordered and under rate limits). */
class KeyedQueue {
    tails = new Map();
    run(key, fn, gapMs = 300) {
        const prev = this.tails.get(key) ?? Promise.resolve();
        const next = prev.catch(() => undefined).then(fn);
        const tail = next.catch(() => undefined).then(() => new Promise((r) => setTimeout(r, gapMs)));
        this.tails.set(key, tail);
        void tail.then(() => { if (this.tails.get(key) === tail)
            this.tails.delete(key); });
        return next;
    }
}
exports.KeyedQueue = KeyedQueue;
//# sourceMappingURL=ratelimit.js.map