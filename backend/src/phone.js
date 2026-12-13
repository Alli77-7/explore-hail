// Saudi mobile numbers. Accepts 05XXXXXXXX, 5XXXXXXXX, 9665XXXXXXXX and +966 / 00966 forms;
// returns the last 9 digits (5XXXXXXXX), or null when it is not a Saudi mobile.
function saudiMobile(value) {
    const match = String(value || '').replace(/\D/g, '').match(/^(?:00966|966|0)?(5\d{8})$/);
    return match ? match[1] : null;
}

module.exports = { saudiMobile };
