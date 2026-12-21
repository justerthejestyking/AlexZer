import fs from 'node:fs';
import path from 'node:path';
import { Routes, type ContextMenuCommandBuilder, type UserContextMenuCommandInteraction } from 'discord.js';
import type { Bot } from '../client';
import type { Command, ComponentHandler, EventDef } from '../types';
import { config } from './config';
import { createLogger } from './logger';
import { sha1 } from './util';

const log = createLogger('registry');
const SRC = path.join(__dirname, '..');

export interface ContextCmd {
  data: ContextMenuCommandBuilder;
  perms: bigint;
  execute(bot: Bot, i: UserContextMenuCommandInteraction<'cached'>): Promise<unknown>;
}

function walk(dir: string, match: (name: string) => boolean, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, match, out);
    else if (match(e.name)) out.push(p);
  }
  return out;
}
const isCode = (n: string) => /\.(?:js|ts)$/.test(n) && !n.endsWith('.d.ts');

/** modules/<feature>/commands.(ts|js) may export `commands`, `contextMenus` and `components`. */
export function loadCommands(bot: Bot): void {
  for (const file of walk(path.join(SRC, 'modules'), (n) => /^commands\.(?:js|ts)$/.test(n))) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as { commands?: Command[]; contextMenus?: ContextCmd[]; components?: Record<string, ComponentHandler> };
    for (const c of mod.commands ?? []) {
      if (bot.commands.has(c.data.name)) throw new Error(`Duplicate command /${c.data.name} (${file})`);
      bot.commands.set(c.data.name, c);
    }
    for (const c of mod.contextMenus ?? []) bot.contextMenus.set(c.data.name, c);
    for (const [prefix, handler] of Object.entries(mod.components ?? {})) bot.components.set(prefix, handler);
  }
  log.info(`loaded ${bot.commands.size} commands, ${bot.contextMenus.size} context menus, ${bot.components.size} component routes`);
}

export function loadEvents(bot: Bot): void {
  let n = 0;
  for (const file of walk(path.join(SRC, 'events'), isCode)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as { events?: EventDef[] };
    for (const ev of mod.events ?? []) {
      const handler = (...args: unknown[]) => {
        Promise.resolve().then(() => ev.run(bot, ...args)).catch((err) => log.error(`event ${String(ev.name)} failed`, err));
      };
      (bot as unknown as { on(n: string, h: unknown): void; once(n: string, h: unknown): void })[ev.once ? 'once' : 'on'](String(ev.name), handler);
      n++;
    }
  }
  log.info(`registered ${n} event handlers`);
}

/** Pushes slash + context-menu commands to Discord only when their definition actually changed. */
export async function registerCommands(bot: Bot): Promise<void> {
  const body = [...bot.commands.values()].map((c) => c.data.toJSON() as object).concat([...bot.contextMenus.values()].map((c) => c.data.toJSON() as object));
  const hash = sha1(JSON.stringify(body));
  const key = `cmd-hash:${config.devGuildId ?? 'global'}`;
  if (bot.db.get<{ value: string }>('SELECT value FROM kv WHERE key = ?', key)?.value === hash) {
    log.info(`${body.length} commands already up to date`);
    return;
  }
  const appId = bot.application?.id ?? bot.user?.id ?? '';
  await bot.rest.put(config.devGuildId ? Routes.applicationGuildCommands(appId, config.devGuildId) : Routes.applicationCommands(appId), { body });
  bot.db.run('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, hash);
  log.info(`registered ${body.length} commands ${config.devGuildId ? `to dev guild ${config.devGuildId}` : 'globally'}`);
}
