const { table_names } = require("#src/globals/constants");

// 20261222120000_add-created-to-users.js added `created` with no DB-level
// default, and user.handler.js's signup create() never set it on insert —
// so every real signup since then got created=NULL (confirmed: 4 genuine
// provider signups, e.g. "Goldensymmetry", "Sai Vidya Consultants",
// "Tattva ventures", "A Square Buildtech", all NULL). NULL is falsy, and the
// admin activity feed (admin_user.handler.js get_activity) drops any event
// whose `at` is falsy, so these real signups were invisible in "Recent
// activity" and never counted toward signups_today — even though the
// accounts themselves existed and worked fine. This is why the owner saw
// new providers able to log in but couldn't find them on the dashboard.
//
// Fix is two-part (this migration + the user.handler.js change alongside
// it): backfill the already-affected NULL rows to now() (their real signup
// time wasn't captured, so this is the same best-effort approach the
// original migration used), then give the column both a default and
// NOT NULL so this class of bug can't silently recur even if some other
// insert path forgets to set it explicitly.
exports.up = async function(knex) {
  await knex(table_names.users).whereNull('created').update({ created: knex.fn.now() });
  await knex.schema.alterTable(table_names.users, table => {
    table.datetime('created').notNullable().defaultTo(knex.fn.now()).alter();
  });
};

exports.down = async function(knex) {
  await knex.schema.alterTable(table_names.users, table => {
    table.datetime('created').nullable().alter();
  });
};
