"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("./client");
const config_1 = require("./core/config");
const logger_1 = require("./core/logger");
const registry_1 = require("./core/registry");
async function main() {
    if (!config_1.config.token) {
        logger_1.logger.error('DISCORD_TOKEN is missing. Copy .env.example to .env and put your bot token in it.');
        process.exit(1);
    }
    const bot = new client_1.Bot();
    (0, registry_1.loadCommands)(bot);
    (0, registry_1.loadEvents)(bot);
    let closing = false;
    const stop = (signal) => {
        if (closing)
            return;
        closing = true;
        logger_1.logger.info(`${signal} received, shutting down cleanly`);
        bot.shutdown().catch(() => undefined).finally(() => process.exit(0));
    };
    process.on('SIGINT', () => stop('SIGINT'));
    process.on('SIGTERM', () => stop('SIGTERM'));
    process.on('unhandledRejection', (err) => logger_1.logger.error('unhandled rejection', err));
    process.on('uncaughtException', (err) => logger_1.logger.error('uncaught exception', err));
    await bot.login(config_1.config.token);
}
main().catch((err) => {
    logger_1.logger.error('fatal start-up error', err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map