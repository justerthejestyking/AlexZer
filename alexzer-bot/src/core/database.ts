import fs from 'node:fs';
import path from 'node:path';
import { createLogger } from './logger';

const log = createLogger('db');

interface RawStmt {
  run(...p: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...p: unknown[]): unknown;
  all(...p: unknown[]): unknown[];
}
interface RawDb {
  prepare(sql: string): RawStmt;
  exec(sql: string): void;
  close(): void;
}

function open(file: string): { db: RawDb; driver: string } {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Better = require('better-sqlite3');
    return { db: new Better(file) as RawDb, driver: 'better-sqlite3' };
  } catch (err) {
    log.warn(`better-sqlite3 unavailable (${String((err as Error).message).split('\n')[0]}); trying node:sqlite`);
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DatabaseSync } = require('node:sqlite');
    return { db: new DatabaseSync(file) as RawDb, driver: 'node:sqlite' };
  } catch {
    throw new Error('No SQLite driver found. Run "npm install" (better-sqlite3) or use Node.js 22.5+.');
  }
}

const MIGRATIONS: string[] = [
  `
  CREATE TABLE guild_settings (guild_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL, case_no INTEGER NOT NULL, type TEXT NOT NULL,
    user_id TEXT NOT NULL, mod_id TEXT NOT NULL, reason TEXT,
    created_at INTEGER NOT NULL, expires_at INTEGER, active INTEGER NOT NULL DEFAULT 1,
    ref_case INTEGER, log_channel_id TEXT, log_message_id TEXT,
    UNIQUE (guild_id, case_no)
  );
  CREATE INDEX idx_cases_user ON cases (guild_id, user_id, created_at);
  CREATE INDEX idx_cases_due ON cases (active, expires_at);
  CREATE TABLE quarantine (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, roles TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id));
  CREATE TABLE tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL, number INTEGER NOT NULL, category TEXT NOT NULL, subject TEXT,
    status TEXT NOT NULL DEFAULT 'open', claimed_by TEXT, created_at INTEGER NOT NULL, closed_at INTEGER
  );
  CREATE INDEX idx_tickets_user ON tickets (guild_id, user_id, status);
  CREATE TABLE reaction_roles (guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, message_id TEXT NOT NULL, emoji TEXT NOT NULL, role_id TEXT NOT NULL, PRIMARY KEY (message_id, emoji));
  CREATE TABLE snapshots (guild_id TEXT PRIMARY KEY, data TEXT NOT NULL, taken_at INTEGER NOT NULL);
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE log_archive (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, category TEXT NOT NULL, channel_id TEXT NOT NULL,
    message_id TEXT, payload TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_archive_msg ON log_archive (guild_id, message_id);
  CREATE INDEX idx_archive_cat ON log_archive (guild_id, category, id);
  CREATE TABLE lockdowns (
    guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, prev TEXT NOT NULL, expires_at INTEGER,
    mod_id TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, channel_id)
  );
  CREATE TABLE incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, kind TEXT NOT NULL, executor_id TEXT,
    reason TEXT NOT NULL, evidence TEXT, outcome TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_incidents ON incidents (guild_id, created_at);
  CREATE TABLE msg_archive (
    id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, author_id TEXT NOT NULL,
    author_name TEXT NOT NULL, author_avatar TEXT, content TEXT, embeds TEXT, attachments TEXT, stickers TEXT, ref TEXT,
    pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, deleted_at INTEGER
  );
  CREATE INDEX idx_msg_chan ON msg_archive (channel_id, created_at);
  CREATE INDEX idx_msg_guild ON msg_archive (guild_id, created_at);
  CREATE INDEX idx_msg_del ON msg_archive (channel_id, deleted_at);
  CREATE TABLE ban_prints (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, avatar TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id));
  CREATE INDEX idx_prints_avatar ON ban_prints (guild_id, avatar);
  CREATE TABLE assets (
    guild_id TEXT NOT NULL, kind TEXT NOT NULL, asset_id TEXT NOT NULL, name TEXT, meta TEXT, data BLOB,
    created_at INTEGER NOT NULL, PRIMARY KEY (guild_id, kind, asset_id)
  );
  `,
];

type Param = string | number | bigint | boolean | null | undefined | Uint8Array;
const norm = (p: Param[]) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

/** Thin synchronous SQLite wrapper (better-sqlite3 preferred, node:sqlite fallback) with a prepared-statement cache. */
export class Db {
  readonly driver: string;
  private readonly raw: RawDb;
  private readonly stmts = new Map<string, RawStmt>();
  private depth = 0;

  constructor(file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    const opened = open(file);
    this.raw = opened.db;
    this.driver = opened.driver;
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  private stmt(sql: string): RawStmt {
    let s = this.stmts.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      this.stmts.set(sql, s);
    }
    return s;
  }

  run(sql: string, ...p: Param[]): { changes: number; lastId: number } {
    const r = this.stmt(sql).run(...norm(p));
    return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) };
  }

  get<T = Record<string, any>>(sql: string, ...p: Param[]): T | undefined {
    return this.stmt(sql).get(...norm(p)) as T | undefined;
  }

  all<T = Record<string, any>>(sql: string, ...p: Param[]): T[] {
    return this.stmt(sql).all(...norm(p)) as T[];
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth++;
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (err) {
      this.raw.exec('ROLLBACK');
      throw err;
    } finally {
      this.depth--;
    }
  }

  close(): void {
    try {
      this.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      /* ignore */
    }
    this.raw.close();
  }

  private migrate(): void {
    const current = this.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.tx(() => this.exec(MIGRATIONS[v]));
      this.exec(`PRAGMA user_version = ${v + 1}`);
      log.info(`database migrated to v${v + 1}`);
    }
  }
}
