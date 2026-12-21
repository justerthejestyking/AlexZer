"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.logger = void 0;
exports.createLogger = createLogger;
const config_1 = require("./config");
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const TINT = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };
const threshold = LEVELS[(config_1.config.logLevel in LEVELS ? config_1.config.logLevel : 'info')];
function write(level, scope, msg, extra) {
    if (LEVELS[level] < threshold)
        return;
    const time = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const line = `\x1b[90m${time}\x1b[0m ${TINT[level]}${level.toUpperCase().padEnd(5)}\x1b[0m \x1b[35m${scope}\x1b[0m ${msg}`;
    const out = level === 'error' || level === 'warn' ? console.error : console.log;
    out(line);
    if (extra !== undefined)
        out(extra instanceof Error ? (extra.stack ?? extra.message) : extra);
}
function createLogger(scope) {
    return {
        debug: (m, e) => write('debug', scope, m, e),
        info: (m, e) => write('info', scope, m, e),
        warn: (m, e) => write('warn', scope, m, e),
        error: (m, e) => write('error', scope, m, e),
    };
}
exports.logger = createLogger('alexzer');
//# sourceMappingURL=logger.js.map