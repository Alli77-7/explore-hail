// Sends text messages through the provider chosen in backend/.env (SMS_PROVIDER).
//   console  (default) prints the message in the server log instead of sending it: for development.
//   taqnyat  Taqnyat (Saudi provider): TAQNYAT_API_KEY, SMS_SENDER (a sender name registered with them).
//   twilio   Twilio: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM.
// Phone numbers are Saudi mobiles kept as their last 9 digits (5XXXXXXXX).

const PROVIDER = (process.env.SMS_PROVIDER || 'console').toLowerCase();

function toInternational(localPhone) {
    return `966${localPhone}`;
}

const drivers = {
    async console(to, body) {
        console.log(`[sms → +${to}] ${body}`);
    },

    async taqnyat(to, body) {
        const response = await fetch('https://api.taqnyat.sa/v1/messages', {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.TAQNYAT_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ recipients: [to], body, sender: process.env.SMS_SENDER }),
        });
        if (!response.ok) throw new Error(`Taqnyat responded ${response.status}: ${(await response.text()).slice(0, 200)}`);
    },

    async twilio(to, body) {
        const sid = process.env.TWILIO_ACCOUNT_SID;
        const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({ To: `+${to}`, From: process.env.TWILIO_FROM || '', Body: body }),
        });
        if (!response.ok) throw new Error(`Twilio responded ${response.status}: ${(await response.text()).slice(0, 200)}`);
    },
};

if (!drivers[PROVIDER]) throw new Error(`Unknown SMS_PROVIDER "${PROVIDER}" (use console, taqnyat or twilio)`);
if (PROVIDER === 'console' && process.env.NODE_ENV === 'production') {
    console.warn('SMS_PROVIDER is "console": verification codes and queue alerts are only printed in the log, not sent.');
}

// True when messages are only printed in the log, so the API may show the code to the tester.
const isDevelopmentSms = PROVIDER === 'console' && process.env.NODE_ENV !== 'production';
// True when guests really receive the messages (a paid provider is configured).
const smsEnabled = PROVIDER !== 'console';

async function sendSms(localPhone, body) {
    await drivers[PROVIDER](toInternational(localPhone), body);
}

// For notifications that must never break the request that triggered them.
function sendSmsInBackground(localPhone, body) {
    sendSms(localPhone, body).catch(error => console.error('SMS failed:', error.message));
}

module.exports = { sendSms, sendSmsInBackground, isDevelopmentSms, smsEnabled };
