// A trip's room count on the home page and /trips/ (Jamie, 2026-12-24): "5 rooms planned" before
// its first room is played, "2 of 5 rooms played" while some are still scheduled, and "5 rooms" once
// all are played.
function tripRoomWords({ roomCount, playedRoomCount }) {
  const rooms = roomCount === 1 ? 'room' : 'rooms';
  if (playedRoomCount >= roomCount) return `${roomCount} ${rooms}`;
  if (playedRoomCount === 0) return `${roomCount} ${rooms} planned`;
  return `${playedRoomCount} of ${roomCount} ${rooms} played`;
}

module.exports = { tripRoomWords };
