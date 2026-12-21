import { Bot } from './client';
import { config } from './core/config';
import { logger } from './core/logger';
import { loadCommands, loadEvents } from './core/registry';

async function main(): Promise<void> {
  if (!config.token) {
    logger.error('DISCORD_TOKEN is missing. Copy .env.example to .env and put your bot token in it.');
    process.exit(1);
  }
  const bot = new Bot();
  loadCommands(bot);
  loadEvents(bot);

  let closing = false;
  const stop = (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info(`${signal} received, shutting down cleanly`);
    bot.shutdown().catch(() => undefined).finally(() => process.exit(0));
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('unhandledRejection', (err) => logger.error('unhandled rejection', err));
  process.on('uncaughtException', (err) => logger.error('uncaught exception', err));

  await bot.login(config.token);
}

main().catch((err) => {
  logger.error('fatal start-up error', err);
  process.exit(1);
});
