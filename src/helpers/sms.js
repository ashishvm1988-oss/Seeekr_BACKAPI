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
// API SHAPE: this is SMSCountry's REST API (https://restapi.smscountry.com),
// confirmed directly against their own docs after the older ~2008 HTTP API
// (SMSCwebservice_bulk.aspx, username+password query params) turned out not
// to be what this account is provisioned for — it rejected every call with
// "Invalid Username" even with the exact account name confirmed on the
// dashboard, and SMSCountry support confirmed the account uses AuthKey +
// AuthToken instead. The REST API authenticates with HTTP Basic auth
// (AuthKey as the username, AuthToken as the password), and the AuthKey also
// appears in the URL path itself. SMSCOUNTRY_ENDPOINT_BASE stays a variable
// (not hardcoded) in case this ever needs correcting again without a code
// change.
const DEFAULT_ENDPOINT_BASE = 'https://restapi.smscountry.com/v0.1';

function isSmsConfigured() {
  return Boolean(
    process.env.SMSCOUNTRY_AUTH_KEY &&
    process.env.SMSCOUNTRY_AUTH_TOKEN &&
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
    const authKey = process.env.SMSCOUNTRY_AUTH_KEY;
    const authToken = process.env.SMSCOUNTRY_AUTH_TOKEN;
    const base = process.env.SMSCOUNTRY_ENDPOINT_BASE || DEFAULT_ENDPOINT_BASE;
    const endpoint = `${base}/Accounts/${authKey}/SMSes/`;
    const basicAuth = Buffer.from(`${authKey}:${authToken}`).toString('base64');

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${basicAuth}`,
      },
      body: JSON.stringify({
        Text: message,
        Number: msisdn,
        SenderId: process.env.SMSCOUNTRY_SENDER_ID,
      }),
    });
    const body = await res.json().catch(() => null);

    // TEMPORARY: logging the full response on every outcome (not just
    // failures) while we confirm delivery end-to-end — SMSCountry can
    // return Success:true (API accepted the call) and still never deliver
    // the message if the text doesn't match an approved DLT template, so a
    // clean "no error" in these logs isn't proof the SMS arrived. Remove
    // this console.log once a real end-to-end delivery is confirmed.
    console.log(`sms.${logLabel}: SMSCountry response ${res.status} —`, JSON.stringify(body));

    if (!res.ok || !body?.Success) {
      console.error(`sms.${logLabel}: SMSCountry responded ${res.status} — ${body?.Message || 'no body'}`);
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
