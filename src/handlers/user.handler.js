const bcrypt = require('bcrypt');
const { table_names, user_roles, CITIES } = require('#src/globals/constants');
const db = require('#src/helpers/db');
const { startTrialSubscription } = require('#src/helpers/subscription');
const { syncProviderServices } = require('#src/helpers/provider_services');
const { writeIconImage } = require('#src/helpers/image');
const { sendNewSignupOpsAlert } = require('#src/helpers/email');
const { isRateLimited } = require('#src/helpers/rate_limit');

// A real phone number is digits (with optional +, spaces, dashes,
// parentheses) — nothing a human would type has a letter in it. The bot
// traffic hitting this endpoint fills `contact` with a random alphanumeric
// string, so this one check rejects every sample of it seen so far without
// touching any genuine signup (contact is optional; omitting it still works).
const CONTACT_PATTERN = /^[0-9+()\-\s]{6,20}$/;

// Every sample of the bot traffic hitting /signup so far has come from a
// script or HTTP library, not a real browser — either no User-Agent header
// at all, or one naming the tool that made the request. A human always
// goes through the real signup page, and every real browser sends a UA
// string identifying itself as a browser, never one of these.
const AUTOMATED_UA_PATTERN = /curl|wget|python-requests|python-urllib|axios|node-fetch|go-http-client|okhttp|java\/|apache-httpclient|postmanruntime|scrapy|libwww-perl/i;

const SALT_ROUNDS = 12;

// Fields that are safe to ever send back over the API. Notably excludes
// `password` (even hashed, it never needs to leave the server) and keeps
// this as an allowlist rather than a "delete the bad field" denylist so a
// future column addition doesn't silently start leaking again.
const PUBLIC_USER_COLUMNS = [
  'id', 'username', 'email', 'role', 'contact', 'about',
  'location', 'current_location', 'country_code', 'city',
  'google_id', 'insta_id', 'deleted', 'avatar_url'
];

class UserHandler {
  static async get_all() {
    try {
      const users = await db(table_names.users).select(PUBLIC_USER_COLUMNS);
      return {
        data: users
      };
    } catch (error) {
      return { error }
    }
  }

  static async get(request) {
    try {
      let user;
      if(request.query?.id){
        user = await db(table_names.users)
          .select(PUBLIC_USER_COLUMNS)
          .where({ id: request.query.id }).first();
      } else {
        user = await db(table_names.users).select(PUBLIC_USER_COLUMNS)
      }
      return {
        data: user
      }
    } catch (error) {
      return { error }
    }
  }

  static async create(request) {
    try {
      // Anti-bot defense v2 — re-enabled 2026-12-02. The v1 checks (rate
      // limit + contact format) were switched off on 2026-12-01 for the
      // co-working launch event, where many genuine signups shared one
      // venue Wi-Fi IP. Once the event ended, a DB cleanup found ~490 fake
      // accounts had accumulated (mostly pre-dating the event, from before
      // this endpoint had any defense at all), confirming the bot traffic
      // is real and ongoing, not just an event-day spike. Re-enabling both
      // checks below plus one new layer (User-Agent filtering).
      //
      // Rate limit: raised from the old 5/hour to 20 per 15 minutes so a
      // shared venue/office Wi-Fi doesn't get genuine signups wrongly
      // blocked the way the original tighter limit did.
      if (isRateLimited(`signup:${request.ip}`, { limit: 20, windowMs: 15 * 60 * 1000 })) {
        return { message: 'Too many accounts created from this network recently. Please try again later.' };
      }

      // Every sample of the bot traffic seen so far posts straight to this
      // endpoint with a script/HTTP-library User-Agent (or none at all) —
      // it never renders the real signup page first. A real browser always
      // sends a UA string identifying itself as a browser, so this costs
      // zero genuine signups while rejecting that whole class of traffic.
      const userAgent = request.headers['user-agent'] || '';
      if (!userAgent || AUTOMATED_UA_PATTERN.test(userAgent)) {
        return { message: 'Please sign up using the Seeekr website.' };
      }

      const { username, email, password, role, contact, about, city, sub_category_ids } = request.body || {};

      if(!username || !email || !password){
        return { message: 'username, email and password are required' };
      }
      if(!role || ![user_roles.customer, user_roles.provider].includes(role)){
        return { message: `role must be one of: ${user_roles.customer}, ${user_roles.provider}` };
      }
      if(String(password).length < 8){
        return { message: 'password must be at least 8 characters' };
      }
      if(contact && !CONTACT_PATTERN.test(contact)){
        return { message: 'contact must be a valid phone number' };
      }
      // Jan 2026: city used to be free text, which let "Bangalore" /
      // "Bengaluru" / plain typos all land in the same column and quietly
      // drop out of exact-match city search. The app now only ever sends
      // one of CITIES, but this check means a non-UI caller can't
      // reintroduce a stray spelling either — same belt-and-suspenders
      // approach as the role check just above.
      if(city && !CITIES.includes(city)){
        return { message: `city must be one of: ${CITIES.join(', ')}` };
      }

      const existing = await db(table_names.users)
        .where({ email }).orWhere({ username }).first();
      if(existing){
        return { message: 'an account with that email or username already exists' };
      }

      const password_hash = await bcrypt.hash(password, SALT_ROUNDS);

      // Explicitly set here rather than relying solely on the column's DB
      // default — the owner activity dashboard sorts/filters on this, so a
      // missing value should never be possible even if a future migration
      // touches the default.
      const [id] = await db(table_names.users).insert({
        username, email, role, contact, about, city,
        password: password_hash,
        created: new Date(),
        deleted: false
      });

      if (role === user_roles.provider) {
        // Starts the 6-months-free clock the moment a provider signs up.
        // No payment gateway wired up yet — this just makes the status
        // queryable so billing can be switched on later without a schema
        // change or backfill.
        await startTrialSubscription(id);
        if (Array.isArray(sub_category_ids) && sub_category_ids.length) {
          await syncProviderServices(id, sub_category_ids);
        }
      }

      const newUser = await db(table_names.users)
        .select(PUBLIC_USER_COLUMNS)
        .where({ id }).first();

      // Internal ops alert only — never let this block or fail the signup
      // response (see the other ops alerts in email.js for the pattern).
      try {
        await sendNewSignupOpsAlert({ username, email, role, city, contact });
      } catch (alertError) {
        console.error('user.create: sendNewSignupOpsAlert failed: ', alertError);
      }

      return {
        data: newUser
      }
    } catch (error) {
      console.error('user.create: ', error)
      return { error }
    }
  }

  static async update(request) {
    try {
      // Never allow role or password to be changed through the generic update
      // endpoint — role changes go through a dedicated flow, password changes
      // need their own re-hash + current-password check.
      const { password, role, sub_category_ids, ...safeBody } = request.body || {};

      if(safeBody.city && !CITIES.includes(safeBody.city)){
        return { message: `city must be one of: ${CITIES.join(', ')}` };
      }

      let targetId;
      if(request.userType === 'admin'){
        if(!request.query.id){
          return { error: 'User Id is required' };
        }
        targetId = request.query.id;
      } else {
        targetId = request.user.id;
      }

      if (Object.keys(safeBody).length) {
        await db(table_names.users).where({ id: targetId }).update(safeBody);
      }

      if (Array.isArray(sub_category_ids)) {
        await syncProviderServices(targetId, sub_category_ids);
      }

      const updatedUser = await db(table_names.users)
        .select(PUBLIC_USER_COLUMNS)
        .where({ id: targetId }).first();

      return {
        data: updatedUser
      }
    } catch (error) {
      console.error('user.update: ', error)
      return { error }
    }
  }

  // Open to any logged-in user, not just providers — a customer may
  // reasonably want a real photo too — but this is the one feature the
  // provider profile page actually needs it for.
  static async uploadAvatar(request) {
    try {
      const file = await request.file();
      if (!file) {
        return { message: 'No image file provided' };
      }

      let safeName;
      try {
        safeName = await writeIconImage('avatar', file.filename, file);
      } catch (validationError) {
        // Unsupported extension etc. — a 400 with a clear reason, not a 500.
        return { message: validationError.message };
      }
      const avatar_url = `/public/avatar/icon/${safeName}`;

      await db(table_names.users).where({ id: request.user.id }).update({ avatar_url });

      const updatedUser = await db(table_names.users)
        .select(PUBLIC_USER_COLUMNS)
        .where({ id: request.user.id }).first();

      return { data: updatedUser };
    } catch (error) {
      console.error('user.uploadAvatar: ', error);
      return { error };
    }
  }

  static async delete(request) {
    try {
      // Soft-delete: real user data (reviews, messages, provider listings)
      // reference this row, so a hard delete would either cascade-destroy
      // history other users still need to see, or fail on the FK.
      const updated = await db(table_names.users)
        .where({ id: request.query.id }).update({ deleted: true });
      return {
        data: { deleted: updated > 0 }
      }
    } catch (error) {
      return { error }
    }
  }
}

module.exports = UserHandler;
