"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TTLCache = void 0;
/** Small TTL cache with a hard size cap (oldest entries evicted first). */
class TTLCache {
    ttlMs;
    max;
    map = new Map();
    constructor(ttlMs, max = 5000) {
        this.ttlMs = ttlMs;
        this.max = max;
    }
    get(key) {
        const e = this.map.get(key);
        if (!e)
            return undefined;
        if (e.exp < Date.now()) {
            this.map.delete(key);
            return undefined;
        }
        return e.v;
    }
    has(key) {
        return this.get(key) !== undefined;
    }
    set(key, value, ttlMs = this.ttlMs) {
        if (this.map.size >= this.max) {
            this.sweep();
            if (this.map.size >= this.max)
                this.map.delete(this.map.keys().next().value);
        }
        this.map.set(key, { v: value, exp: Date.now() + ttlMs });
        return value;
    }
    delete(key) {
        this.map.delete(key);
    }
    sweep() {
        const now = Date.now();
        for (const [k, e] of this.map)
            if (e.exp < now)
                this.map.delete(k);
    }
    get size() {
        return this.map.size;
    }
}
exports.TTLCache = TTLCache;
//# sourceMappingURL=cache.js.map