import { Events } from 'discord.js';
import { nowMs } from '../core/metrics';
import { on } from '../types';

export const events = [
  on(Events.GuildMemberAdd, async (bot, m) => {
    const t0 = nowMs();
    if (await bot.antiraid.onJoin(m)) { bot.metrics.record('decision.raid', nowMs() - t0); return; }
    if (await bot.antialt.onJoin(m)) return;
    await bot.verification.onJoin(m);
    void bot.logs.memberJoin(m);
  }),
  on(Events.GuildMemberRemove, (bot, m) => { void bot.logs.memberLeave(m); }),
  on(Events.GuildMemberUpdate, (bot, o, n) => { void bot.logs.memberUpdate(o, n); }),
];
