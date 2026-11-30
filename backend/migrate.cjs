const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const { Client } = require('pg');
const { createPgConnectionConfig } = require('./pg-connection-config.cjs');

async function main() {
  const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL;
  if (process.env.NODE_ENV === 'production' && !migrationDatabaseUrl) {
    throw new Error(
      'Configure MIGRATION_DATABASE_URL com a URI administrativa do Supabase; DATABASE_URL é reservada para a API.',
    );
  }
  const connectionString = migrationDatabaseUrl || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      'Configure MIGRATION_DATABASE_URL ou DATABASE_URL antes de aplicar as migrations.',
    );
  }

  const migrationsDir = path.resolve(__dirname, '..', 'database', 'migrations');
  const client = new Client(createPgConnectionConfig(connectionString));
  await client.connect();

  try {
    const appDbPassword = process.env.APP_DB_PASSWORD;
    if (appDbPassword) {
      const { rows } = await client.query(
        `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole
         FROM pg_roles WHERE rolname = 'mente_clara_app'`,
      );
      if (rows.length) {
        const role = rows[0];
        if (!role.rolcanlogin || role.rolsuper || role.rolcreatedb || role.rolcreaterole) {
          throw new Error(
            'A role mente_clara_app existente precisa ser limitada; revise seus atributos no Supabase antes de implantar.',
          );
        }
      } else {
        const { rows: statements } = await client.query(
          `SELECT format(
            'CREATE ROLE mente_clara_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD %L',
            $1::text
          ) AS statement`,
          [appDbPassword],
        );
        await client.query(statements[0].statement);

        const databaseName = decodeURIComponent(
          new URL(connectionString).pathname.slice(1),
        );
        const databaseIdentifier = `"${databaseName.replace(/"/g, '""')}"`;
        await client.query(
          `GRANT CONNECT ON DATABASE ${databaseIdentifier} TO mente_clara_app`,
        );
        await client.query(
          'GRANT USAGE ON SCHEMA public TO mente_clara_app',
        );
      }
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        versao text PRIMARY KEY,
        aplicada_em timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = fs
      .readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const version = path.basename(file, '.sql');
      const applied = await client.query(
        'SELECT 1 FROM public.schema_migrations WHERE versao = $1',
        [version],
      );

      if (applied.rowCount) {
        console.log(`[migrate] Já aplicada: ${file}`);
        continue;
      }

      console.log(`[migrate] Aplicando: ${file}`);
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    console.log('[migrate] Banco atualizado.');
  } finally {
    await client.end();
  }
}

main().catch(error => {
  console.error('[migrate] Falha ao atualizar o banco:', error.message);
  process.exitCode = 1;
});
