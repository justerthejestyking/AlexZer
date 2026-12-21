"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Scheduler = void 0;
const logger_1 = require("./logger");
const util_1 = require("./util");
const log = (0, logger_1.createLogger)('scheduler');
/** Overlap-safe interval jobs; every job survives its own errors. */
class Scheduler {
    bot;
    timers = [];
    constructor(bot) {
        this.bot = bot;
    }
    every(ms, name, fn) {
        let running = false;
        const t = setInterval(() => {
            if (running)
                return;
            running = true;
            Promise.resolve().then(fn).catch((e) => log.warn(`${name}: ${(0, util_1.errMsg)(e)}`)).finally(() => { running = false; });
        }, ms);
        t.unref();
        this.timers.push(t);
    }
    start() {
        const b = this.bot;
        this.every(15_000, 'expiries', () => b.mod.processExpiries());
        this.every(15_000, 'raid', () => b.antiraid.tick());
        this.every(20_000, 'emergency', () => b.nuke.tick());
        this.every(300_000, 'health', () => b.nuke.healthTick());
        this.every(60_000, 'verification', () => b.verification.tick());
        this.every(120_000, 'sweep', () => b.sweep());
        this.every(300_000, 'snapshots', () => b.recovery.tick());
        this.every(600_000, 'vault-heal', async () => { for (const g of b.guilds.cache.values())
            await b.vault.heal(g); });
        this.every(3_600_000, 'trim', () => { b.vault.trim(); b.msgs.trim(); });
        this.every(6 * 3_600_000, 'scam-feed', () => b.antiscam.loadFeed());
    }
    stop() {
        for (const t of this.timers)
            clearInterval(t);
        this.timers.length = 0;
    }
}
exports.Scheduler = Scheduler;
//# sourceMappingURL=scheduler.js.map