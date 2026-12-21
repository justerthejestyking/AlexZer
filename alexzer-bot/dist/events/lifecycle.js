"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.events = void 0;
const discord_js_1 = require("discord.js");
const config_1 = require("../core/config");
const logger_1 = require("../core/logger");
const registry_1 = require("../core/registry");
const ui_1 = require("../core/ui");
const util_1 = require("../core/util");
const types_1 = require("../types");
const log = (0, logger_1.createLogger)('ready');
exports.events = [
    (0, types_1.on)(discord_js_1.Events.ClientReady, async (bot, client) => {
        log.info(`${client.user.tag} online | ${client.guilds.cache.size} servers | database: ${bot.db.driver}`);
        await (0, registry_1.registerCommands)(bot).catch((e) => log.error(`command registration failed: ${(0, util_1.errMsg)(e)}`));
        bot.scheduler.start();
        const updatePresence = () => client.user.setPresence({ activities: [{ name: `${client.guilds.cache.size} servers | /help`, type: discord_js_1.ActivityType.Watching }], status: 'online' });
        updatePresence();
        setInterval(updatePresence, 600_000).unref();
        log.info(`invite: https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=8&scope=bot%20applications.commands`);
        // Warm-up work never blocks the gateway handlers.
        void (async () => {
            if (config_1.config.emojiSync)
                await bot.icons.sync().catch((e) => log.warn(`emoji sync failed: ${(0, util_1.errMsg)(e)}`));
            await bot.antiscam.loadFeed();
            for (const g of client.guilds.cache.values()) {
                try {
                    if (!bot.recovery.getSnapshot(g.id))
                        await bot.recovery.take(g);
                    await bot.vault.heal(g, true);
                    await bot.verification.ensurePanel(g);
                    await bot.tickets.ensurePanel(g);
                }
                catch (e) {
                    log.debug(`warm-up for ${g.id}: ${(0, util_1.errMsg)(e)}`);
                }
                await (0, util_1.sleep)(300);
            }
            log.info('warm-up finished');
        })();
    }, true),
    (0, types_1.on)(discord_js_1.Events.GuildCreate, async (bot, guild) => {
        if (!bot.settings.isNew(guild.id))
            return;
        bot.settings.save(guild.id);
        const ch = guild.systemChannel ?? guild.channels.cache.find((c) => c.isSendable() && c.permissionsFor(guild.members.me ?? '')?.has('SendMessages'));
        if (ch?.isSendable()) {
            await ch.send({ embeds: [(0, ui_1.card)(bot, { emoji: 'setup', title: `${config_1.config.brand} is here`, color: 'brand', desc: 'Run **/setup** (server owner) to switch on every protection in one go: anti-nuke, anti-raid, anti-spam, anti-scam, verification, log vault and auto-recovery.' })] }).catch(() => undefined);
        }
        void bot.recovery.take(guild);
    }),
    (0, types_1.on)(discord_js_1.Events.GuildDelete, (bot, guild) => { bot.settings.forget(guild.id); }),
    (0, types_1.on)(discord_js_1.Events.Error, (_bot, err) => log.error('client error', err)),
    (0, types_1.on)(discord_js_1.Events.Warn, (_bot, msg) => log.warn(msg)),
    (0, types_1.on)(discord_js_1.Events.ShardDisconnect, () => log.warn('gateway disconnected, discord.js will reconnect')),
];
//# sourceMappingURL=lifecycle.js.map