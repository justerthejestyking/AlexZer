"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.commands = void 0;
const discord_js_1 = require("discord.js");
const builders_1 = require("../../core/builders");
const ui_1 = require("../../core/ui");
const setup = {
    data: (0, builders_1.slash)('setup', 'Set the whole server up: roles, locked log vault, verification, tickets and every protection')
        .addStringOption((o) => o.setName('mode').setDescription('How much to set up').addChoices({ name: 'Full (recommended)', value: 'full' }, { name: 'Security only', value: 'security' })),
    meta: {
        category: 'server', emoji: 'setup', color: 'brand', access: 'security', cooldown: 30,
        botPerms: discord_js_1.PermissionFlagsBits.ManageRoles | discord_js_1.PermissionFlagsBits.ManageChannels | discord_js_1.PermissionFlagsBits.ManageGuild, usage: ['/setup', '/setup mode:security'],
    },
    async execute(ctx) {
        const { bot, guild, i } = ctx;
        const mode = (i.options.getString('mode') ?? 'full');
        if (bot.setup.busy(guild.id))
            return ctx.fail('Setup is already running in this server.');
        const plan = mode === 'full'
            ? ['Roles: Staff, Verified, Unverified, Quarantine', 'A private **AlexZer Logs** category with 7 locked, archived log channels (the Log Vault)', 'A **#verify** channel with the animated-icon puzzle', 'A **#open-a-ticket** panel and private Tickets category', 'Every protection switched on with safe defaults', "Discord's native AutoMod rules", 'New members cannot see channels until they verify', 'A full snapshot (channels, roles, emojis, stickers, settings) for auto-recovery']
            : ['Roles: Staff, Verified, Unverified, Quarantine', 'The private, archived log channels (Log Vault)', 'Every protection switched on with safe defaults', "Discord's native AutoMod rules", 'A full snapshot for auto-recovery'];
        await ctx.card({
            title: mode === 'full' ? 'Full server setup' : 'Security-only setup', color: 'brand',
            desc: `This will create or reuse (nothing is deleted):\n${plan.map((p) => `- ${p}`).join('\n')}\n\nRe-running setup is safe. Move my role to the **top** of the role list afterwards so I can act on everyone.`,
            components: [(0, ui_1.rowOf)((0, ui_1.button)(bot, 'setup:go', 'Start setup', discord_js_1.ButtonStyle.Success, 'setup'), (0, ui_1.button)(bot, 'setup:no', 'Cancel', discord_js_1.ButtonStyle.Secondary))],
        });
        const msg = (await i.fetchReply());
        const press = await msg.awaitMessageComponent({ filter: (x) => x.user.id === i.user.id, time: 120_000 }).catch(() => null);
        if (!press || press.customId !== 'setup:go') {
            await i.editReply({ embeds: [(0, ui_1.card)(bot, { emoji: 'info', title: 'Setup cancelled', color: 'neutral', thumb: false, desc: 'Nothing was changed.' })], components: [] }).catch(() => undefined);
            return;
        }
        await press.deferUpdate().catch(() => undefined);
        const render = (steps, done = false) => (0, ui_1.card)(bot, {
            emoji: 'setup', title: done ? 'Setup finished' : 'Setting things up...', color: done ? 'success' : 'brand', thumb: done ? 'success' : 'setup',
            desc: steps.map((s) => `${bot.icons.str(s.state === 'run' ? 'loading' : s.state === 'ok' ? 'success' : 'error')} **${s.label}**${s.note ? `\n> ${s.note}` : ''}`).join('\n'),
        });
        const steps = await bot.setup.run(guild, mode, async (s) => { await i.editReply({ embeds: [render(s)], components: [] }); });
        const failed = steps.filter((s) => s.state === 'fail').length;
        const final = render(steps, true).addFields({
            name: failed ? `${failed} step(s) need attention` : 'Next steps',
            value: failed ? 'Fix the permission or role-position issue shown above, then run **/setup** again. It only fills in what is missing.' : '1. Drag my role to the **top** of Server Settings > Roles\n2. Add trusted admins with **/whitelist**\n3. Check **/security** for the live dashboard',
        });
        await i.editReply({ embeds: [final], components: [] }).catch(async () => { if (i.channel?.isSendable())
            await i.channel.send({ embeds: [final] }); });
    },
};
exports.commands = [setup];
//# sourceMappingURL=commands.js.map