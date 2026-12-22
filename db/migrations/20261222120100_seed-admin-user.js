const bcrypt = require('bcrypt');
const { table_names } = require("#src/globals/constants");

const SALT_ROUNDS = 12;

/**
 * One owner login for the new admin dashboard (GET /admin_users/activity).
 * The password never lives in source control: it's read from the
 * ADMIN_SEED_PASSWORD Railway variable at migration time, hashed, and only
 * the hash is stored — the variable itself can be removed afterwards.
 * Safe to run more than once (skips if the row, or the env var, is missing).
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function(knex) {
  const existing = await knex(table_names.admin_users).where({ user_name: 'ashish' }).first();
  if (existing) return;

  const seedPassword = process.env.ADMIN_SEED_PASSWORD;
  if (!seedPassword) {
    console.warn('seed-admin-user: ADMIN_SEED_PASSWORD not set — skipping. Set it in Railway and redeploy to create the admin login.');
    return;
  }

  const password = await bcrypt.hash(seedPassword, SALT_ROUNDS);
  await knex(table_names.admin_users).insert({
    user_name: 'ashish',
    password,
    email: 'ashishvm1988@gmail.com',
    deleted: false,
  });
};

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.down = async function(knex) {
  await knex(table_names.admin_users).where({ user_name: 'ashish' }).del();
};
