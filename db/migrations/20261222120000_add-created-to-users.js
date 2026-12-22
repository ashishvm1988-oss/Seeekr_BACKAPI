const { table_names } = require("#src/globals/constants");

/**
 * The `users` table is the only core table with no signup timestamp — every
 * other table (messages, categories, schedule_bookings, etc.) has one. The
 * owner activity dashboard needs to place signups on the same timeline as
 * messages/bookings, so this adds one. Existing rows get `now()` as a
 * backfill (we don't know their real signup time), which only affects their
 * position in historical activity feeds, not anything functional.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function(knex) {
  await knex.schema.alterTable(table_names.users, table => {
    table.datetime('created');
  });
  await knex(table_names.users).whereNull('created').update({ created: knex.fn.now() });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function(knex) {
  await knex.schema.alterTable(table_names.users, table => {
    table.dropColumn('created');
  });
};
