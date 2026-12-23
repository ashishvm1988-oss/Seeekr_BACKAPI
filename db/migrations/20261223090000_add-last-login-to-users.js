const { table_names } = require("#src/globals/constants");

/**
 * Tracks the last time each user successfully logged in, set only in
 * auth.handler.js's login() — never at signup. That makes this a measure
 * of people coming back to the app, distinct from `created` (signup time):
 * a non-null value here means the account has been used again since it
 * was made. The owner activity dashboard uses it for "active today" and
 * "returning users" stats.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function(knex) {
  await knex.schema.alterTable(table_names.users, table => {
    table.datetime('last_login').nullable();
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function(knex) {
  await knex.schema.alterTable(table_names.users, table => {
    table.dropColumn('last_login');
  });
};
