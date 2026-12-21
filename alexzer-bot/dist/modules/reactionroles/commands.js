"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.components = exports.commands = void 0;
const discord_js_1 = require("discord.js");
const builders_1 = require("../../core/builders");
const perms_1 = require("../../core/perms");
const ui_1 = require("../../core/ui");
const EMOJI = /^<a?:\w+:(\d+)>$/;
const keyOf = (raw) => EMOJI.exec(raw.trim())?.[1] ?? raw.trim();
const reactionrole = (0, builders_1.group)('reactionrole', 'Reaction roles and button role panels', { category: 'server', emoji: 'role', color: 'brand', perms: perms_1.P.ManageRoles, usage: ['/reactionrole add message_id:123 emoji:<:gamer:123456789012345678> role:@Gamer', '/reactionrole panel title:Pick roles role1:@A role2:@B'] }, [
    { name: 'add', description: 'Bind an emoji on a message in this channel to a role', build: (s) => s.addStringOption((o) => o.setName('message_id').setDescription('Message ID (in this channel)').setRequired(true)).addStringOption((o) => o.setName('emoji').setDescription('Emoji').setRequired(true)).addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true)),
        async run(ctx) {
            const role = ctx.i.options.getRole('role', true);
            const full = ctx.guild.roles.cache.get(role.id);
            const bad = full ? ctx.bot.rroles.problem(full) : 'Unknown role.';
            if (bad)
                return ctx.fail(bad);
            const ch = ctx.i.channel;
            const msg = await ch.messages.fetch(ctx.i.options.getString('message_id', true).trim()).catch(() => null);
            if (!msg)
                return ctx.fail('I cannot find that message in this channel.');
            const emoji = ctx.i.options.getString('emoji', true);
            await msg.react(emoji.trim()).catch(() => undefined);
            ctx.bot.db.run('INSERT OR REPLACE INTO reaction_roles (guild_id, channel_id, message_id, emoji, role_id) VALUES (?, ?, ?, ?, ?)', ctx.guild.id, ch.id, msg.id, keyOf(emoji), role.id);
            return ctx.ok(`Reacting with ${emoji} on that message now gives <@&${role.id}>.`);
        } },
    { name: 'remove', description: 'Remove a binding', build: (s) => s.addStringOption((o) => o.setName('message_id').setDescription('Message ID').setRequired(true)).addStringOption((o) => o.setName('emoji').setDescription('Emoji').setRequired(true)),
        async run(ctx) {
            const n = ctx.bot.db.run('DELETE FROM reaction_roles WHERE guild_id = ? AND message_id = ? AND emoji = ?', ctx.guild.id, ctx.i.options.getString('message_id', true).trim(), keyOf(ctx.i.options.getString('emoji', true))).changes;
            return n ? ctx.ok('Binding removed.') : ctx.fail('No such binding.');
        } },
    { name: 'list', description: 'Show all bindings', async run(ctx) {
            const rows = ctx.bot.db.all('SELECT * FROM reaction_roles WHERE guild_id = ? LIMIT 40', ctx.guild.id);
            return ctx.card({ title: 'Reaction roles', thumb: 'role', desc: rows.map((r) => `<#${r.channel_id}> \`${r.message_id}\` ${/^\d+$/.test(r.emoji) ? `<:e:${r.emoji}>` : r.emoji} -> <@&${r.role_id}>`).join('\n') || 'No bindings yet.' });
        } },
    { name: 'panel', description: 'Post a button panel (members click to toggle a role)', build: (s) => {
            s.addStringOption((o) => o.setName('title').setDescription('Panel title').setRequired(true).setMaxLength(100));
            for (let n = 1; n <= 5; n++)
                s.addRoleOption((o) => o.setName(`role${n}`).setDescription(`Role ${n}`).setRequired(n === 1));
            return s;
        }, async run(ctx) {
            const roles = [1, 2, 3, 4, 5].map((n) => ctx.i.options.getRole(`role${n}`)).filter((r) => !!r);
            for (const r of roles) {
                const full = ctx.guild.roles.cache.get(r.id);
                const bad = full ? ctx.bot.rroles.problem(full) : 'Unknown role.';
                if (bad)
                    return ctx.fail(`${r.name}: ${bad}`);
            }
            const ch = ctx.i.channel;
            if (!ch || ch.type !== discord_js_1.ChannelType.GuildText)
                return ctx.fail('Run this in a text channel.');
            await ch.send({ embeds: [(0, ui_1.card)(ctx.bot, { emoji: 'role', title: ctx.i.options.getString('title', true), color: 'brand', desc: 'Press a button to get or drop that role.' })], components: [(0, ui_1.rowOf)(...roles.map((r) => (0, ui_1.button)(ctx.bot, `rr:toggle:${r.id}`, r.name, discord_js_1.ButtonStyle.Secondary, 'role')))] });
            return ctx.ok('Panel posted.');
        } },
]);
exports.commands = [reactionrole];
exports.components = { rr: (bot, i, parts) => bot.rroles.handle(bot, i, parts) };
//# sourceMappingURL=commands.js.map