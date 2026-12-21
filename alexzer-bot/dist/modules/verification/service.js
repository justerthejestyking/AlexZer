"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VerificationService = void 0;
const discord_js_1 = require("discord.js");
const cache_1 = require("../../core/cache");
const logger_1 = require("../../core/logger");
const ui_1 = require("../../core/ui");
const util_1 = require("../../core/util");
const log = (0, logger_1.createLogger)('verify');
const POOL = ['shield', 'lock', 'crown', 'bolt', 'ticket', 'role', 'scan', 'nuke', 'siren', 'sparkle', 'clock', 'ping'];
const rnd = (n) => Math.floor(Math.random() * n);
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [b[i], b[j]] = [b[j], b[i]];
} return b; };
/** Verification gate: animated-icon puzzle (default), maths modal, or plain button. Unverified members only see #verify. */
class VerificationService {
    bot;
    challenges = new cache_1.TTLCache(180_000, 2000);
    blocked = new cache_1.TTLCache(300_000, 2000);
    constructor(bot) {
        this.bot = bot;
    }
    panel(guild) {
        const embed = (0, ui_1.card)(this.bot, {
            emoji: 'verified', title: `Verify to enter ${guild.name}`, color: 'cyan',
            desc: 'Press **Verify** and solve the quick puzzle. This keeps raid bots, alts and scam accounts out.',
        });
        return { embeds: [embed], components: [(0, ui_1.rowOf)((0, ui_1.button)(this.bot, 'verify:start', 'Verify', discord_js_1.ButtonStyle.Success, 'verified'))] };
    }
    async publishPanel(guild, ch) {
        const msg = await ch.send(this.panel(guild));
        this.bot.settings.update(guild.id, (s) => { s.verification.channelId = ch.id; s.verification.panelMessageId = msg.id; });
    }
    async ensurePanel(guild) {
        const v = this.bot.settings.get(guild.id).verification;
        if (!v.enabled || !v.channelId)
            return;
        const ch = guild.channels.cache.get(v.channelId);
        if (!ch || !ch.isTextBased() || !('send' in ch))
            return;
        const existing = v.panelMessageId ? await ch.messages.fetch(v.panelMessageId).catch(() => null) : null;
        if (!existing)
            await this.publishPanel(guild, ch);
    }
    async onJoin(m) {
        const s = this.bot.settings.get(m.guild.id);
        if (!s.verification.enabled || m.user.bot || !s.roles.unverified)
            return;
        if (s.verification.mode === 'adaptive' && s.roles.verified && (0, util_1.joinRisk)(m.user.createdTimestamp, !!m.user.avatar) < 8 && Date.now() - m.user.createdTimestamp > 30 * 86_400_000) {
            await m.roles.add(s.roles.verified, 'AlexZer adaptive verification: low-risk account').catch(() => undefined);
            return;
        }
        await m.roles.add(s.roles.unverified, 'AlexZer verification: new member').catch((e) => log.debug(`unverified role: ${(0, util_1.errMsg)(e)}`));
    }
    async tick() {
        for (const g of this.bot.guilds.cache.values()) {
            const s = this.bot.settings.get(g.id);
            if (!s.verification.enabled || !s.verification.kickAfterMin || !s.roles.unverified)
                continue;
            const cutoff = Date.now() - s.verification.kickAfterMin * 60_000;
            for (const m of g.members.cache.values()) {
                if (m.roles.cache.has(s.roles.unverified) && m.joinedTimestamp && m.joinedTimestamp < cutoff && m.kickable) {
                    await this.bot.mod.kick(m, this.bot.user?.id ?? '0', 'Did not verify in time', false).catch(() => undefined);
                }
            }
        }
    }
    async handle(_bot, i, parts) {
        if (!i.inCachedGuild())
            return;
        const cfg = this.bot.settings.get(i.guildId);
        const eph = discord_js_1.MessageFlags.Ephemeral;
        if (!cfg.verification.enabled) {
            await i.reply({ embeds: [ui_1.ui.fail(this.bot, 'Verification is turned off.')], flags: eph });
            return;
        }
        const member = i.member;
        if (cfg.roles.verified && member.roles.cache.has(cfg.roles.verified)) {
            await i.reply({ embeds: [ui_1.ui.info(this.bot, 'You are already verified.')], flags: eph });
            return;
        }
        const key = `${i.guildId}:${i.user.id}`;
        if (this.blocked.has(key)) {
            await i.reply({ embeds: [ui_1.ui.warn(this.bot, 'Too many wrong answers. Try again in a few minutes.')], flags: eph });
            return;
        }
        if (parts[1] === 'start' && i.isButton()) {
            const mode = cfg.verification.mode === 'adaptive' ? 'icon' : cfg.verification.mode;
            if (mode === 'button') {
                await this.grant(member);
                await i.reply({ embeds: [ui_1.ui.ok(this.bot, 'You are verified. Welcome in!')], flags: eph });
                return;
            }
            const icons = POOL.filter((k) => this.bot.icons.comp(k));
            if (mode === 'icon' && icons.length >= 5) {
                const options = shuffle(icons).slice(0, 5);
                const target = options[rnd(5)];
                this.challenges.set(key, { answer: target, tries: 0 });
                await i.reply({
                    embeds: [(0, ui_1.card)(this.bot, { emoji: target, title: 'Prove you are human', desc: `Click the **${target}** icon.`, color: 'cyan', thumb: target })],
                    components: [new discord_js_1.ActionRowBuilder().addComponents(options.map((k) => (0, ui_1.button)(this.bot, `verify:pick:${k}`, '', discord_js_1.ButtonStyle.Secondary, k)))],
                    flags: eph,
                });
                return;
            }
            const a = 3 + rnd(17);
            const b = 3 + rnd(17);
            this.challenges.set(key, { answer: String(a + b), tries: 0 });
            await i.showModal(new discord_js_1.ModalBuilder().setCustomId('verify:math').setTitle('Verification').addComponents(new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.TextInputBuilder().setCustomId('answer').setLabel(`What is ${a} + ${b}?`).setStyle(discord_js_1.TextInputStyle.Short).setRequired(true).setMaxLength(3))));
            return;
        }
        const ch = this.challenges.get(key);
        if (!ch) {
            await i.reply({ embeds: [ui_1.ui.warn(this.bot, 'That puzzle expired. Press Verify again.')], flags: eph });
            return;
        }
        const given = parts[1] === 'pick' ? parts[2] : i.isModalSubmit() ? i.fields.getTextInputValue('answer').trim() : '';
        if (given === ch.answer) {
            this.challenges.delete(key);
            await this.grant(member);
            const done = { embeds: [ui_1.ui.ok(this.bot, 'You are verified. Welcome in!')], components: [] };
            if (i.isButton())
                await i.update(done);
            else
                await i.reply({ ...done, flags: eph });
            return;
        }
        ch.tries++;
        if (ch.tries >= 3) {
            this.challenges.delete(key);
            this.blocked.set(key, true);
        }
        const bad = { embeds: [ui_1.ui.fail(this.bot, ch.tries >= 3 ? 'Too many wrong answers. Try again in a few minutes.' : 'Wrong answer, try again.')], components: ch.tries >= 3 || !i.isButton() ? [] : undefined };
        if (i.isButton())
            await i.update(bad);
        else
            await i.reply({ ...bad, flags: eph });
    }
    async grant(member) {
        const s = this.bot.settings.get(member.guild.id);
        if (s.roles.verified)
            await member.roles.add(s.roles.verified, 'AlexZer verification passed');
        if (s.roles.unverified && member.roles.cache.has(s.roles.unverified))
            await member.roles.remove(s.roles.unverified, 'AlexZer verification passed');
        void this.bot.logs.send(member.guild, 'member', (0, ui_1.card)(this.bot, { emoji: 'verified', title: 'Member verified', color: 'success', thumb: false, desc: `<@${member.id}> passed verification.` }));
    }
}
exports.VerificationService = VerificationService;
//# sourceMappingURL=service.js.map