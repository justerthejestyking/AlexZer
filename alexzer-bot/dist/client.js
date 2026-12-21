"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Bot = void 0;
const discord_js_1 = require("discord.js");
const access_1 = require("./core/access");
const config_1 = require("./core/config");
const database_1 = require("./core/database");
const emojis_1 = require("./core/emojis");
const logger_1 = require("./core/logger");
const metrics_1 = require("./core/metrics");
const ratelimit_1 = require("./core/ratelimit");
const scheduler_1 = require("./core/scheduler");
const settings_1 = require("./core/settings");
const service_1 = require("./modules/antialt/service");
const service_2 = require("./modules/antinuke/service");
const service_3 = require("./modules/antiraid/service");
const service_4 = require("./modules/antiscam/service");
const service_5 = require("./modules/antispam/service");
const service_6 = require("./modules/automod/service");
const service_7 = require("./modules/logging/service");
const vault_1 = require("./modules/logging/vault");
const service_8 = require("./modules/moderation/service");
const service_9 = require("./modules/reactionroles/service");
const messages_1 = require("./modules/recovery/messages");
const service_10 = require("./modules/recovery/service");
const service_11 = require("./modules/setup/service");
const service_12 = require("./modules/tickets/service");
const service_13 = require("./modules/unnsfw/service");
const service_14 = require("./modules/verification/service");
const log = (0, logger_1.createLogger)('bot');
class Bot extends discord_js_1.Client {
    db = new database_1.Db(config_1.config.dbPath);
    settings = new settings_1.SettingsStore(this.db);
    metrics = new metrics_1.Metrics();
    limiter = new ratelimit_1.CommandLimiter();
    queue = new ratelimit_1.ActionQueue(4, 25);
    keyed = new ratelimit_1.KeyedQueue();
    commands = new discord_js_1.Collection();
    contextMenus = new discord_js_1.Collection();
    components = new discord_js_1.Collection();
    icons = new emojis_1.EmojiManager(this);
    access = new access_1.Access(this);
    mod = new service_8.ModerationService(this);
    logs = new service_7.LogService(this);
    vault = new vault_1.VaultService(this);
    msgs = new messages_1.MessageVault(this);
    recovery = new service_10.RecoveryService(this);
    nuke = new service_2.AntiNukeService(this);
    antiraid = new service_3.AntiRaidService(this);
    antispam = new service_5.AntiSpamService(this);
    antiscam = new service_4.AntiScamService(this);
    antialt = new service_1.AntiAltService(this);
    verification = new service_14.VerificationService(this);
    automod = new service_6.AutoModService(this);
    unnsfw = new service_13.UnNsfwService(this);
    tickets = new service_12.TicketService(this);
    rroles = new service_9.ReactionRoleService(this);
    setup = new service_11.SetupService(this);
    scheduler = new scheduler_1.Scheduler(this);
    constructor() {
        super({
            intents: [discord_js_1.GatewayIntentBits.Guilds, discord_js_1.GatewayIntentBits.GuildMembers, discord_js_1.GatewayIntentBits.GuildModeration, discord_js_1.GatewayIntentBits.GuildMessages, discord_js_1.GatewayIntentBits.MessageContent, discord_js_1.GatewayIntentBits.GuildMessageReactions, discord_js_1.GatewayIntentBits.GuildVoiceStates],
            partials: [discord_js_1.Partials.Message, discord_js_1.Partials.Channel, discord_js_1.Partials.Reaction, discord_js_1.Partials.User, discord_js_1.Partials.GuildMember],
            allowedMentions: { parse: [], repliedUser: false },
            makeCache: discord_js_1.Options.cacheWithLimits({
                ...discord_js_1.Options.DefaultMakeCacheSettings,
                MessageManager: 50,
                PresenceManager: 0,
                ReactionManager: 0,
                GuildScheduledEventManager: 0,
                StageInstanceManager: 0,
                ThreadMemberManager: 0,
            }),
            sweepers: { ...discord_js_1.Options.DefaultSweeperSettings, messages: { interval: 300, lifetime: 1800 } },
            rest: { timeout: 10_000, retries: 3 },
        });
        this.rest.on('rateLimited', (info) => log.debug(`rate limited on ${info.method} ${info.route}: retry in ${info.timeToReset}ms`));
    }
    /** Periodic memory hygiene for the small hosting plans. */
    sweep() {
        this.limiter.sweep();
        this.nuke.sweep();
        this.antispam.sweep();
        this.antiraid.sweep();
    }
    async shutdown() {
        this.scheduler.stop();
        this.msgs.flush();
        await this.destroy();
        this.db.close();
    }
}
exports.Bot = Bot;
//# sourceMappingURL=client.js.map