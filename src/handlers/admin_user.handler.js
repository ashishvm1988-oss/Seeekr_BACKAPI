const bcrypt = require('bcrypt');
const { table_names } = require('#src/globals/constants');
const db = require('#src/helpers/db');

const SALT_ROUNDS = 12;

class AdminUserHandler {
  static async get_all() {
    try {
      const users = await db(table_names.admin_users).select('*');
      console.log('AdminUserHandler.users: ', users)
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
      if(request.query.user_id){
        user = await db(table_names.admin_users)
          .where({ id: request.query.id }).first(1);
      } else {
        user = await db(table_names.admin_users).select(['id', 'user_name', 'deleted', 'email', 'phone_number'])
      }
      return {
        data: user
      }
    } catch (error) {
      console.error('admin_users.get: ', error)
      return { error }
    }
  }

  static async create(request) {
    try {
      const body = { ...request.body };
      if (body.password) {
        body.password = await bcrypt.hash(body.password, SALT_ROUNDS);
      }
      const newUser = await db(table_names.admin_users)
        .insert(body).returning('*');
      newUser.forEach(u => delete u.password);
      return {
        data: newUser
      }
    } catch (error) {
      return { error }
    }
  }

  static async update(request) {
    try {
      const body = { ...request.body };
      if (body.password) {
        body.password = await bcrypt.hash(body.password, SALT_ROUNDS);
      }
      const updatedUser = await db(table_names.admin_users)
        .where({ id: request.query.id })
        .update(body)
        .returning('*');
      updatedUser.forEach(u => delete u.password);
      return {
        data: updatedUser
      }
    } catch (error) {
      return { error }
    }
  }

  static async delete(request) {
    try {
      const deletedUser = await db(table_names.admin_users)
        .where({ id: request.query.id }).del();
      return {
        data: deletedUser
      }
    } catch (error) {
      return { error }
    }
  }

  // Simple owner-facing stats + a flat recent-activity feed — new signups
  // (customer vs provider), who's messaged whom, and booking requests.
  // Deliberately basic: a UNION of existing tables' own timestamps, no new
  // events table to keep in sync, no heavy aggregation. Can grow later.
  static async get_activity(request) {
    try {
      const limit = Math.min(Number(request.query?.limit) || 100, 500);
      const since = new Date();
      since.setHours(0, 0, 0, 0);

      const [
        { total_users },
        { total_providers },
        { total_customers },
        { total_messages },
        { total_bookings },
        { signups_today },
        { messages_today },
        { active_today },
        { returning_users },
      ] = await Promise.all([
        db(table_names.users).where({ deleted: false }).count('id as total_users').first(),
        db(table_names.users).where({ deleted: false, role: 'provider' }).count('id as total_providers').first(),
        db(table_names.users).where({ deleted: false, role: 'customer' }).count('id as total_customers').first(),
        db(table_names.messages).where({ deleted: false }).count('id as total_messages').first(),
        db(table_names.schedule_bookings).count('id as total_bookings').first(),
        db(table_names.users).where('created', '>=', since).count('id as signups_today').first(),
        db(table_names.messages).where('created', '>=', since).where({ deleted: false }).count('id as messages_today').first(),
        // last_login is only ever set by the /login flow (never at
        // signup), so these measure people coming back to the app, not
        // just accounts that exist.
        db(table_names.users).where({ deleted: false }).where('last_login', '>=', since).count('id as active_today').first(),
        db(table_names.users).where({ deleted: false }).whereNotNull('last_login').count('id as returning_users').first(),
      ]);

      const signups = await db(table_names.users)
        .where({ deleted: false })
        .select('id', 'username', 'role', 'city', 'created')
        .orderBy('created', 'desc')
        .limit(limit);

      const messages = await db(`${table_names.messages} as m`)
        .join(`${table_names.users} as sender`, 'sender.id', 'm.sender_id')
        .join(`${table_names.users} as receiver`, 'receiver.id', 'm.receiver_id')
        .where('m.deleted', false)
        .select(
          'm.id',
          'm.created',
          'sender.username as sender_username',
          'receiver.username as receiver_username'
        )
        .orderBy('m.created', 'desc')
        .limit(limit);

      const bookings = await db(`${table_names.schedule_bookings} as b`)
        .join(`${table_names.users} as provider`, 'provider.id', 'b.provider_id')
        .join(`${table_names.users} as customer`, 'customer.id', 'b.customer_id')
        .select(
          'b.id',
          'b.status',
          'b.booking_date',
          'b.start_time',
          'b.created',
          'provider.username as provider_username',
          'customer.username as customer_username'
        )
        .orderBy('b.created', 'desc')
        .limit(limit);

      // Each of signups/messages/bookings above is already capped at
      // `limit` on its own. Previously this merged list was ALSO sliced
      // down to `limit` overall — so if signups happened more often than
      // messages or bookings, the combined top-`limit` by recency could
      // be mostly (or entirely) signups, crowding real messages/bookings
      // out of the feed even though they were fetched above. Filtering by
      // type client-side then showed only whichever few survived that
      // cut (e.g. "1 message" despite 13 existing). Dropping the second
      // slice keeps every fetched event (bounded at 3×limit total, which
      // is still small for a dashboard like this) so filtering by type
      // always shows the complete set that was fetched for that type.
      const events = [
        ...signups.map(s => ({
          type: 'signup',
          at: s.created,
          summary: `${s.username} signed up as a ${s.role}${s.city ? ` (${s.city})` : ''}`,
        })),
        ...messages.map(m => ({
          type: 'message',
          at: m.created,
          summary: `${m.sender_username} messaged ${m.receiver_username}`,
        })),
        ...bookings.map(b => ({
          type: 'booking',
          at: b.created,
          summary: `${b.customer_username} requested ${b.provider_username} for ${b.booking_date} ${b.start_time} (${b.status})`,
        })),
      ]
        .filter(e => e.at)
        .sort((a, b) => new Date(b.at) - new Date(a.at));

      return {
        data: {
          counts: {
            total_users: Number(total_users),
            total_providers: Number(total_providers),
            total_customers: Number(total_customers),
            total_messages: Number(total_messages),
            total_bookings: Number(total_bookings),
            signups_today: Number(signups_today),
            messages_today: Number(messages_today),
            active_today: Number(active_today),
            returning_users: Number(returning_users),
          },
          events,
        }
      };
    } catch (error) {
      console.error('admin_users.get_activity: ', error);
      return { error };
    }
  }
}

module.exports = AdminUserHandler;
