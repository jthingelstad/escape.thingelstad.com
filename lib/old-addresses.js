// A room's address is made from its date and name (/room/<date>/<name>/, and the first site's
// /room/<Room-ID>-<name>/), so correcting either in Grist moves the page. This finds the addresses
// a sync is about to retire and adds them to the aliases that src/_data/legacyRooms.js redirects.

function addressesOf(room) {
  return [room.slug, room.legacySlug].filter(Boolean);
}

// `before` and `after` are the catalogs either side of the sync. Returns the aliases with every
// address a room had before and has no longer, unless another room has taken it.
function keepOldAddresses(before, after, aliases) {
  const inUse = new Set(after.rooms.flatMap(addressesOf));
  const kept = Object.fromEntries(Object.entries(aliases).map(([id, from]) => [id, [...from]]));
  const added = [];

  before.rooms.forEach((room) => {
    if (!after.lookups.rooms.byAirtableId[room.airtableId]) return;
    addressesOf(room).forEach((from) => {
      if (inUse.has(from) || Object.values(kept).some((routes) => routes.includes(from))) return;
      kept[room.airtableId] = [...(kept[room.airtableId] || []), from];
      added.push(from);
    });
  });

  // An address a room has gone back to, or another room now has, is a page again. A room that is
  // no longer on the site has no page to send its addresses to, and legacyRooms.js refuses it.
  Object.keys(kept).forEach((id) => {
    const onSite = Boolean(after.lookups.rooms.byAirtableId[id]);
    kept[id] = onSite ? kept[id].filter((from) => !inUse.has(from)) : [];
    if (kept[id].length === 0) delete kept[id];
  });

  return { aliases: kept, added };
}

module.exports = { keepOldAddresses };
