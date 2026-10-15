// setup-db.cjs
// Run this ONCE to create the tables in a new database from schema.sql.
//
// Put this file in your backend folder, next to schema.sql, then run:
//   node setup-db.cjs
//
// It reads DATABASE_URL from backend/.env, shows you which database it is
// about to change, and waits for you to type "yes" before doing anything.

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { Client } = require('pg');

// --- Read backend/.env (no extra packages needed) ---
function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase());
    })
  );
}

async function main() {
  loadEnv();

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL was not found. Check that backend/.env exists and has a DATABASE_URL line.');
    process.exit(1);
  }

  let host, dbName;
  try {
    const parsed = new URL(url);
    host = parsed.hostname;
    dbName = parsed.pathname.replace('/', '');
  } catch {
    console.error('DATABASE_URL does not look like a valid address. Copy it again from Render.');
    process.exit(1);
  }

  const schemaFile = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(__dirname, 'schema.sql');
  if (!fs.existsSync(schemaFile)) {
    console.error('Could not find schema.sql at: ' + schemaFile);
    process.exit(1);
  }
  const sql = fs.readFileSync(schemaFile, 'utf8');

  console.log('\nThis will create the tables in:');
  console.log('  Server:   ' + host);
  console.log('  Database: ' + dbName);
  console.log('\nMake sure this is the EKHAYA database, not Phumelela.');
  const answer = await ask('Type "yes" to continue: ');
  if (answer !== 'yes') {
    console.log('Cancelled. Nothing was changed.');
    process.exit(0);
  }

  const isLocal = host === 'localhost' || host === '127.0.0.1';
  const client = new Client({
    connectionString: url,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });

  try {
    await client.connect();
    await client.query(sql);

    const tables = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    );
    const indexes = await client.query(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname LIKE '%student_number%' ORDER BY indexname"
    );

    console.log('\nDone. Tables in this database:');
    tables.rows.forEach((r) => console.log('  - ' + r.table_name));
    console.log('\nStudent number rules (one entry per student number):');
    indexes.rows.forEach((r) => console.log('  - ' + r.indexname));
    console.log('\nIf you can see applications, reservations and contact_messages above, the database is ready.');
  } catch (err) {
    console.error('\nSomething went wrong: ' + err.message);
    if (/ENOTFOUND|ECONNREFUSED|timeout/i.test(err.message)) {
      console.error('Hint: the database address may be wrong. Use the External Database URL from Render.');
    }
    if (/SSL|certificate/i.test(err.message)) {
      console.error('Hint: this is a secure-connection problem. Tell me the full message and I will help.');
    }
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

main();
