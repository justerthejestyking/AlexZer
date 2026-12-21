"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TicketService = void 0;
const discord_js_1 = require("discord.js");
const cache_1 = require("../../core/cache");
const logger_1 = require("../../core/logger");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const log = (0, logger_1.createLogger)('tickets');
const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Tickets: category buttons, private channels, claim/close with a self-contained HTML transcript. */
class TicketService {
    bot;
    cooldown = new cache_1.TTLCache(20_000, 2000);
    constructor(bot) {
        this.bot = bot;
    }
    row(channelId) {
        return this.bot.db.get("SELECT * FROM tickets WHERE channel_id = ? AND status = 'open'", channelId);
    }
    panel(guild) {
        const cfg = this.bot.settings.get(guild.id).tickets;
        const embed = (0, ui_1.card)(this.bot, {
            emoji: 'ticket', title: 'Open a ticket', color: 'brand',
            desc: `Pick a category below and a private channel will be created for you and the ${guild.name} team.\n\n${cfg.categories.map((c) => `${this.bot.icons.str(c.emoji)} **${c.label}**: ${c.blurb}`).join('\n')}`,
        });
        return { embeds: [embed], components: [(0, ui_1.rowOf)(...cfg.categories.slice(0, 5).map((c) => (0, ui_1.button)(this.bot, `ticket:new:${c.key}`, c.label, discord_js_1.ButtonStyle.Primary, c.emoji)))] };
    }
    async publishPanel(guild, ch) {
        const msg = await ch.send(this.panel(guild));
        this.bot.settings.update(guild.id, (s) => { s.tickets.panelChannelId = ch.id; s.tickets.panelMessageId = msg.id; s.tickets.enabled = true; });
    }
    async ensurePanel(guild) {
        const t = this.bot.settings.get(guild.id).tickets;
        if (!t.enabled || !t.panelChannelId)
            return;
        const ch = guild.channels.cache.get(t.panelChannelId);
        if (!ch || ch.type !== discord_js_1.ChannelType.GuildText)
            return;
        const existing = t.panelMessageId ? await ch.messages.fetch(t.panelMessageId).catch(() => null) : null;
        if (!existing)
            await this.publishPanel(guild, ch);
    }
    isStaff(guild, userId) {
        const m = guild.members.cache.get(userId);
        const roles = this.bot.settings.get(guild.id).tickets.supportRoleIds;
        return this.bot.access.quickTrusted(guild, userId) || !!m && (this.bot.access.isStaff(m) || m.roles.cache.some((r) => roles.includes(r.id)));
    }
    async handle(_bot, i, parts) {
        if (!i.inCachedGuild())
            return;
        const eph = discord_js_1.MessageFlags.Ephemeral;
        const cfg = this.bot.settings.get(i.guildId).tickets;
        const act = parts[1];
        if (act === 'new' && i.isButton()) {
            if (!cfg.enabled) {
                await i.reply({ embeds: [ui_1.ui.fail(this.bot, 'Tickets are disabled.')], flags: eph });
                return;
            }
            if (this.cooldown.has(`${i.guildId}:${i.user.id}`)) {
                await i.reply({ embeds: [ui_1.ui.warn(this.bot, 'Slow down, you just opened a ticket.')], flags: eph });
                return;
            }
            await i.showModal(new discord_js_1.ModalBuilder().setCustomId(`ticket:create:${parts[2]}`).setTitle('Open a ticket').addComponents(new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.TextInputBuilder().setCustomId('subject').setLabel('Subject').setStyle(discord_js_1.TextInputStyle.Short).setRequired(true).setMaxLength(80)), new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.TextInputBuilder().setCustomId('details').setLabel('Describe your problem').setStyle(discord_js_1.TextInputStyle.Paragraph).setRequired(true).setMaxLength(900))));
            return;
        }
        if (act === 'create' && i.isModalSubmit())
            return this.open(i, parts[2], i.fields.getTextInputValue('subject'), i.fields.getTextInputValue('details'));
        if (!i.isButton())
            return;
        const t = this.row(i.channelId);
        if (!t) {
            await i.reply({ embeds: [ui_1.ui.fail(this.bot, 'This is not an open ticket.')], flags: eph });
            return;
        }
        const allowed = this.isStaff(i.guild, i.user.id) || i.user.id === t.user_id;
        if (act === 'claim') {
            if (!this.isStaff(i.guild, i.user.id)) {
                await i.reply({ embeds: [ui_1.ui.fail(this.bot, 'Only staff can claim tickets.')], flags: eph });
                return;
            }
            this.bot.db.run('UPDATE tickets SET claimed_by = ? WHERE id = ?', i.user.id, t.id);
            await i.reply({ embeds: [ui_1.ui.ok(this.bot, `<@${i.user.id}> claimed this ticket.`)] });
            return;
        }
        if (!allowed) {
            await i.reply({ embeds: [ui_1.ui.fail(this.bot, 'You cannot manage this ticket.')], flags: eph });
            return;
        }
        if (act === 'close') {
            await i.reply({ embeds: [ui_1.ui.warn(this.bot, 'Close this ticket and save the transcript?')], components: [(0, ui_1.rowOf)((0, ui_1.button)(this.bot, 'ticket:yes', 'Close ticket', discord_js_1.ButtonStyle.Danger, 'trash'), (0, ui_1.button)(this.bot, 'ticket:no', 'Keep open', discord_js_1.ButtonStyle.Secondary))], flags: eph });
        }
        else if (act === 'no') {
            await i.update({ embeds: [ui_1.ui.info(this.bot, 'Ticket stays open.')], components: [] });
        }
        else if (act === 'yes') {
            await i.update({ embeds: [ui_1.ui.ok(this.bot, 'Closing in 5 seconds...')], components: [] });
            await this.close(i.guild, i.channel, t, i.user.id, 'Closed with the button');
        }
    }
    async open(i, catKey, subject, details) {
        const eph = discord_js_1.MessageFlags.Ephemeral;
        const guild = i.guild;
        const cfg = this.bot.settings.get(guild.id).tickets;
        const cat = cfg.categories.find((c) => c.key === catKey) ?? cfg.categories[0];
        const open = this.bot.db.get("SELECT COUNT(*) AS n FROM tickets WHERE guild_id = ? AND user_id = ? AND status = 'open'", guild.id, i.user.id)?.n ?? 0;
        if (open >= cfg.maxOpen) {
            await i.reply({ embeds: [ui_1.ui.fail(this.bot, `You already have ${open} open ticket(s). Close one first.`)], flags: eph });
            return;
        }
        await i.deferReply({ flags: eph });
        this.cooldown.set(`${guild.id}:${i.user.id}`, true);
        const number = (this.bot.db.get('SELECT COALESCE(MAX(number), 0) + 1 AS n FROM tickets WHERE guild_id = ?', guild.id)?.n ?? 1);
        const support = cfg.supportRoleIds.filter((r) => guild.roles.cache.has(r));
        const allow = [discord_js_1.PermissionFlagsBits.ViewChannel, discord_js_1.PermissionFlagsBits.SendMessages, discord_js_1.PermissionFlagsBits.ReadMessageHistory, discord_js_1.PermissionFlagsBits.AttachFiles, discord_js_1.PermissionFlagsBits.EmbedLinks];
        try {
            const ch = await guild.channels.create({
                name: `${cat.key}-${String(number).padStart(4, '0')}`, type: discord_js_1.ChannelType.GuildText,
                parent: cfg.categoryId && guild.channels.cache.has(cfg.categoryId) ? cfg.categoryId : undefined,
                topic: `Ticket #${number} | ${i.user.tag} | ${cat.label}`,
                permissionOverwrites: [
                    { id: guild.id, deny: [discord_js_1.PermissionFlagsBits.ViewChannel] },
                    { id: i.user.id, allow },
                    ...support.map((id) => ({ id, allow })),
                    { id: this.bot.user.id, allow: [...allow, discord_js_1.PermissionFlagsBits.ManageChannels] },
                ],
                reason: `Ticket #${number}`,
            });
            this.bot.db.run('INSERT INTO tickets (guild_id, channel_id, user_id, number, category, subject, status, created_at) VALUES (?, ?, ?, ?, ?, ?, \'open\', ?)', guild.id, ch.id, i.user.id, number, cat.key, subject, Date.now());
            await ch.send({
                content: `<@${i.user.id}> ${support.map((r) => `<@&${r}>`).join(' ')}`.trim(),
                allowedMentions: { users: [i.user.id], roles: support },
                embeds: [(0, ui_1.card)(this.bot, { emoji: cat.emoji, title: `Ticket #${number}: ${(0, util_1.clip)(subject, 80)}`, color: 'brand', desc: (0, util_1.clip)(details, 900), fields: [{ name: 'Category', value: cat.label, inline: true }, { name: 'Opened by', value: `<@${i.user.id}>`, inline: true }] })],
                components: [(0, ui_1.rowOf)((0, ui_1.button)(this.bot, 'ticket:claim', 'Claim', discord_js_1.ButtonStyle.Success, 'crown'), (0, ui_1.button)(this.bot, 'ticket:close', 'Close', discord_js_1.ButtonStyle.Danger, 'trash'))],
            });
            void this.bot.logs.send(guild, 'ticket', (0, ui_1.card)(this.bot, { emoji: 'ticket', title: 'Ticket opened', color: 'success', thumb: false, desc: `#${number} <#${ch.id}> by <@${i.user.id}> (${cat.label})` }));
            await i.editReply({ embeds: [ui_1.ui.ok(this.bot, `Your ticket is ready: <#${ch.id}>`)] });
        }
        catch (err) {
            log.warn(`ticket creation failed: ${(0, util_1.errMsg)(err)}`);
            await i.editReply({ embeds: [ui_1.ui.fail(this.bot, 'I could not create the ticket channel. Ask an admin to check my permissions.')] });
        }
    }
    async transcript(ch) {
        const all = [];
        let before;
        for (let n = 0; n < 10; n++) {
            const batch = await ch.messages.fetch({ limit: 100, before }).catch(() => null);
            if (!batch?.size)
                break;
            all.push(...batch.values());
            before = batch.last()?.id;
            if (batch.size < 100)
                break;
        }
        all.reverse();
        const rows = all.map((m) => `<div class="m"><img src="${html(m.author.displayAvatarURL({ size: 64 }))}"><div><b>${html(m.member?.displayName ?? m.author.username)}</b> <i>${m.createdAt.toISOString().replace('T', ' ').slice(0, 19)}</i><p>${html(m.content).replace(/\n/g, '<br>')}${m.attachments.map((a) => `<br><a href="${html(a.url)}">${html(a.name)}</a>`).join('')}${m.embeds.length ? '<br><i>[embed]</i>' : ''}</p></div></div>`).join('\n');
        const doc = `<!doctype html><meta charset="utf-8"><title>${html(ch.name)}</title><style>body{background:#1e1f22;color:#dbdee1;font:14px sans-serif;padding:24px}.m{display:flex;gap:10px;margin:10px 0}img{width:36px;height:36px;border-radius:50%}p{margin:2px 0}i{color:#80848e;font-size:12px}a{color:#00a8fc}</style><h2>#${html(ch.name)}</h2>${rows}`;
        return { file: new discord_js_1.AttachmentBuilder(Buffer.from(doc, 'utf8'), { name: `${ch.name}-transcript.html` }), count: all.length };
    }
    async close(guild, ch, t, byId, why) {
        const { file, count } = await this.transcript(ch);
        this.bot.db.run("UPDATE tickets SET status = 'closed', closed_at = ? WHERE id = ?", Date.now(), t.id);
        const embed = (0, ui_1.card)(this.bot, { emoji: 'ticket', title: `Ticket #${t.number} closed`, color: 'warning', thumb: false, desc: `Opened by <@${t.user_id}>, closed by <@${byId}> ${(0, util_1.ts)(Date.now())}\n${count} messages saved.\n${why}` });
        void this.bot.logs.send(guild, 'ticket', embed, [file]);
        if (this.bot.settings.get(guild.id).tickets.transcripts) {
            const user = await this.bot.users.fetch(t.user_id).catch(() => null);
            await user?.send({ embeds: [embed], files: [new discord_js_1.AttachmentBuilder(file.attachment, { name: file.name ?? 'transcript.html' })] }).catch(() => undefined);
        }
        setTimeout(() => void ch.delete(`Ticket #${t.number} closed`).catch(() => undefined), 5000);
    }
}
exports.TicketService = TicketService;
//# sourceMappingURL=service.js.map