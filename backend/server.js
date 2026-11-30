const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

function getRuntimeConnectionString() {
  // The migration URL is only needed by the build-time migration command.
  // Never keep this administrative credential in the API process environment.
  delete process.env.MIGRATION_DATABASE_URL;
  const connectionString = process.env.DATABASE_URL;
  const appDbPassword = process.env.APP_DB_PASSWORD;
  if (!connectionString || !appDbPassword) return connectionString;

  const url = new URL(connectionString);
  const usernameParts = decodeURIComponent(url.username).split('.');
  url.username = usernameParts.length > 1
    ? `mente_clara_app.${usernameParts.slice(1).join('.')}`
    : 'mente_clara_app';
  url.password = appDbPassword;

  // The API only needs the limited application role after startup.
  delete process.env.DATABASE_URL;
  delete process.env.APP_DB_PASSWORD;
  return url.toString();
}

const runtimeConnectionString = getRuntimeConnectionString();
const { Pool } = require('pg');
const { createApp } = require('./app');
const { createPgConnectionConfig } = require('./pg-connection-config.cjs');
const pool = new Pool({
  ...createPgConnectionConfig(runtimeConnectionString),
  connectionTimeoutMillis: 5000,
});
const app = createApp({ pool, jwtSecret: process.env.JWT_SECRET });
const server = app.listen(
  Number(process.env.PORT || 3001),
  process.env.HOST || '127.0.0.1',
  () => {
    console.log(
      'API Mente Clara pronta na porta ' + (process.env.PORT || 3001),
    );
  },
);
async function stop() {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
