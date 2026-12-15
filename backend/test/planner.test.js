// مخطط الرحلات: بدل «غداء محلي» العام بمطاعم حقيقية من الكتالوج.
const test = require('node:test');
const assert = require('node:assert/strict');
const { swapLunchForRestaurants, completeDays } = require('../src/planner/aiPlanner');

const restaurants = [{ id: 'roga' }, { id: 'flox' }];
const dayWithLunch = (day) => ({
    day,
    theme: 'x',
    activities: [
        { time: '09:00', placeId: 'jubbah', reason: 'a' },
        { time: '13:00', placeId: 'local-lunch', reason: 'b' },
    ],
});
const lunchOf = (day) => day.activities.find(activity => activity.time === '13:00').placeId;

test('local-lunch becomes a real restaurant, a different one each day', () => {
    const days = swapLunchForRestaurants([dayWithLunch(1), dayWithLunch(2), dayWithLunch(3)], restaurants);
    assert.deepEqual(days.map(lunchOf), ['roga', 'flox', 'roga']);
});

test('only the lunch changes: other stops, times and reasons stay as they were', () => {
    const [day] = swapLunchForRestaurants([dayWithLunch(1)], restaurants);
    assert.deepEqual(day.activities[0], { time: '09:00', placeId: 'jubbah', reason: 'a' });
    assert.equal(day.activities[1].reason, 'b');
});

test('a day that already has a restaurant is left alone', () => {
    const day = { day: 1, theme: 'x', activities: [{ time: '13:00', placeId: 'flox', reason: 'c' }] };
    assert.deepEqual(swapLunchForRestaurants([day], restaurants), [day]);
});

test('with no restaurants in the catalog the plan is returned unchanged', () => {
    const days = [dayWithLunch(1)];
    assert.equal(swapLunchForRestaurants(days, []), days);
});

// إكمال الأيام: غداء في مطعم + معلم العصر + كوفي المساء، مهما رجّع الموديل.
const catalog = {
    attractions: [
        { id: 1, category: 'historical' }, { id: 2, category: 'natural' }, { id: 3, category: 'historical' },
        { id: 4, category: 'natural' }, { id: 5, category: 'natural' },
    ],
    restaurants,
    cafes: [{ id: 'geisha' }, { id: 'naf' }],
};
const planOf = (days, pace = 'packed') => ({ understanding: { pace, interests: [] }, days: days.map((activities, index) => ({ day: index + 1, theme: 'x', activities: activities.map(([time, placeId]) => ({ time, placeId, reason: 'm' })) })) });
const shape = (days) => days.map(day => day.activities.map(activity => `${activity.time} ${activity.placeId}`));

test('a thin day gets a restaurant, an afternoon visit and an evening cafe without the traveler mentioning food', () => {
    const days = completeDays(planOf([[['09:00', '1'], ['13:00', 'local-lunch']]]), catalog, { interests: ['nature'] });
    assert.deepEqual(shape(days), [['09:00 1', '13:00 roga', '16:30 2', '20:00 geisha']]);
});

test('an attraction at lunch time moves to the afternoon and makes room for a restaurant', () => {
    const days = completeDays(planOf([[['09:00', '1'], ['13:00', '2']], [['09:00', '3'], ['13:00', '4']]]), catalog);
    assert.deepEqual(shape(days), [
        ['09:00 1', '13:00 roga', '16:30 2', '20:00 geisha'],
        ['09:00 3', '13:00 flox', '16:30 4', '20:00 naf'],
    ]);
});

test('a complete day is left as the model made it', () => {
    const full = [['09:00', '1'], ['13:00', 'flox'], ['17:00', '2'], ['19:00', 'naf']];
    assert.deepEqual(shape(completeDays(planOf([full]), catalog)), [full.map(stop => stop.join(' '))]);
});

test('a relaxed trip keeps one attraction a day, and a revision never adds more', () => {
    const thin = [[['09:00', '1'], ['13:00', 'roga'], ['20:00', 'naf']]];
    assert.equal(completeDays(planOf(thin, 'relaxed'), catalog)[0].activities.length, 3);
    assert.equal(completeDays(planOf(thin), catalog, { revision: { feedback: 'خففها', previous: [] } })[0].activities.length, 3);
});

test('what the traveler refused is not added', () => {
    const thin = [[['09:00', '1'], ['16:00', '2']]];
    assert.deepEqual(shape(completeDays(planOf(thin), catalog, { request: 'رحلة بدون كافيهات وبدون مطاعم' })), [['09:00 1', '16:00 2']]);
    assert.deepEqual(shape(completeDays(planOf(thin), catalog, { request: 'نبي نرجع الفندق بدري' })), [['09:00 1', '13:00 roga', '16:00 2']]);
    // هذي مو رفض للمطاعم ولا للكوفي
    for (const request of ['ما أبي غداء محلي', 'ما ابي مطاعم مكررة', 'نصحى بدري']) {
        assert.equal(completeDays(planOf(thin), catalog, { request })[0].activities.length, 4, request);
    }
});

test('attractions are not repeated to fill days once all are used', () => {
    const days = completeDays(planOf(['1', '2', '3', '4'].map(id => [['09:00', id]])), catalog);
    const visits = days.flatMap(day => day.activities).map(activity => activity.placeId).filter(id => /^\d$/.test(id));
    assert.deepEqual([...visits].sort(), ['1', '2', '3', '4', '5']);
});
