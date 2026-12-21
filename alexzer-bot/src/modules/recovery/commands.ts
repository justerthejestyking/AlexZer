import { ButtonStyle, type Message } from 'discord.js';
import { group } from '../../core/builders';
import { button, rowOf, ui } from '../../core/ui';
import { plural, ts } from '../../core/util';
import type { Command } from '../../types';

const recovery = group('recovery', 'Auto-Recovery: snapshots, preview and one-click restore (all settings: /config)', { category: 'security', emoji: 'recover', color: 'success', access: 'security', cooldown: 10, usage: ['/recovery status', '/recovery restore'] }, [
  { name: 'status', description: 'Snapshot age, what is missing right now, vault statistics', async run(ctx) {
    const snap = ctx.bot.recovery.getSnapshot(ctx.guild.id);
    const d = ctx.bot.recovery.diff(ctx.guild);
    const st = ctx.bot.msgs.stats(ctx.guild.id);
    return ctx.card({ title: 'Auto-Recovery', thumb: 'recover', fields: [
      { name: 'Snapshot', value: snap ? `${ts(snap.takenAt)}\n${snap.channels.length} channels, ${snap.roles.length} roles, ${snap.emojis.length} emojis, ${snap.stickers.length} stickers` : 'none yet (run /recovery snapshot)' },
      { name: 'Missing right now', value: `${d.channels.length} channels, ${d.roles.length} roles, ${d.emojis.length} emojis, ${d.stickers.length} stickers` },
      { name: 'Message vault', value: `${st.messages.toLocaleString('en-US')} messages, ${st.files} files`, inline: true },
      { name: 'Log vault', value: `${ctx.bot.vault.count(ctx.guild.id).toLocaleString('en-US')} entries`, inline: true },
    ] });
  } },
  { name: 'snapshot', description: 'Take a fresh snapshot now', async run(ctx) {
    await ctx.defer(true);
    const s = await ctx.bot.recovery.take(ctx.guild, { force: true });
    return s ? ctx.ok(`Saved: ${s.channels.length} channels, ${s.roles.length} roles, ${s.emojis.length} emojis, ${s.stickers.length} stickers.`) : ctx.fail('The snapshot failed. Check my permissions.');
  } },
  { name: 'heal', description: 'Re-check the Log Vault: recreate missing log channels, re-lock them, replay wiped history', async run(ctx) {
    await ctx.defer(true);
    const r = await ctx.bot.vault.heal(ctx.guild, true);
    return ctx.ok(`Log channels rebuilt: ${r.rebuilt}, re-locked: ${r.protectedNow}, entries replayed: ${r.replayed}.`);
  } },
  { name: 'restore', description: 'Rebuild everything missing since the last snapshot (preview first)', async run(ctx) {
    const d = ctx.bot.recovery.diff(ctx.guild);
    const total = d.channels.length + d.roles.length + d.emojis.length + d.stickers.length;
    if (!total) return ctx.ok('Nothing is missing compared with the last snapshot.');
    await ctx.send({
      embeds: [ui.warn(ctx.bot, `This will recreate **${d.channels.length}** channels, **${d.roles.length}** roles, **${d.emojis.length}** emojis and **${d.stickers.length}** stickers, then re-post archived messages.\nMissing channels: ${d.channels.slice(0, 15).map((c) => `#${c.name}`).join(', ') || 'none'}`, 'Restore preview')],
      components: [rowOf(button(ctx.bot, 'rec:go', 'Restore now', ButtonStyle.Success, 'recover'), button(ctx.bot, 'rec:no', 'Cancel', ButtonStyle.Secondary))],
    });
    const msg = (await ctx.i.fetchReply()) as Message;
    const press = await msg.awaitMessageComponent({ filter: (x) => x.user.id === ctx.i.user.id, time: 60_000 }).catch(() => null);
    if (!press || press.customId !== 'rec:go') { await ctx.i.editReply({ embeds: [ui.info(ctx.bot, 'Restore cancelled.')], components: [] }).catch(() => undefined); return; }
    await press.deferUpdate();
    const s = await ctx.bot.recovery.restoreMissing(ctx.guild);
    await ctx.i.editReply({ embeds: [ui.ok(ctx.bot, `Restored ${plural(s.channels, 'channel')}, ${plural(s.roles, 'role')}, ${plural(s.emojis, 'emoji')}, ${plural(s.stickers, 'sticker')} in ${s.ms} ms. Messages are being re-posted in the background.${s.notes.length ? `\n${s.notes.slice(0, 4).join('\n')}` : ''}`)], components: [] });
  } },
]);
export const commands: Command[] = [recovery];
