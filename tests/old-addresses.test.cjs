const test = require('node:test');
const assert = require('node:assert/strict');
const { keepOldAddresses } = require('../lib/old-addresses');

function catalog(...rooms) {
  return { rooms, lookups: { rooms: { byAirtableId: Object.fromEntries(rooms.map((room) => [room.airtableId, room])) } } };
}
const train = { airtableId: 'rec1', slug: '2025-04-05/crazy-train', legacySlug: '67-crazy-train' };
const renamed = { airtableId: 'rec1', slug: '2025-04-05/crazy-train-ride', legacySlug: '67-crazy-train-ride' };

test('a renamed room keeps both addresses it had', () => {
  const other = { airtableId: 'rec9', slug: '2020-01-01/another', legacySlug: '9-another' };
  const { aliases, added } = keepOldAddresses(catalog(train, other), catalog(renamed, other), { rec9: ['2020-01-01/other'] });

  assert.deepEqual(aliases, { rec9: ['2020-01-01/other'], rec1: ['2025-04-05/crazy-train', '67-crazy-train'] });
  assert.deepEqual(added, ['2025-04-05/crazy-train', '67-crazy-train']);
});

test('a room that did not move adds nothing, and running twice adds nothing more', () => {
  assert.deepEqual(keepOldAddresses(catalog(train), catalog(train), {}).aliases, {});
  const once = keepOldAddresses(catalog(train), catalog(renamed), {}).aliases;
  assert.deepEqual(keepOldAddresses(catalog(train), catalog(renamed), once).aliases, once);
});

test('an address in use again is a page, not a redirect', () => {
  const once = keepOldAddresses(catalog(train), catalog(renamed), {}).aliases;
  const back = keepOldAddresses(catalog(renamed), catalog(train), once).aliases;
  assert.deepEqual(back, { rec1: ['2025-04-05/crazy-train-ride', '67-crazy-train-ride'] });
});

test('a room taken out of Grist has nowhere to send its address', () => {
  assert.deepEqual(keepOldAddresses(catalog(train), catalog(), {}).aliases, {});
  const once = keepOldAddresses(catalog(train), catalog(renamed), {}).aliases;
  assert.deepEqual(keepOldAddresses(catalog(renamed), catalog(), once).aliases, {});
});
