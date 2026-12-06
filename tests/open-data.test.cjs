const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ROOMS_EXPORT_VERSION, buildLlmsTxt, buildRoomsExport } = require('../lib/open-data');
const { llmsShapeProblems } = require('./llms-shape.cjs');

function makeRoom({ number, date, status, game = `Room ${number}`, trips = [], photo = 'team.jpeg' }) {
  return {
    number,
    airtableId: `room-${number}`,
    slug: `${date}/room-${number}`,
    date,
    modifiedAt: `${date}T12:00:00.000Z`,
    status,
    game,
    timeLeft: 5.5,
    photo,
    company: { name: 'Puzzle Co' },
    location: { label: 'Puzzle Co (Minneapolis)', city: 'Minneapolis', region: 'Minnesota', country: 'United States', lat: 44.9, lng: -93.2 },
    players: [{ name: 'Jamie' }, { name: 'Tammy' }],
    trips,
    lists: [],
    awards: [],
    themes: [{ name: 'Heist' }],
    experiences: [{ player: { name: 'Jamie' }, rating: 4.5, gameplay: 'Loved', bestThings: true, comments: 'Great *finale*.' }],
    ratingSummary: { count: 1, average: 4.5, bestThingsCount: 1 }
  };
}

const trip = { airtableId: 'trip-1', slug: 'road-trip', name: 'Road Trip', featured: true };
const catalog = {
  rooms: [
    makeRoom({ number: 1, date: '2024-01-01', status: 'Escaped', trips: [trip] }),
    makeRoom({ number: 2, date: '2025-06-01', status: 'Try again' }),
    makeRoom({ number: 3, date: '2099-01-01', status: 'Scheduled' })
  ],
  trips: [trip, { airtableId: 'trip-2', slug: 'quiet', name: 'Quiet', featured: false }],
  lists: [{ slug: '1-favorites', name: 'Favorites', player: { name: 'Jamie' } }]
};

test('rooms export lists played rooms newest first and leaves out scheduled rooms and photos', () => {
  const data = buildRoomsExport(catalog);

  assert.deepEqual(data.rooms.map((room) => room.number), [2, 1]);
  assert.deepEqual(data.counts, { rooms: 2, escaped: 1, completed: 0, try_again: 1, countries: 1, companies: 1, players: 2 });
  assert.equal(data.first_room_date, '2024-01-01');
  assert.equal(data.latest_room_date, '2025-06-01');
  assert.equal(data.updated, '2025-06-01T12:00:00.000Z');

  const room = data.rooms[1];
  assert.equal(room.url, 'https://escape.thingelstad.com/room/2024-01-01/room-1/');
  assert.deepEqual(room.players, ['Jamie', 'Tammy']);
  assert.deepEqual(room.trips, [{ name: 'Road Trip', url: 'https://escape.thingelstad.com/trip/road-trip/' }]);
  assert.equal(room.reviews[0].best_thing, true);
  assert.equal(JSON.stringify(data).includes('team.jpeg'), false);
  assert.equal(JSON.stringify(data).includes('room-1"'), false, 'Airtable ids stay out');
});

// The fields the thingelstad.com MCP reads from /rooms.json (its escape_rooms, escape_room and
// escape_stats tools), with the types it expects. This is the version 1 contract: a field may be
// added freely, but one of these renamed, removed or retyped is version 2, made in step with the
// MCP (AGENTS.md, "Open data").
const STRING = 'string';
const NUMBER = 'number';
const NULL = 'null';
const ROOMS_CONTRACT = {
  version: [NUMBER],
  updated: [STRING, NULL],
  rooms: ['array']
};
const ROOM_CONTRACT = {
  number: [NUMBER],
  url: [STRING],
  game: [STRING],
  date: [STRING],
  status: [STRING],
  time_left_minutes: [NUMBER, NULL],
  company: [STRING, NULL],
  location: ['object', NULL],
  players: ['array'],
  trips: ['array'],
  lists: ['array'],
  awards: ['array'],
  themes: ['array'],
  official_url: [STRING, NULL],
  blog_url: [STRING, NULL],
  morty_url: [STRING, NULL],
  notes: [STRING, NULL],
  commentary: [STRING, NULL],
  rating: ['object'],
  reviews: ['array']
};
const LOCATION_CONTRACT = {
  name: [STRING, NULL],
  city: [STRING, NULL],
  region: [STRING, NULL],
  country: [STRING, NULL],
  lat: [NUMBER, NULL],
  lng: [NUMBER, NULL]
};
const LINK_CONTRACT = { name: [STRING], url: [STRING] };
const AWARD_CONTRACT = { name: [STRING], organization: [STRING, NULL], year: [NUMBER, STRING, NULL], url: [STRING, NULL] };
const RATING_CONTRACT = { average: [NUMBER, NULL], count: [NUMBER], best_things: [NUMBER] };
const REVIEW_CONTRACT = {
  player: [STRING, NULL],
  rating: [NUMBER, NULL],
  gameplay: [STRING, NULL],
  atmosphere: [STRING, NULL],
  experience: [STRING, NULL],
  best_thing: ['boolean'],
  comments: [STRING, NULL]
};

function typeOf(value) {
  if (value === null) return NULL;
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function check(problems, where, record, contract) {
  for (const [key, types] of Object.entries(contract)) {
    if (!Object.hasOwn(record, key)) problems.push(`${where}.${key} is missing`);
    else if (!types.includes(typeOf(record[key]))) problems.push(`${where}.${key} is ${typeOf(record[key])}, not ${types.join(' or ')}`);
  }
}

function contractProblems(data) {
  const problems = [];
  check(problems, 'file', data, ROOMS_CONTRACT);
  if (data.version !== ROOMS_EXPORT_VERSION) problems.push(`version is ${data.version}, not ${ROOMS_EXPORT_VERSION}`);
  for (const [index, room] of (data.rooms || []).entries()) {
    const where = `rooms[${index}]`;
    check(problems, where, room, ROOM_CONTRACT);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(room.date)) problems.push(`${where}.date is not YYYY-MM-DD`);
    if (!/^https:\/\/escape\.thingelstad\.com\/room\/\d{4}-\d{2}-\d{2}\/[^/]+\/$/.test(room.url)) {
      problems.push(`${where}.url is not a /room/<date>/<slug>/ page`);
    }
    if (room.status === 'Scheduled') problems.push(`${where} is a scheduled room`);
    if (room.location) check(problems, `${where}.location`, room.location, LOCATION_CONTRACT);
    for (const player of room.players || []) if (typeof player !== STRING) problems.push(`${where}.players holds a ${typeOf(player)}`);
    for (const theme of room.themes || []) if (typeof theme !== STRING) problems.push(`${where}.themes holds a ${typeOf(theme)}`);
    (room.trips || []).forEach((trip, i) => check(problems, `${where}.trips[${i}]`, trip, LINK_CONTRACT));
    (room.lists || []).forEach((list, i) => check(problems, `${where}.lists[${i}]`, list, LINK_CONTRACT));
    (room.awards || []).forEach((award, i) => check(problems, `${where}.awards[${i}]`, award, AWARD_CONTRACT));
    if (room.rating) check(problems, `${where}.rating`, room.rating, RATING_CONTRACT);
    (room.reviews || []).forEach((review, i) => check(problems, `${where}.reviews[${i}]`, review, REVIEW_CONTRACT));
  }
  // Newest first, by date then room number: the MCP reverses it for streaks.
  for (let index = 1; index < (data.rooms || []).length; index += 1) {
    const [newer, older] = [data.rooms[index - 1], data.rooms[index]];
    if (newer.date < older.date || (newer.date === older.date && newer.number < older.number)) {
      problems.push(`rooms[${index}] is out of order (newest first)`);
    }
  }
  return problems;
}

test('rooms export keeps the version 1 contract the thingelstad.com MCP reads', () => {
  const data = buildRoomsExport(catalog);
  assert.equal(data.version, 1);
  assert.deepEqual(contractProblems(data), []);

  const renamed = JSON.parse(JSON.stringify(data));
  renamed.rooms[0].time_left = renamed.rooms[0].time_left_minutes;
  delete renamed.rooms[0].time_left_minutes;
  assert.deepEqual(contractProblems(renamed), ['rooms[0].time_left_minutes is missing'], 'a rename breaks the contract');
  const retyped = JSON.parse(JSON.stringify(data));
  retyped.rooms[0].players = [{ name: 'Jamie' }];
  assert.deepEqual(contractProblems(retyped), ['rooms[0].players holds a object']);
});

// Every string in the file but free text (notes, commentary, review comments): names, themes,
// places, links. None may carry a leading or trailing space, so an agent filtering on one matches.
const FREE_TEXT = new Set(['notes', 'commentary', 'comments']);
function strayWhitespace(data) {
  const problems = [];
  const walk = (value, where, key) => {
    if (typeof value === 'string') {
      if (FREE_TEXT.has(key) ? value !== value.trimEnd() : value !== value.trim()) {
        problems.push(`${where} is ${JSON.stringify(value)}`);
      }
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${where}[${index}]`, key));
    } else if (value && typeof value === 'object') {
      for (const [child, item] of Object.entries(value)) walk(item, `${where}.${child}`, child);
    }
  };
  (data.rooms || []).forEach((room, index) => walk(room, `rooms[${index}]`));
  return problems;
}

test('rooms export trims the strings Airtable kept with stray spaces, and keeps version 1', () => {
  const room = makeRoom({ number: 5, date: '2025-08-01', status: 'Escaped', game: ' Zoltar Speaks ' });
  room.themes = [{ name: 'Middle East ' }, { name: 'Heist' }];
  room.players = [{ name: 'Jamie ' }, { name: 'Tammy' }];
  room.company = { name: 'Puzzle Co ' };
  room.location = { ...room.location, label: ' Puzzle Co (Minneapolis)', country: 'United States ' };
  room.trips = [{ ...trip, name: 'Road Trip ' }];
  room.awards = [{ name: 'Top Room ', organization: ' TERPECA', year: 2024, awardLink: null }];
  room.notes = "Tyler's Birthday Escape Room!\n";
  room.commentary = '  Indented *Markdown* stays.  ';
  room.experiences = [{ player: { name: 'Jamie ' }, rating: 4, bestThings: false, comments: 'Simply amazing room.\n' }];
  const blank = makeRoom({ number: 6, date: '2025-08-02', status: 'Escaped' });
  blank.notes = ' \n';

  const data = buildRoomsExport({ ...catalog, rooms: [blank, room, ...catalog.rooms] });
  const exported = data.rooms.find((item) => item.number === 5);

  assert.equal(data.version, 1, 'trimming values is not a field change');
  assert.deepEqual(contractProblems(data), []);
  assert.deepEqual(strayWhitespace(data), []);
  assert.equal(exported.game, 'Zoltar Speaks');
  assert.deepEqual(exported.themes, ['Middle East', 'Heist']);
  assert.deepEqual(exported.players, ['Jamie', 'Tammy']);
  assert.equal(exported.company, 'Puzzle Co');
  assert.equal(exported.location.name, 'Puzzle Co (Minneapolis)');
  assert.equal(exported.location.country, 'United States');
  assert.equal(exported.trips[0].name, 'Road Trip');
  assert.deepEqual(exported.awards[0], { name: 'Top Room', organization: 'TERPECA', year: 2024, url: null });
  assert.equal(exported.notes, "Tyler's Birthday Escape Room!");
  assert.equal(exported.commentary, '  Indented *Markdown* stays.', 'free text loses trailing whitespace only');
  assert.equal(exported.reviews[0].player, 'Jamie');
  assert.equal(exported.reviews[0].comments, 'Simply amazing room.');
  assert.equal(data.rooms.find((item) => item.number === 6).notes, null, 'whitespace alone is no note');
  assert.equal(data.counts.players, 2, '"Jamie " and "Jamie" are one player');

  assert.notDeepEqual(strayWhitespace({ rooms: [{ themes: ['Middle East '] }] }), [], 'the check catches a stray space');
});

test('llms.txt links the data files and every played room once', () => {
  const text = buildLlmsTxt(catalog);

  assert.match(text, /^# Escaping Things\n\n> /);
  assert.match(text, /\(https:\/\/escape\.thingelstad\.com\/rooms\.json\)/);
  assert.match(text, /\(https:\/\/escape\.thingelstad\.com\/feed\.json\)/);
  assert.match(text, /- \[Road Trip\]\(https:\/\/escape\.thingelstad\.com\/trip\/road-trip\/\): 1 room\n/);
  assert.equal(text.includes('Quiet'), false, 'only featured trips get a line');
  assert.match(text, /- \[Favorites\]\(https:\/\/escape\.thingelstad\.com\/list\/1-favorites\/\): by Jamie\n/);
  assert.equal(text.match(/\/room\/2024-01-01\/room-1\//g).length, 1);
  assert.equal(text.includes('2099-01-01'), false);
  assert.equal(text.includes('team.jpeg'), false);
  assert.match(
    text,
    /\n## MCP\n\n- \[thingelstad\.com MCP\]\(https:\/\/mcp\.thingelstad\.com\/\): .*Weekly Thing subscription/,
    'the MCP is named, and what connecting takes'
  );
});

test('llms.txt is in the shape the llmstxt.org parser reads, one link a line, names without brackets', () => {
  const bracketed = {
    ...catalog,
    rooms: [...catalog.rooms, makeRoom({ number: 4, date: '2025-07-01', status: 'Escaped', game: 'The [Redacted] Files' })],
    lists: [...catalog.lists, { slug: '2-plain', name: 'Plain [draft]' }]
  };
  const text = buildLlmsTxt(bracketed);

  assert.deepEqual(llmsShapeProblems(text), []);
  assert.match(text, /^- \[The \(Redacted\) Files\]\(https:\/\/escape\.thingelstad\.com\/room\/2025-07-01\/room-4\/\): /m);
  assert.match(text, /^- \[Plain \(draft\)\]\(https:\/\/escape\.thingelstad\.com\/list\/2-plain\/\)$/m);
  assert.match(text, /^- \[Atom feed\]\(https:\/\/escape\.thingelstad\.com\/feed\.xml\): /m);
  assert.match(text.split('\n## ')[0], /newest first/, 'the order is said above the first heading');

  assert.notDeepEqual(llmsShapeProblems('# T\n\n## Rooms\n\nNewest first.\n'), [], 'a line with no link fails');
  assert.notDeepEqual(llmsShapeProblems('# T\n\n## Data\n\n- [A](https://a.example/) and [B](https://b.example/)\n'), []);
  assert.notDeepEqual(llmsShapeProblems('# T\n\n## Lists\n\n- [A](https://a.example/) by Jamie\n'), []);
  assert.notDeepEqual(llmsShapeProblems('# T\n\n### About\n\nProse.\n'), [], '"###" starts a section too');
});

let built;
async function pages() {
  if (!built) {
    const { Eleventy } = await import('@11ty/eleventy');
    const root = path.join(__dirname, '..');
    const eleventy = new Eleventy(path.join(root, 'src'), path.join(root, '_site'), {
      configPath: path.join(root, 'eleventy.config.js'),
      quietMode: true
    });
    built = await eleventy.toJSON();
  }
  return built;
}

test('the built llms.txt is in the shape the llmstxt.org parser reads', async () => {
  const llms = (await pages()).find((page) => page.url === '/llms.txt')?.content;
  assert.ok(llms, 'no /llms.txt');
  assert.deepEqual(llmsShapeProblems(llms), []);
});

test('the built JSON Feed carries the same entries as the Atom feed', async () => {
  const site = await pages();
  const content = (url) => site.find((page) => page.url === url)?.content;

  const feed = JSON.parse(content('/feed.json'));
  const atomIds = [...content('/feed.xml').matchAll(/<id>(tag:[^<]+)<\/id>/g)].map((match) => match[1]);
  assert.equal(feed.version, 'https://jsonfeed.org/version/1.1');
  assert.deepEqual(feed.items.map((item) => item.id), atomIds);
  for (const item of feed.items) {
    assert.ok(item.content_html.startsWith('<p>'));
    assert.ok(item.url.startsWith('https://escape.thingelstad.com/room/'));
  }

  const rooms = JSON.parse(content('/rooms.json'));
  assert.equal(rooms.rooms.length, rooms.counts.rooms);
  assert.deepEqual(contractProblems(rooms), [], 'the built /rooms.json keeps the MCP contract');
  assert.deepEqual(strayWhitespace(rooms), [], 'no value in the built /rooms.json has stray whitespace');
  assert.match(content('/llms.txt'), /^# Escaping Things\n/);
});

test('the stats page and every footer say Escaping Things is in the thingelstad.com MCP', async () => {
  const site = await pages();
  const content = (url) => site.find((page) => page.url === url)?.content;

  const stats = content('/stats/');
  assert.match(stats, /href="https:\/\/mcp\.thingelstad\.com\/\?ref=escape-stats"/);
  assert.match(stats, /Weekly Thing subscription, free or paid/, 'the stats note says what connecting takes');
  for (const url of ['/', '/stats/', '/rooms/']) {
    assert.match(content(url), /href="https:\/\/mcp\.thingelstad\.com\/\?ref=escape-footer"/, `${url} footer`);
  }
});
