const { table_names } = require('#src/globals/constants');
const db = require('#src/helpers/db');
const { sendNewMessageEmail, sendNewMessageOpsAlert } = require('#src/helpers/email');
const { sendNewMessageSms } = require('#src/helpers/sms');

function frontendUrl() {
  return (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
}

class MessageHandler {
  // List of conversations for the logged-in user: one row per other
  // participant, with their last message and an unread flag — this is what
  // backs the Chat tab's conversation list, not the raw message table.
  static async list_conversations(request) {
    try {
      const myId = request.user.id;

      const messages = await db(table_names.messages)
        .where({ sender_id: myId })
        .orWhere({ receiver_id: myId })
        .andWhere({ deleted: false })
        .orderBy('created', 'desc');

      const conversations = new Map();
      for (const m of messages) {
        const otherId = m.sender_id === myId ? m.receiver_id : m.sender_id;
        if (!conversations.has(otherId)) {
          conversations.set(otherId, {
            other_user_id: otherId,
            last_message: m.message,
            last_message_at: m.created,
            unread: m.receiver_id === myId && !m.read_at
          });
        }
      }

      const otherIds = [...conversations.keys()];
      if (!otherIds.length) {
        return { data: [] };
      }

      const users = await db(table_names.users)
        .select('id', 'username', 'role', 'avatar_url')
        .whereIn('id', otherIds);
      const userById = Object.fromEntries(users.map(u => [u.id, u]));

      const data = otherIds
        .map(id => ({ ...conversations.get(id), user: userById[id] }))
        .filter(c => c.user) // drop conversations with a deleted account
        .sort((a, b) => new Date(b.last_message_at) - new Date(a.last_message_at));

      return { data };
    } catch (error) {
      console.error('messages.list_conversations: ', error);
      return { error };
    }
  }

  // A single thread between the logged-in user and `other_user_id`.
  static async thread(request) {
    try {
      const myId = request.user.id;
      const otherId = request.query?.other_user_id;
      if (!otherId) {
        return { message: 'other_user_id is required' };
      }

      const messages = await db(table_names.messages)
        .where(builder => {
          builder.where({ sender_id: myId, receiver_id: otherId })
            .orWhere({ sender_id: otherId, receiver_id: myId });
        })
        .andWhere({ deleted: false })
        .orderBy('created', 'asc');

      // Mark anything sent to me in this thread as read.
      await db(table_names.messages)
        .where({ sender_id: otherId, receiver_id: myId })
        .whereNull('read_at')
        .update({ read_at: new Date() });

      return { data: messages };
    } catch (error) {
      console.error('messages.thread: ', error);
      return { error };
    }
  }

  static async create(request) {
    try {
      const myId = request.user.id;
      const { receiver_id, message } = request.body || {};

      if (!receiver_id || !message || !String(message).trim()) {
        return { message: 'receiver_id and a non-empty message are required' };
      }
      if (Number(receiver_id) === Number(myId)) {
        return { message: 'cannot message yourself' };
      }

      const receiver = await db(table_names.users).where({ id: receiver_id, deleted: false }).first();
      if (!receiver) {
        return { message: 'recipient not found' };
      }

      const [id] = await db(table_names.messages).insert({
        sender_id: myId,
        receiver_id,
        message: String(message).trim(),
        created: new Date(),
        deleted: false
      });
      const newMessage = await db(table_names.messages).where({ id }).first();

      // Notify by email, but at most once per "unread streak" — if the
      // receiver already has an earlier unread message from this same
      // sender, they've already been emailed about this conversation, so a
      // second email per message would just be noise. An email failure here
      // must never affect the response to the sender.
      try {
        if (receiver.email) {
          const hasEarlierUnread = await db(table_names.messages)
            .where({ sender_id: myId, receiver_id, deleted: false })
            .whereNull('read_at')
            .andWhere('id', '<>', id)
            .first();
          if (!hasEarlierUnread) {
            await sendNewMessageEmail(receiver.email, {
              senderName: request.user.username || 'Someone',
              preview: String(message).trim().slice(0, 140),
              chatUrl: `${frontendUrl()}/chat/${myId}`,
            });
          }
        }
      } catch (emailError) {
        console.error('messages.create: notification email failed: ', emailError);
      }

      // SMS, same once-per-unread-streak dedup as the email above — the
      // email notification was confirmed landing in spam/junk for at least
      // one provider, so this is a second, independent channel rather than
      // a replacement for it.
      try {
        // TEMPORARY: diagnostic logging while we confirm why no SMS log line
        // was showing up at all for a test send — this logs the two gating
        // conditions (receiver has a contact number; no earlier unread
        // message already in this thread) so we can see which one is
        // suppressing the send, without exposing the actual phone number.
        // Remove once the SMS path is confirmed firing end-to-end.
        const hasContact = Boolean(receiver.contact);
        let hasEarlierUnread = null;
        if (hasContact) {
          hasEarlierUnread = await db(table_names.messages)
            .where({ sender_id: myId, receiver_id, deleted: false })
            .whereNull('read_at')
            .andWhere('id', '<>', id)
            .first();
        }
        console.log(
          `messages.create: sms gate — receiver_id=${receiver_id} hasContact=${hasContact} hasEarlierUnread=${Boolean(hasEarlierUnread)}`
        );
        if (hasContact && !hasEarlierUnread) {
          await sendNewMessageSms(receiver.contact, {
            senderName: request.user.username || 'Someone',
          });
        }
      } catch (smsError) {
        console.error('messages.create: notification sms failed: ', smsError);
      }

      // Internal ops alert — fires on every message (no dedup), so the
      // person watching OPS_ALERT_EMAIL during the launch window sees it in
      // real time and can call the provider directly. See the long comment
      // above sendNewMessageOpsAlert in helpers/email.js for why this is
      // separate from the receiver-facing email just above. A no-op until
      // OPS_ALERT_EMAIL is actually set.
      try {
        await sendNewMessageOpsAlert({
          senderName: request.user.username || 'Someone',
          senderRole: request.user.role,
          senderContact: request.user.contact,
          receiverName: receiver.username || 'Someone',
          receiverRole: receiver.role,
          receiverContact: receiver.contact,
          preview: String(message).trim().slice(0, 140),
          chatUrl: `${frontendUrl()}/chat/${myId}`,
        });
      } catch (opsAlertError) {
        console.error('messages.create: ops alert failed: ', opsAlertError);
      }

      return { data: newMessage };
    } catch (error) {
      console.error('messages.create: ', error);
      return { error };
    }
  }

  static async delete(request) {
    try {
      // Soft-delete, and only the sender may delete their own message.
      const updated = await db(table_names.messages)
        .where({ id: request.query?.id, sender_id: request.user.id })
        .update({ deleted: true });
      return { data: { deleted: updated > 0 } };
    } catch (error) {
      console.error('messages.delete: ', error);
      return { error };
    }
  }
}

module.exports = MessageHandler;
