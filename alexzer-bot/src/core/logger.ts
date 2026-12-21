import { config } from './config';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof LEVELS;
const TINT: Record<Level, string> = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };
const threshold = LEVELS[(config.logLevel in LEVELS ? config.logLevel : 'info') as Level];

function write(level: Level, scope: string, msg: string, extra?: unknown): void {
  if (LEVELS[level] < threshold) return;
  const time = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const line = `\x1b[90m${time}\x1b[0m ${TINT[level]}${level.toUpperCase().padEnd(5)}\x1b[0m \x1b[35m${scope}\x1b[0m ${msg}`;
  const out = level === 'error' || level === 'warn' ? console.error : console.log;
  out(line);
  if (extra !== undefined) out(extra instanceof Error ? (extra.stack ?? extra.message) : extra);
}

export interface Logger {
  debug(msg: string, extra?: unknown): void;
  info(msg: string, extra?: unknown): void;
  warn(msg: string, extra?: unknown): void;
  error(msg: string, extra?: unknown): void;
}

export function createLogger(scope: string): Logger {
  return {
    debug: (m, e) => write('debug', scope, m, e),
    info: (m, e) => write('info', scope, m, e),
    warn: (m, e) => write('warn', scope, m, e),
    error: (m, e) => write('error', scope, m, e),
  };
}

export const logger = createLogger('alexzer');
