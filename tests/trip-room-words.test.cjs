const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCatalog } = require('../lib/catalog');
const { tripRoomWords } = require('../lib/trip-room-words');

const none = { records: [] };

function words(statuses) {
  const catalog = buildCatalog({
    companies: { records: [{ id: 'comp1', fields: { Company: 'Puzzle Co' } }] },
    locations: { records: [{ id: 'loc1', fields: { Location: 'Downtown', Company: ['comp1'] } }] },
    themes: none, players: none, awards: none, lists: none,
    listItems: none, experiences: none,
    trips: { records: [{ id: 'trip1', fields: { Name: 'Phoenix', Featured: true } }] },
    rooms: {
      records: statuses.map((Status, index) => ({
        id: `room${index}`,
        fields: { Game: `Game ${index}`, Status, When: `2027-01-0${index + 1}`, Location: ['loc1'], Trips: ['trip1'] }
      }))
    }
  });
  return tripRoomWords(catalog.trips[0]);
}

test('a trip still to come says its rooms are planned', () => {
  assert.equal(words(['Scheduled', 'Scheduled', 'Scheduled']), '3 rooms planned');
  assert.equal(words(['Scheduled']), '1 room planned');
});

test('a trip under way says how many rooms are played', () => {
  assert.equal(words(['Escaped', 'Try again', 'Scheduled', 'Scheduled', 'Scheduled']), '2 of 5 rooms played');
});

test('a finished trip says its room count alone', () => {
  assert.equal(words(['Escaped', 'Try again', 'Completed']), '3 rooms');
  assert.equal(words(['Escaped']), '1 room');
  assert.equal(words([]), '0 rooms');
});
