const fs = require('node:fs');
const path = require('node:path');

const supabaseCa = fs.readFileSync(
  path.join(__dirname, 'supabase-prod-ca-2021.crt'),
  'utf8',
);

function createPgConnectionConfig(connectionString) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is required.');
  }

  const url = new URL(connectionString);
  const usesSupabase =
    url.hostname.endsWith('.pooler.supabase.com') ||
    url.hostname.endsWith('.supabase.co');

  if (!usesSupabase) {
    return { connectionString };
  }

  // pg-connection-string's current default treats sslmode=require as
  // verify-full, but its default CA store does not include Supabase's CA.
  // Remove sslmode from the URL and supply Supabase's CA explicitly so TLS
  // encryption and certificate/hostname verification both remain enabled.
  url.searchParams.delete('sslmode');
  url.searchParams.delete('sslrootcert');

  return {
    connectionString: url.toString(),
    ssl: {
      ca: supabaseCa,
      rejectUnauthorized: true,
    },
  };
}

module.exports = { createPgConnectionConfig };
