import { createApp } from './app.js';
import { loadConfig } from './config.js';

const cfg = loadConfig();
if (!cfg.adminToken) {
  console.warn('AQUA_ADMIN_TOKEN is not set: POST /api/config and POST /api/reset are disabled.');
}
const app = createApp(cfg);

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  app.http.log.info({ signal }, 'shutting down');
  try {
    await app.stop();
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

app.start().catch((err) => {
  console.error('startup failed', err);
  process.exit(1);
});
