// Dukes, XP, seasons and what one can wear. Nothing here is for sale for real
// money, and nothing changes how a game plays.
//
//   MONEY    what the website calls the currency
//   XP       per minute of a match; half of it at once, the rest (and all Dukes)
//            when a second account sent the same result
//   SEASONS  one is on from `starts` until the next one starts. It never closes:
//            after `ends` it can still be finished, but its `timed` items are for
//            those who finished it before `ends`, and nobody gets them later.
//   ITEMS    price       bought with Dukes            (0: everybody has it)
//            pass        [season, level]              comes with that level
//            timed       season                       finished it before it ended
//            all         game                         every achievement of that game

export const MONEY = 'Dukes';
export const LEVELS = 30, LEVEL_XP = 300, LEVEL_MONEY = 50;
export const RULES = {
  xpMinute: 10, friend: 0.25, newGame: 200,          // a quarter more with a friend; once for each game
  match: 10, win: 10,                                // Dukes
  quest: { xp: 100, dukes: 100 },
  fullMinutes: 180, after: 0.25,                     // a day: so long everything counts, then a quarter
  longest: 120,                                      // minutes of one match that count
  before: 1500,                                      // the most Dukes for what was played before all this
  spare: 50,                                         // Dukes for each level's worth of XP with no season left to fill
};

// `days` in place of dates: it starts the first time the store runs with it, and rewards.json keeps when that was.
// `waits`: paused until the owner turns it on in the admin panel; once switched there, the switch is what counts
export const SEASONS = {
  midway: { name: 'Midway', words: 'Named after what the Xbox was called before it was the Xbox', days: 70, waits: true },
};

export const KINDS = { avatar: 'Avatars', frame: 'Frames', background: 'Backgrounds', color: 'Name colors', title: 'Titles' };
const art = kind => (key, name, how) => [key, { kind, name, ...how }];
const avatar = art('avatar'), frame = art('frame'), background = art('background');
const color = (key, name, value, how) => [key, { kind: 'color', name, value, ...how }];
const title = (key, name, how) => [key, { kind: 'title', name, ...how }];
const pass = level => ({ pass: ['midway', level] });

export const ITEMS = Object.fromEntries([
  avatar('duke', 'The Duke', { price: 0 }),
  avatar('orb', 'Green orb', { price: 0 }),
  avatar('jewel', 'The jewel', { price: 150 }),
  avatar('disc', 'Disc one', { price: 150 }),
  avatar('tube', 'CRT', { price: 250 }),
  avatar('brick', 'Power brick', { price: 250 }),
  avatar('cable', 'Link cable', { price: 400 }),
  avatar('moon', 'Voice from the moon', { price: 600 }),
  avatar('radar', 'Radar', pass(5)),
  avatar('prop', 'Propeller', pass(20)),
  avatar('ace', 'Midway ace', { timed: 'midway' }),
  frame('steel', 'Steel', { price: 100 }),
  frame('green', 'Green glow', { price: 300 }),
  frame('rivets', 'Rivets', pass(10)),
  frame('wings', 'Gold wings', { timed: 'midway' }),
  frame('bruteforce', 'Brute Force, all of it', { all: 'bruteforce' }),
  frame('timesplitters', 'TimeSplitters, all of it', { all: 'timesplitters' }),
  frame('gauntlet', 'Gauntlet, all of it', { all: 'gauntlet' }),
  frame('halo', 'Halo, all of it', { all: 'halo' }),
  background('grid', 'Grid', { price: 200 }),
  background('boot', 'Boot blob', { price: 400 }),
  background('stars', 'Orbit', { price: 500 }),
  background('ocean', 'Pacific', pass(15)),
  background('sunrise', 'Sunrise over Midway', { timed: 'midway' }),
  color('lime', 'Lime', '#8cff4d', { price: 100 }),
  color('amber', 'Amber', '#ffb52e', { price: 100 }),
  color('ice', 'Ice', '#9fe8ff', { price: 100 }),
  color('coral', 'Coral', '#ff8f7a', pass(25)),
  title('player2', 'Player 2', { price: 0 }),
  title('couch', 'Couch legend', { price: 200 }),
  title('translucent', 'Translucent green', { price: 300 }),
  title('crew', 'Deck crew', pass(3)),
  title('veteran', 'Midway veteran', pass(30)),
  title('before', 'Finished Midway in time', { timed: 'midway' }),
]);

// three each week, the same for everybody. what: matches, wins, friend (matches with one), minutes, games (different ones)
export const QUESTS = [
  { id: 'three', words: 'Finish 3 matches', what: 'matches', n: 3 },
  { id: 'friend', words: 'Play 2 matches with a friend', what: 'friend', n: 2 },
  { id: 'hour', words: 'Play for an hour', what: 'minutes', n: 60 },
  { id: 'wins', words: 'Win 2 matches or co-op levels', what: 'wins', n: 2 },
  { id: 'both', words: 'Play 2 different games', what: 'games', n: 2 },
  { id: 'five', words: 'Finish 5 matches', what: 'matches', n: 5 },
  { id: 'evening', words: 'Play for two hours', what: 'minutes', n: 120 },
];
