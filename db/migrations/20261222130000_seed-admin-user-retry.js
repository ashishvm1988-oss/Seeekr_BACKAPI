const bcrypt = require('bcrypt');
const { table_names } = require("#src/globals/constants");
const SALT_ROUNDS = 12;

// The original seed-admin-user migration ran once already while
// ADMIN_SEED_PASSWORD wasn't set yet, so it hit its no-op branch and Knex
// marked it as "applied" — it will never run again even now that the
// variable exists. This is a separate migration (new timestamp) so Knex
// runs it on the next boot regardless, picking up where that one left off.
exports.up = async function(knex) {
  const existing = await knex(table_names.admin_users).where({ user_name: 'ashish' }).first();
  if (existing) return;
  const seedPassword = process.env.ADMIN_SEED_PASSWORD;
  if (!seedPassword) {
    console.warn('seed-admin-user-retry: ADMIN_SEED_PASSWORD not set — skipping. Set it in Railway and redeploy to create the admin login.');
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

exports.down = async function(knex) {
  await knex(table_names.admin_users).where({ user_name: 'ashish' }).del();
};
