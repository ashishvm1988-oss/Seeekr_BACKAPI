const { table_names } = require("#src/globals/constants");

// Root cause of the provider-signup 400 ("Incorrect string value: '\xED\xA0...'
// for column 'about'"): the DB connection in src/helpers/db.js was pinned to
// the legacy `utf8` MySQL charset, which only supports 3-byte characters.
// Emoji (and a few other common symbols) are 4-byte UTF-8 and need `utf8mb4`.
// Changing the connection charset (done alongside this migration) only
// affects *new* connections — it doesn't change what charset the
// already-created tables/columns store data as, so without this migration
// every one of these tables would keep rejecting emoji even after the
// connection fix. CONVERT TO CHARACTER SET rewrites every character column
// in the table (not just one column), so this also covers messages, review
// content, portfolio captions, etc. — anywhere a customer or provider might
// type an emoji, not just the signup "about" field that happened to be the
// first one hit.
const TABLES = Object.values(table_names);

exports.up = async function(knex) {
  for (const t of TABLES) {
    const exists = await knex.schema.hasTable(t);
    if (!exists) continue;
    await knex.raw(`ALTER TABLE \`${t}\` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  }
};

exports.down = async function(knex) {
  // Not provided on purpose: reverting to utf8 would reintroduce the
  // "Incorrect string value" crash on any row that by then contains emoji
  // (e.g. the very about-text that triggered this fix), so rolling back
  // this migration is not a safe automatic operation.
};
