"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.components = exports.commands = void 0;
const discord_js_1 = require("discord.js");
const builders_1 = require("../../core/builders");
function ticket(ctx) {
    const t = ctx.bot.tickets.row(ctx.i.channelId);
    return t && (ctx.bot.tickets.isStaff(ctx.guild, ctx.i.user.id) || t.user_id === ctx.i.user.id) ? t : null;
}
const userOpt = (s) => s.addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true));
const tickets = (0, builders_1.group)('ticket', 'Tickets: panel, add/remove people, claim and close (settings: /config)', { category: 'server', emoji: 'ticket', color: 'brand', usage: ['/ticket panel', '/ticket add user:@member', '/ticket close'] }, [
    { name: 'panel', description: 'Post the ticket panel (staff)', build: (s) => s.addChannelOption((o) => o.setName('channel').setDescription('Defaults to this channel').addChannelTypes(discord_js_1.ChannelType.GuildText)),
        async run(ctx) {
            if (!ctx.bot.access.canConfigure(ctx.guild, ctx.i.user.id))
                return ctx.fail('Only the owner and extra owners can post panels.');
            const ch = ctx.guild.channels.cache.get((ctx.i.options.getChannel('channel') ?? ctx.i.channel)?.id ?? '');
            if (ch?.type !== discord_js_1.ChannelType.GuildText)
                return ctx.fail('Pick a text channel.');
            await ctx.bot.tickets.publishPanel(ctx.guild, ch);
            return ctx.ok(`Ticket panel posted in <#${ch.id}>.`);
        } },
    { name: 'add', description: 'Add a member to this ticket', build: userOpt, async run(ctx) {
            if (!ticket(ctx))
                return ctx.fail('Run this inside an open ticket you can manage.');
            const u = ctx.i.options.getUser('user', true);
            await ctx.i.channel.permissionOverwrites.edit(u.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
            return ctx.ok(`<@${u.id}> was added.`, false);
        } },
    { name: 'remove', description: 'Remove a member from this ticket', build: userOpt, async run(ctx) {
            const t = ticket(ctx);
            if (!t)
                return ctx.fail('Run this inside an open ticket you can manage.');
            const u = ctx.i.options.getUser('user', true);
            if (u.id === t.user_id)
                return ctx.fail('You cannot remove the ticket owner.');
            await ctx.i.channel.permissionOverwrites.delete(u.id);
            return ctx.ok(`<@${u.id}> was removed.`, false);
        } },
    { name: 'claim', description: 'Claim this ticket (staff)', async run(ctx) {
            const t = ctx.bot.tickets.row(ctx.i.channelId);
            if (!t || !ctx.bot.tickets.isStaff(ctx.guild, ctx.i.user.id))
                return ctx.fail('Staff only, inside an open ticket.');
            ctx.bot.db.run('UPDATE tickets SET claimed_by = ? WHERE id = ?', ctx.i.user.id, t.id);
            return ctx.ok(`<@${ctx.i.user.id}> claimed this ticket.`, false);
        } },
    { name: 'close', description: 'Close this ticket and save the transcript', build: (s) => s.addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(200)),
        async run(ctx) {
            const t = ticket(ctx);
            if (!t)
                return ctx.fail('Run this inside an open ticket you can manage.');
            await ctx.ok('Closing in 5 seconds and saving the transcript...', false);
            await ctx.bot.tickets.close(ctx.guild, ctx.i.channel, t, ctx.i.user.id, ctx.i.options.getString('reason') ?? 'Closed with a command');
        } },
]);
void discord_js_1.PermissionFlagsBits;
exports.commands = [tickets];
exports.components = { ticket: (bot, i, parts) => bot.tickets.handle(bot, i, parts) };
//# sourceMappingURL=commands.js.map