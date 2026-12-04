import { createServer } from './app.js';
import { runOnlineSqliteBackup } from './db/backup.js';

async function main() {
  const instance = await createServer();
  const { app, config, dbCtx } = instance;

  let backupTimer: NodeJS.Timeout | null = null;
  if (config.backupEnabled) {
    const intervalMs = config.backupIntervalHours * 60 * 60 * 1000;
    backupTimer = setInterval(() => {
      try {
        runOnlineSqliteBackup(dbCtx.sqlite, config.dataDir, config.backupRetentionCount);
        app.log.info('Scheduled SQLite online backup completed');
      } catch (err) {
        app.log.error({ err }, 'Scheduled SQLite online backup failed');
      }
    }, intervalMs);
    backupTimer.unref();
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down server...');
    if (backupTimer) clearInterval(backupTimer);
    await instance.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    `PM 文档托管中心已启动: http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}${config.basePath || '/'}`,
  );
}

main().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
