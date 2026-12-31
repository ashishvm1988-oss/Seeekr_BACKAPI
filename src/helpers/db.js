const knex = require('knex').knex
const path = require('path');

require('dotenv-safe').config();

const options = {
    client: 'mysql2',
    connection: {
        host: process.env.DB_HOST,
        port: process.env.DB_PORT,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
        // Was 'utf8' (MySQL's legacy 3-byte-max charset), which cannot
        // represent emoji or other 4-byte UTF-8 characters. Any insert
        // containing one — e.g. a provider's "about" text, a chat message —
        // failed with "Incorrect string value" and surfaced to the user as a
        // generic 400. utf8mb4 is MySQL's actual full-Unicode charset; the
        // existing tables also need converting (see the
        // 20261231120000_convert-tables-to-utf8mb4 migration) since this
        // setting only affects new connections, not already-created columns.
        charset: 'utf8mb4'
    },
    // Lets app.js call db.migrate.latest() on boot (see app.js) — there's no
    // separate deploy step to run `knex migrate:latest` on Railway, so the
    // app applies any pending migrations itself before it starts accepting
    // requests. Same directory the knex CLI uses (see knexfile.js).
    migrations: {
        tableName: 'knex_migrations',
        directory: path.join(__dirname, '..', '..', 'db', 'migrations'),
    },
}

module.exports = knex(options);
