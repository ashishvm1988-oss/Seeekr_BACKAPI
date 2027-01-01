const { table_names } = require("#src/globals/constants");

// Ashish asked (Jan 1) to add a new "Architects / Contractors" category —
// a real provider already signed up as an architect with nowhere to be
// categorized. Purely additive: unlike the original flatten-categories
// migration, this does NOT delete/replace the existing taxonomy, just
// appends one more category + its matching 1:1 subcategory, following the
// same category/sub_category pairing every other category already uses
// (so it works with the existing category_id / sub_category_id search
// filters, the provider "services" chips, and the signup tag-picker with
// no other code changes needed).
//
// Removing "Wellness Counsellors" (also requested) is deliberately NOT
// done here — that's a separate, slightly more involved change (existing
// providers are tagged under it; deleting the category cascades and clears
// their service tags) and shouldn't block this time-sensitive addition.
const NEW_CATEGORY = { name: 'Architects / Contractors', color: '#A16207' };

/**
 * @param { import("knex").Knex } knex
 */
exports.up = async function (knex) {
    const existing = await knex(table_names.categories).where({ name: NEW_CATEGORY.name }).first();
    if (existing) return; // Already there — safe to re-run.

    const [id] = await knex(table_names.categories).insert({
        name: NEW_CATEGORY.name,
        color: NEW_CATEGORY.color,
        created: knex.fn.now(),
    });
    await knex(table_names.sub_category).insert({
        name: NEW_CATEGORY.name,
        category_id: id,
    });
};

/**
 * @param { import("knex").Knex } knex
 */
exports.down = async function (knex) {
    // Cascades to sub_category / provider_subcategories — fine here since
    // this category is brand new and has no real provider tags yet at the
    // point this would reasonably be rolled back.
    await knex(table_names.categories).where({ name: NEW_CATEGORY.name }).del();
};
