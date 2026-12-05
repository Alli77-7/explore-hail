// Tries the Taqnyat WhatsApp API with the key in backend/.env (TAQNYAT_WHATSAPP_KEY).
//   node scripts/whatsapp-test.js templates           list the message templates on the account
//   node scripts/whatsapp-test.js send 05XXXXXXXX     send a plain test message
// A plain (free-form) message only arrives if that number messaged your WhatsApp business
// number in the last 24 hours; otherwise WhatsApp requires an approved template.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });

const BASE = 'https://api.taqnyat.sa/wa/v2/';
const key = process.env.TAQNYAT_WHATSAPP_KEY;
if (!key) {
    console.error('Add TAQNYAT_WHATSAPP_KEY=... to backend/.env first.');
    process.exit(1);
}

async function call(method, endpoint, body) {
    const response = await fetch(BASE + endpoint, {
        method,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
}

function international(phone) {
    const match = String(phone || '').replace(/\D/g, '').match(/^(?:00966|966|0)?(5\d{8})$/);
    if (!match) throw new Error('Use a Saudi mobile number like 05XXXXXXXX');
    return `966${match[1]}`;
}

async function main() {
    const [command, phone] = process.argv.slice(2);
    if (command === 'templates') {
        const { status, data } = await call('GET', 'templates/');
        console.log(`HTTP ${status}`);
        const templates = data?.waba_templates;
        if (!Array.isArray(templates)) return console.log(JSON.stringify(data, null, 2).slice(0, 2000));
        if (!templates.length) return console.log('No templates on this account yet.');
        for (const template of templates) {
            const body = template.components?.find(part => part.type === 'BODY')?.text || '';
            console.log(`- ${template.name} [${template.language}] ${template.category} ${template.status || ''}\n    ${body.slice(0, 160)}`);
        }
        return;
    }
    if (command === 'send') {
        const to = international(phone);
        const { status, data } = await call('POST', 'messages/', {
            to,
            type: 'text',
            text: { body: 'تجربة من استكشف حائل ✅ إذا وصلتك هذي الرسالة، ربط واتساب شغال.' },
        });
        console.log(`HTTP ${status}`);
        console.log(JSON.stringify(data, null, 2).slice(0, 2000));
        return;
    }
    console.log('Usage: node scripts/whatsapp-test.js templates | send 05XXXXXXXX');
}

main().catch(error => { console.error('Failed:', error.message); process.exit(1); });
