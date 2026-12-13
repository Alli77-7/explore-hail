// مخطط الرحلات: بدل «غداء محلي» العام بمطاعم حقيقية من الكتالوج لما المسافر يطلب مطعم.
const test = require('node:test');
const assert = require('node:assert/strict');
const { swapLunchForRestaurants } = require('../src/planner/aiPlanner');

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
