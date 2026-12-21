"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.download = download;
exports.redirectTarget = redirectTarget;
/** Tiny fetch helpers (global fetch, no API keys, hard timeouts and size caps). */
async function download(url, maxBytes, timeoutMs = 8000) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch(url, { signal: ctl.signal, redirect: 'follow' });
        if (!res.ok)
            return null;
        if (Number(res.headers.get('content-length') ?? 0) > maxBytes)
            return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return buf.length <= maxBytes ? buf : null;
    }
    catch {
        return null;
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * Reads exactly ONE redirect hop (the Location header) from a URL shortener without ever contacting the
 * destination, so AlexZer never touches (or leaks the host IP to) an attacker's logging server.
 */
async function redirectTarget(url, timeoutMs = 3500) {
    if (!/^https?:\/\//i.test(url))
        return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: ctl.signal, headers: { 'user-agent': 'Mozilla/5.0 (compatible; AlexZerLinkCheck)' } });
        void res.body?.cancel().catch(() => undefined);
        if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            return loc ? new URL(loc, url).href : null;
        }
        return null;
    }
    catch {
        return null;
    }
    finally {
        clearTimeout(timer);
    }
}
//# sourceMappingURL=http.js.map