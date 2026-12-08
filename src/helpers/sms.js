// SMS alerts via SMSCountry — a second channel alongside email for "someone
// messaged you" / "someone requested a booking", added because provider-
// facing emails were confirmed landing in spam/junk and going unseen.
//
// Same no-op-until-configured pattern as helpers/email.js: every function
// here is safe to call unconditionally, and does nothing (returns false)
// until the three SMSCOUNTRY_* variables are set in Railway. Nothing here
// ever throws out of a send — a delivery failure is logged and swallowed,
// exactly like the email helper, since an alert channel must never be able
// to break the booking/message request it's reporting on.
//
// NOTE ON THE API SHAPE: the only SMSCountry docs reachable while building
// this were a very old (~2008) "HTTP API" reference — a GET request with
// credentials and the message as query parameters, not the newer "REST API"
// their site also advertises (that page is JS-rendered and couldn't be
// fetched to confirm). SMSCOUNTRY_ENDPOINT is a variable, not a hardcoded
// URL, specifically so this can be corrected without a code change if
// Ashish's actual account dashboard documents a different current endpoint
// or auth shape. Confirm against the real dashboard before relying on this.
const DEFAULT_ENDPOINT = 'https://api.smscountry.com/SMSCwebservice_bulk.aspx';

function isSmsConfigured() {
    return Boolean(
          process.env.SMSCOUNTRY_USER &&
          process.env.SMSCOUNTRY_PASSWORD &&
          process.env.SMSCOUNTRY_SENDER_ID
        );
}

// SMSCountry wants the country code followed by the number, no +/-/spaces.
// Everything in `users.contact` so far has been a plain 10-digit Indian
// mobile number (see CONTACT_PATTERN in user.handler.js), so this only
// handles that shape plus the obvious variants — anything else is treated
// as not a sendable number rather than guessed at.
function toIndianMsisdn(contact) {
    if (!contact) return null;
    const digits = String(contact).replace(/\D/g, '');
    if (digits.length === 10) return `91${digits}`;
    if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
    if (digits.length === 12 && digits.startsWith('91')) return digits;
    return null;
}

// Logs on any failure (bad credentials, insufficient balance, invalid
// number, etc.) and otherwise reports success — mirrors sendRaw() in
// email.js's "log and swallow" shape so callers never need their own
// try/catch to stay safe.
async function sendRawSms({ to, message, logLabel }) {
    if (!isSmsConfigured()) return false;

  const msisdn = toIndianMsisdn(to);
    if (!msisdn) {
          console.error(`sms.${logLabel}: no sendable number for`, to);
          return false;
    }

  try {
        const endpoint = process.env.SMSCOUNTRY_ENDPOINT || DEFAULT_ENDPOINT;
        const params = new URLSearchParams({
                User: process.env.SMSCOUNTRY_USER,
                passwd: process.env.SMSCOUNTRY_PASSWORD,
                mobilenumber: msisdn,
                message,
                sid: process.env.SMSCOUNTRY_SENDER_ID,
                mtype: 'N',
                DR: 'Y',
        });

      const res = await fetch(`${endpoint}?${params.toString()}`);
        const text = await res.text();

      if (!res.ok || !/SMS MESSAGE SENT/i.test(text)) {
              console.error(`sms.${logLabel}: SMSCountry responded ${res.status} — ${text}`);
              return false;
      }
        return true;
  } catch (error) {
        console.error(`sms.${logLabel}: send failed: `, error);
        return false;
  }
}

// These two message bodies are not free text — India's DLT system only lets
// a transactional SMS through if its text exactly matches a template
// already registered (and approved) against Ashish's SMSCountry entity, with
// only the {#var#} slots differing per send. The only template on the
// account so far is an unrelated OTP-login one, so these two still need to
// be submitted (via SMSCountry's Templates > Add New Template) and approved
// before any of this will actually deliver — see the chat for the exact
// wording asked for. If what gets approved comes back worded even slightly
// differently, update these two strings to match it exactly, variable
// placement included, or the carrier will silently drop the message.

/** "Someone messaged you" — sent to the receiver's own number. */
async function sendNewMessageSms(contact, { senderName }) {
    return sendRawSms({
          to: contact,
          message: `Hi, ${senderName} sent you a message on Seeekr. Log in to seeekr.com to reply.`,
          logLabel: 'sendNewMessageSms',
    });
}

/** "Someone requested a booking" — sent to the provider's own number. */
async function sendBookingRequestSms(contact, { customerName, dateLabel, timeLabel }) {
    return sendRawSms({
          to: contact,
          message: `Hi, ${customerName} requested a booking with you on Seeekr for ${dateLabel} ${timeLabel}. Log in to seeekr.com to respond.`,
          logLabel: 'sendBookingRequestSms',
    });
}

module.exports = {
    isSmsConfigured,
    sendNewMessageSms,
    sendBookingRequestSms,
};
