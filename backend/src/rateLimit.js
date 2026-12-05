// A small in-memory sliding-window counter: at most `max` events per key in `windowMs`.
// Old entries are swept regularly so the map can't grow forever.
function createLimiter({ windowMs, max }) {
    const events = new Map();
    const recent = (key) => (events.get(key) || []).filter(time => Date.now() - time < windowMs);
    setInterval(() => {
        for (const key of events.keys()) if (!recent(key).length) events.delete(key);
    }, Math.min(windowMs, 10 * 60 * 1000)).unref();
    return {
        // Is the key already at its limit (without counting a new event)?
        blocked: (key) => recent(key).length >= max,
        record: (key) => { events.set(key, [...recent(key), Date.now()]); },
        // Count an event and say whether it went over the limit.
        hit(key) {
            const list = [...recent(key), Date.now()];
            events.set(key, list);
            return list.length > max;
        },
        retryAfter: (key) => {
            const list = recent(key);
            return list.length ? Math.max(1, Math.ceil((list[0] + windowMs - Date.now()) / 1000)) : 0;
        },
        reset: (key) => { events.delete(key); },
    };
}

module.exports = { createLimiter };
