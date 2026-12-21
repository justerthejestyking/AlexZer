import { Events } from 'discord.js';
import { on, type AuditEntry } from '../types';

export const events = [
  /** Real-time audit stream: anti-nuke starts first; the other consumers run concurrently with it. */
  on(Events.GuildAuditLogEntryCreate, async (bot, entry, guild) => {
    const e = entry as unknown as AuditEntry;
    await Promise.allSettled([bot.nuke.handle(e, guild), bot.unnsfw.onAudit(e, guild), bot.recovery.onAudit(e, guild), bot.logs.audit(e, guild)]);
  }),
];
