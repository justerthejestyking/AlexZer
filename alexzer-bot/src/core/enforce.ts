import type { Guild, Message } from 'discord.js';
import type { Bot } from '../client';
import type { EmojiKey } from './emojis';
import { nowMs } from './metrics';
import type { Violation } from '../types';
import { clip } from './util';

const ICON: Record<Violation['kind'], EmojiKey> = { scam: 'scam', iplogger: 'scam', spam: 'spam', mentions: 'spam', automod: 'automod', invite: 'automod' };
const TITLE: Record<Violation['kind'], string> = {
  scam: 'Scam link blocked', iplogger: 'IP-logger link blocked', spam: 'Spam stopped', mentions: 'Mass ping stopped', automod: 'AutoMod', invite: 'Invite blocked',
};

async function deleteBurst(bot: Bot, guild: Guild, items: { channelId: string; id: string }[], skip: string): Promise<void> {
  const byChannel = new Map<string, string[]>();
  for (const it of items) {
    if (it.id === skip) continue;
    const arr = byChannel.get(it.channelId) ?? [];
    arr.push(it.id);
    byChannel.set(it.channelId, arr);
  }
  bot.msgs.markIntentional(items.map((i) => i.id));
  await Promise.allSettled([...byChannel].map(([cid, ids]) => {
    const ch = guild.channels.cache.get(cid);
    if (!ch || !('bulkDelete' in ch)) return undefined;
    return ids.length > 1 ? ch.bulkDelete(ids, true) : ch.messages.delete(ids[0]);
  }));
}

/**
 * Parallel neutralisation: the message delete, the burst clean-up and the punishment are fired at the same
 * moment instead of one after another; bookkeeping (case + log) happens afterwards and never blocks them.
 */
export async function enforce(bot: Bot, m: Message<true>, v: Violation, t0: number): Promise<void> {
  const guild = m.guild;
  bot.msgs.markIntentional([m.id]);
  const tasks: Promise<unknown>[] = [m.delete().catch(() => undefined)];
  if (v.burst && v.burst.length > 1) tasks.push(deleteBurst(bot, guild, v.burst, m.id));
  if (m.member && v.action !== 'delete') tasks.push(bot.mod.applyAction(guild, m.member, v.action, v.reason, v.minutes ?? 10, true));
  await Promise.allSettled(tasks);
  bot.metrics.record(`neutralize.${v.kind}`, nowMs() - t0);
  void bot.logs.alert(guild, 'security', {
    emoji: ICON[v.kind], title: TITLE[v.kind], color: v.severity === 'high' ? 'security' : 'warning',
    desc: `<@${m.author.id}> in <#${m.channelId}>\n${clip(v.reason, 300)}`,
    fields: [{ name: 'Action', value: v.action, inline: true }, { name: 'Neutralised in', value: `${(nowMs() - t0).toFixed(0)} ms`, inline: true }],
  });
}
