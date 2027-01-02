// What the store knows about each game: which numbers a console may send, the
// boards they make, and the achievements. All of it is worked out here, so a
// new achievement needs no new build of the game.
//
//   stats   name: the most one player can have in one match; more is refused
//   maps    what the website calls them (without a name: as the game sends it)
//   boards  best: the best single match, on each map of these modes
//           total: everything somebody ever did
//   awards  [title, what for, Gamerscore, rule]; a game's add up to 1,000. Titles up to 48
//           letters, what for up to 90: the consoles have no more room (social.h). A rule:
//             total {stat: n}  over all matches      hours n   played altogether
//             count n          matches               maps n    different ones won in `mode` (of: only these)
//             each n           like a match rule, on n different maps; counted from when the award was made
//             match {stat: n}, accuracy [percent, shots], under seconds, players n: all in one match
//           and for all but total and hours: mode, won (only a won one counts), map (only there)

// (a mode where each player wins or loses alone)
export const VERSUS = ['deathmatch', 'squad'];

const MINUTE = 60;
/** one achievement for each level, called what the level is called */
const levels = (maps, mode, points, words) => Object.fromEntries(Object.entries(maps).map(([id, name], i) => [`level-${id}`, [name.replace(/^\d+\. /, ''), words(i + 1), points, { maps: 1, of: [id], mode }]]));
const realm = (title, words, of) => [title, words, 25, { maps: of.length, of, mode: 'level' }];
const some = (letter, n) => Array.from({ length: n }, (_, i) => `${letter}${i + 1}`);
const REALMS = { a: 6, b: 6, c: 5, d: 5, e: 2, f: 2, g: 5, h: 4, i: 5, j: 6, k: 5 };

// The launchers: somebody can be in one, but it has no matches, boards or achievements
export const APPS = { nomad: { name: 'Proteus Nomad' }, pharos: { name: 'Proteus Pharos' } };

export const GAMES = {
  bruteforce: {
    name: 'Brute Force DX', modes: { mission: 'Co-op mission', deathmatch: 'Deathmatch', squad: 'Squad deathmatch' },
    maps: {
      1: '1. Welcome to the 23rd!', 2: '2. Rescue Brutus', 3: '3. Cemetery Gates', 4: '4. Hunting for Shadoon', 5: '5. Terrorist Ghetto',
      6: '6. Lonesome Death of Edward Kingman', 7: '7. Ship Graveyard', 8: '8. Return to Osiris', 9: '9. Seers on the Bayou', 10: '10. Squirm',
      11: '11. Supermutant', 12: '12. Kill Shadoon', 13: '13. Abaddon', 14: '14. SETI 2049', 15: '15. Hostile Reception', 16: '16. Ripe for Plunder',
      17: '17. Shrike Rogues', 18: '18. The Anvil',
    },
    stats: { score: 1_000_000, kills: 5000, heads: 5000, lost: 1000, shots: 200_000, hits: 200_000 },
    boards: {
      mission: { name: 'Best co-op mission', best: 'score', modes: ['mission'], won: true },
      kills: { name: 'Kills', total: 'kills' }, heads: { name: 'Headshots', total: 'heads' }, wins: { name: 'Matches won', total: 'wins' },
    },
    awards: {
      first: ['Boots on the ground', 'Finish a mission with a friend', 10, { count: 1, mode: 'mission', won: true }],
      clean: ['Nobody left behind', 'Win a co-op mission without losing an operative', 20, { match: { lost: 0 }, mode: 'mission', won: true }],
      sharp: ['Between the eyes', '10 headshots in one mission', 20, { match: { heads: 10 }, mode: 'mission' }],
      hundred: ['Brute', '100 kills', 10, { total: { kills: 100 } }],
      thousand: ['Force', '1,000 kills', 40, { total: { kills: 1000 } }],
      duel: ['Last one standing', 'Win a deathmatch online', 10, { count: 1, mode: 'deathmatch', won: true }],
      tour: ['Tour of duty', 'Win 9 different missions together', 50, { maps: 9, mode: 'mission' }],
      campaign: ['Whole campaign', 'Win all 18 missions together', 100, { maps: 18, mode: 'mission' }],
      // in one mission or match
      squad4: ['Full squad', 'Win a mission with four players or more', 15, { players: 4, mode: 'mission', won: true }],
      steady: ['Steady hands', 'Win a mission with half of 100 shots or more on target', 15, { accuracy: [50, 100], mode: 'mission', won: true }],
      marksman: ['Every bullet counts', 'Win a mission with 65 of every 100 shots on target, and 100 shots or more', 25, { accuracy: [65, 100], mode: 'mission', won: true }],
      hawk: ['Eye of the Hawk', '25 headshots in one mission', 25, { match: { heads: 25 }, mode: 'mission' }],
      rampage: ['Tex would be proud', '30 kills in one mission', 15, { match: { kills: 30 }, mode: 'mission' }],
      massacre: ['They sent an army', '60 kills in one mission', 25, { match: { kills: 60 }, mode: 'mission' }],
      fast: ['In and out', 'Win a mission in under 10 minutes', 15, { under: 10 * MINUTE, mode: 'mission', won: true }],
      faster: ['Before the coffee is cold', 'Win a mission in under 5 minutes', 25, { under: 5 * MINUTE, mode: 'mission', won: true }],
      untouched: ['Nobody laid a hand on me', 'Win a deathmatch without dying', 30, { match: { lost: 0 }, mode: 'deathmatch', won: true }],
      // over time
      heads100: ['Headstrong', '100 headshots', 10, { total: { heads: 100 } }],
      heads1000: ['Head count', '1,000 headshots', 40, { total: { heads: 1000 } }],
      kills5000: ['Brute force', '5,000 kills', 60, { total: { kills: 5000 } }],
      clean5: ['Clone budget', 'Win 5 different missions without losing an operative', 25, { each: 5, match: { lost: 0 }, mode: 'mission', won: true }],
      clean18: ['No clones needed', 'Win all 18 missions without losing an operative', 70, { each: 18, match: { lost: 0 }, mode: 'mission', won: true }],
      wins10: ['Regulars', 'Win 10 missions together', 10, { count: 10, mode: 'mission', won: true }],
      wins50: ['Career soldiers', 'Win 50 missions together', 30, { count: 50, mode: 'mission', won: true }],
      duel10: ['Arena favorite', 'Win 10 deathmatches', 20, { count: 10, mode: 'deathmatch', won: true }],
      duel25: ['Undisputed', 'Win 25 deathmatches', 30, { count: 25, mode: 'deathmatch', won: true }],
      squad: ['Squad goals', 'Win a squad deathmatch', 10, { count: 1, mode: 'squad', won: true }],
      squad10: ['Better together', 'Win 10 squad deathmatches', 25, { count: 10, mode: 'squad', won: true }],
      hours10: ['Long tour', 'Play for 10 hours', 15, { hours: 10 }],
      hours50: ['Lifer', 'Play for 50 hours', 25, { hours: 50 }],
    },
  },
  timesplitters: {
    name: 'TimeSplitters DX', modes: { story: 'Co-op story' },
    maps: {
      1: '1. Time to Split', 2: '2. Scotland the Brave', 3: '3. The Russian Connection', 4: '4. The Khallos Express', 5: '5. Mansion of Madness',
      6: '6. What Lies Below', 7: '7. Breaking and Entering', 8: '8. You Genius, U-Genix', 9: '9. Machine Wars', 10: '10. Something to Crow About',
      11: '11. You Take the High Road', 12: '12. The Hooded Man', 13: '13. Future Perfect',
    },
    stats: { score: 1_000_000, kills: 5000, heads: 5000 },
    boards: {
      story: { name: 'Best co-op level', best: 'score', modes: ['story'], won: true },
      kills: { name: 'Kills', total: 'kills' }, heads: { name: 'Headshots', total: 'heads' },
    },
    awards: {
      first: ['Time to split', 'Finish a story level with a friend', 10, { count: 1, mode: 'story', won: true }],
      sharp: ['Head of his time', '25 headshots in one level', 20, { match: { heads: 25 }, mode: 'story' }],
      hundred: ['Splitter splitter', '100 kills', 10, { total: { kills: 100 } }],
      thousand: ['Future perfect', '1,000 kills', 40, { total: { kills: 1000 } }],
      tour: ['Through the ages', 'Win 5 different story levels together', 50, { maps: 5, mode: 'story' }],
      always: ['Every when', 'Win all 13 story levels together', 100, { maps: 13, mode: 'story' }],
      // in one level
      kills30: ['Busy day', '30 kills in one level', 15, { match: { kills: 30 }, mode: 'story' }],
      kills60: ['Busy century', '60 kills in one level', 30, { match: { kills: 60 }, mode: 'story' }],
      island: ['Storm the island', '50 kills in Time to Split', 25, { match: { kills: 50 }, mode: 'story', map: '1' }],
      russia: ['From Russia with lead', '60 kills in The Russian Connection', 30, { match: { kills: 60 }, mode: 'story', map: '3' }],
      mansion: ['Aim for the head, they said', '20 headshots in Mansion of Madness', 20, { match: { heads: 20 }, mode: 'story', map: '5' }],
      heads10: ['Warming up', '10 headshots in one level', 10, { match: { heads: 10 }, mode: 'story' }],
      heads50: ['Losing their heads', '50 headshots in one level', 30, { match: { heads: 50 }, mode: 'story' }],
      fast: ['Time flies', 'Win a level in under 15 minutes', 10, { under: 15 * MINUTE, mode: 'story', won: true }],
      faster: ['Ahead of time', 'Win a level in under 8 minutes', 25, { under: 8 * MINUTE, mode: 'story', won: true }],
      // over time
      fastall: ['No time to lose', 'Win every level in under 20 minutes', 50, { each: 13, under: 20 * MINUTE, mode: 'story', won: true }],
      busy5: ['Trouble in every age', '30 kills in each of 5 different levels', 30, { each: 5, match: { kills: 30 }, mode: 'story' }],
      kills300: ['Time cop', '300 kills', 15, { total: { kills: 300 } }],
      kills5000: ['Extinction event', '5,000 kills', 60, { total: { kills: 5000 } }],
      heads100: ['Heads up', '100 headshots', 10, { total: { heads: 100 } }],
      heads500: ['Head hunter', '500 headshots', 30, { total: { heads: 500 } }],
      heads2500: ['Heads will roll', '2,500 headshots', 60, { total: { heads: 2500 } }],
      wins10: ['Regular travelers', 'Win 10 story levels together', 15, { count: 10, mode: 'story', won: true }],
      wins50: ['Frequent travelers', 'Win 50 story levels together', 35, { count: 50, mode: 'story', won: true }],
      wins100: ['Stuck in a loop', 'Win 100 story levels together', 40, { count: 100, mode: 'story', won: true }],
      hours5: ['Time well spent', 'Play for 5 hours', 10, { hours: 5 }],
      hours20: ['What year is it?', 'Play for 20 hours', 25, { hours: 20 }],
    },
  },
  gauntlet: {
    name: 'Gauntlet DX', modes: { level: 'Co-op level' },
    maps: {
      a1: 'Castle: Courtyard', a2: 'Castle: Barracks', a3: 'Castle: Armory', a4: 'Castle: Treasury', a5: 'Castle: Chimera', a6: 'Castle: Dungeon',
      b1: 'Mountain: Valley', b2: 'Mountain: Peak', b3: 'Mountain: Cliff', b4: 'Mountain: Cave', b5: 'Mountain: Cavern', b6: 'Mountain: Dragon',
      c1: 'Desert: Ruins', c2: 'Desert: Temple', c3: 'Desert: Pyramid', c4: 'Desert: Tombs', c5: 'Desert: Genie',
      d1: 'Forest: Swamp', d2: 'Forest: Roots', d3: 'Forest: Tree', d4: 'Forest: Branches', d5: 'Forest: Spider',
      e1: 'Desecrated Temple', e2: 'Desecrated Temple: Altar', f1: 'Underworld: Gates', f2: 'Underworld: Throne',
      g1: 'Province: Fields', g2: 'Province: Town', g3: 'Province: Cemetery', g4: 'Province: Mausoleum', g5: 'Province: Lich',
      h1: 'Battlefield: Trenches', h2: 'Battlefield: Towers', h3: 'Battlefield: Fortress', h4: 'Battlefield: Citadel',
      i1: 'Ice: Docks', i2: 'Ice: Camp', i3: 'Ice: Mine', i4: 'Ice: Fissure', i5: 'Ice: Yeti',
      j1: 'Dream: Carnival', j2: 'Dream: Grounds', j3: 'Dream: House', j4: 'Dream: Illusion', j5: 'Dream: Wraith', j6: 'Dream: Nightmare',
      k1: 'Sky: Mothership', k2: 'Sky: Spire', k3: 'Sky: Docks', k4: 'Sky: Shipyard', k5: 'Sky: Fiend',
      s1: 'Secret: Lab', s2: 'Secret: Psychedelic', s3: 'Secret: Space', s4: 'Secret: Gauntlet', s5: 'Secret: Trenches', s6: 'Secret: Docks', s7: 'Secret: Henhouse', s8: 'Secret: Crops',
    },
    stats: { score: 1_000_000, kills: 5000, bosses: 20, nests: 1000, gold: 100_000 },
    boards: {
      level: { name: 'Best co-op level', best: 'score', modes: ['level'], won: true },
      kills: { name: 'Monsters', total: 'kills' }, nests: { name: 'Generators', total: 'nests' }, gold: { name: 'Gold', total: 'gold' },
    },
    awards: {
      first: ['Stronger together', 'Finish a level with a friend', 10, { count: 1, mode: 'level', won: true }],
      hundred: ['Monster hunter', '100 monsters', 10, { total: { kills: 100 } }],
      thousand: ['Legend of the tower', '2,500 monsters', 40, { total: { kills: 2500 } }],
      nests: ['Pest control', '25 generators in one level', 20, { match: { nests: 25 }, mode: 'level' }],
      gold: ['Treasure hunter', '10,000 gold', 20, { total: { gold: 10_000 } }],
      boss: ['Guardian no more', 'Beat a Guardian together', 30, { match: { bosses: 1 }, mode: 'level' }],
      tour: ['Long way from home', 'Finish 10 different levels together', 50, { maps: 10, mode: 'level' }],
      realms: ['Dark legacy', 'Finish 30 different levels together', 100, { maps: 30, mode: 'level' }],
      castle: realm('King of the castle', 'Finish all 6 castle levels together', some('a', 6)),
      mountain: realm('Over the mountain', 'Finish all 6 mountain levels together', some('b', 6)),
      desert: realm('Sand in the armor', 'Finish all 5 desert levels together', some('c', 5)),
      forest: realm('Out of the woods', 'Finish all 5 forest levels together', some('d', 5)),
      temple: realm('Temple run-in', 'Finish both levels of the Desecrated Temple together', some('e', 2)),
      underworld: realm('To hell and back', 'Finish both Underworld levels together', some('f', 2)),
      province: realm('Forsaken no more', 'Finish all 5 province levels together', some('g', 5)),
      battlefield: realm('War stories', 'Finish all 4 battlefield levels together', some('h', 4)),
      ice: realm('Cold feet', 'Finish all 5 ice levels together', some('i', 5)),
      dream: realm('Wake up', 'Finish all 6 dream levels together', some('j', 6)),
      sky: realm('Head in the clouds', 'Finish all 5 sky levels together', some('k', 5)),
      secret: ['Behind the curtain', 'Finish a level of the Secret Realm together', 15, { maps: 1, of: some('s', 8), mode: 'level' }],
      secrets: ['No secrets left', 'Finish all 8 levels of the Secret Realm together', 50, { maps: 8, of: some('s', 8), mode: 'level' }],
      everything: ['Nothing left to loot', 'Finish all 51 levels outside the Secret Realm together', 90, { maps: 51, of: Object.entries(REALMS).flatMap(([l, n]) => some(l, n)), mode: 'level' }],
      guardians: ['Unguarded', 'Finish the levels of 8 Guardians, from the Chimera to the Fiend', 40, { maps: 8, of: ['a5', 'b6', 'c5', 'd5', 'g5', 'i5', 'j5', 'k5'], mode: 'level' }],
      // in one level
      party: ['Warrior, Valkyrie, Wizard, Archer', 'Finish a level with four players', 15, { players: 4, mode: 'level', won: true }],
      kills100: ['Crowd control', '100 monsters in one level', 10, { match: { kills: 100 }, mode: 'level' }],
      kills250: ['They keep coming', '250 monsters in one level', 25, { match: { kills: 250 }, mode: 'level' }],
      nests50: ['Out of production', '50 generators in one level', 15, { match: { nests: 50 }, mode: 'level' }],
      purse: ['Heavy pockets', '1,000 gold in one level', 15, { match: { gold: 1000 }, mode: 'level' }],
      // over time
      kills500: ['Monster problem', '500 monsters', 10, { total: { kills: 500 } }],
      kills10000: ['Monster census', '10,000 monsters', 50, { total: { kills: 10_000 } }],
      nests500: ['Factory closed', '500 generators', 20, { total: { nests: 500 } }],
      gold50000: ['Dragon\'s hoard', '50,000 gold', 35, { total: { gold: 50_000 } }],
      boss10: ['Big game', 'Beat 10 Guardians', 20, { total: { bosses: 10 } }],
      boss50: ['They know your name', 'Beat 50 Guardians', 20, { total: { bosses: 50 } }],
      hours10: ['Needs food, badly', 'Play for 10 hours', 15, { hours: 10 }],
    },
  },
  halo: {
    name: 'Halo DX', modes: { level: 'Co-op level' },
    maps: {
      a10: '1. The Pillar of Autumn', a30: '2. Halo', a50: '3. The Truth and Reconciliation', b30: '4. The Silent Cartographer', b40: '5. Assault on the Control Room',
      c10: '6. 343 Guilty Spark', c20: '7. The Library', c40: '8. Two Betrayals', d20: '9. Keyes', d40: '10. The Maw',
    },
    // difficulty: 0 easy, 1 normal, 2 heroic, 3 legendary
    stats: { score: 1_000_000, kills: 5000, hunters: 100, lost: 1000, difficulty: 3 },
    boards: {
      level: { name: 'Best co-op level', best: 'score', modes: ['level'], won: true },
      kills: { name: 'Enemies', total: 'kills' }, hunters: { name: 'Hunters', total: 'hunters' }, wins: { name: 'Levels finished', total: 'wins' },
    },
    awards: {
      first: ['Two sets of armor', 'Finish a level with a friend', 10, { count: 1, mode: 'level', won: true }],
      hundred: ['Bad day for the Covenant', '100 enemies', 10, { total: { kills: 100 } }],
      thousand: ['One ring army', '2,500 enemies', 40, { total: { kills: 2500 } }],
      hunters: ['Hunter hunter', 'Take down 2 Hunters in one level', 20, { match: { hunters: 2 }, mode: 'level' }],
      clean: ['Shields up', 'Finish a co-op level without dying', 30, { match: { lost: 0 }, mode: 'level', won: true }],
      heroic: ['Heroes, plural', 'Finish a level together on Heroic', 20, { match: { difficulty: 2 }, mode: 'level', won: true }],
      legendary: ['The stuff of legend', 'Finish a level together on Legendary', 50, { match: { difficulty: 3 }, mode: 'level', won: true }],
      tour: ['Halfway around', 'Finish 5 different levels together', 50, { maps: 5, mode: 'level' }],
      ring: ['Full circle', 'Finish all 10 levels together', 100, { maps: 10, mode: 'level' }],
      // in one level
      kills50: ['Target rich', '50 enemies in one level', 10, { match: { kills: 50 }, mode: 'level' }],
      kills100: ['Flood control', '100 enemies in one level', 20, { match: { kills: 100 }, mode: 'level' }],
      fast: ['Double time', 'Finish a level in under 15 minutes', 10, { under: 15 * MINUTE, mode: 'level', won: true }],
      faster: ['Warthog speed', 'Finish a level in under 10 minutes', 25, { under: 10 * MINUTE, mode: 'level', won: true }],
      reader: ['Skimmed it', 'Finish The Library in under 30 minutes', 15, { under: 30 * MINUTE, mode: 'level', won: true, map: 'c20' }],
      library: ['Quiet, please', 'Finish The Library without dying', 20, { match: { lost: 0 }, mode: 'level', won: true, map: 'c20' }],
      cleanheroic: ['Bulletproof', 'Finish a level on Heroic or harder without dying', 25, { match: { lost: 0, difficulty: 2 }, mode: 'level', won: true }],
      cleanlegendary: ['Mjolnir certified', 'Finish a level on Legendary without dying', 40, { match: { lost: 0, difficulty: 3 }, mode: 'level', won: true }],
      // over time
      heroic5: ['Halfway heroes', 'Finish 5 different levels on Heroic or harder', 25, { each: 5, match: { difficulty: 2 }, mode: 'level', won: true }],
      heroic10: ['Heroes of the ring', 'Finish all 10 levels on Heroic or harder', 50, { each: 10, match: { difficulty: 2 }, mode: 'level', won: true }],
      legendary3: ['Growing legend', 'Finish 3 different levels on Legendary', 30, { each: 3, match: { difficulty: 3 }, mode: 'level', won: true }],
      legendary10: ['Two living legends', 'Finish all 10 levels on Legendary', 100, { each: 10, match: { difficulty: 3 }, mode: 'level', won: true }],
      clean3: ['Spartans never die', 'Finish 3 different levels without dying', 20, { each: 3, match: { lost: 0 }, mode: 'level', won: true }],
      clean10: ['Missing in action', 'Finish all 10 levels without dying', 50, { each: 10, match: { lost: 0 }, mode: 'level', won: true }],
      kills500: ['Covenant complaint', '500 enemies', 15, { total: { kills: 500 } }],
      hunters10: ['Orange is a weak spot', '10 Hunters', 10, { total: { hunters: 10 } }],
      hunters50: ['Extinct species', '50 Hunters', 20, { total: { hunters: 50 } }],
      wins25: ['Ring runners', 'Finish 25 levels together', 20, { count: 25, mode: 'level', won: true }],
      hours10: ['Need a weapon?', 'Play for 10 hours', 15, { hours: 10 }],
    },
  },
};

// each level is worth something by itself
const LEVELS = {
  bruteforce: ['mission', 10, n => `Win mission ${n} together`], timesplitters: ['story', 15, n => `Win story level ${n} together`], halo: ['level', 15, n => `Finish level ${n} together`],
};
for (const [game, [mode, points, words]] of Object.entries(LEVELS)) Object.assign(GAMES[game].awards, levels(GAMES[game].maps, mode, points, words));

const wonMaps = (rule, p) => Object.keys(p?.won?.[rule.mode] ?? {}).filter(m => !rule.of || rule.of.includes(m)).length;
const times = (rule, p) => p?.counts?.[`${rule.mode}${rule.won ? '+' : ''}`] ?? 0;

/** is this match one that counts for the rule? m: {mode, map, won, seconds, players, row} */
export function fits(rule, m) {
  if ((rule.mode && m.mode !== rule.mode) || (rule.won && !m.won) || (rule.map && m.map !== rule.map)) return false;
  if (rule.under && !(m.seconds > 0 && m.seconds < rule.under)) return false;
  if (rule.players && m.players < rule.players) return false;
  if (rule.accuracy && !((m.row.shots ?? 0) >= rule.accuracy[1] && (m.row.hits ?? 0) * 100 >= m.row.shots * rule.accuracy[0])) return false;
  // (none lost is the one thing where less is better)
  return Object.entries(rule.match ?? {}).every(([k, n]) => (n === 0 ? (m.row[k] ?? 0) === 0 : (m.row[k] ?? 0) >= n));
}
/** does this player have it now? p: what is kept of them in the game, m: the match just counted, key: the award's */
export function earned(rule, p, m, key) {
  if (rule.total) return Object.entries(rule.total).every(([k, n]) => (p.totals[k] ?? 0) >= n);
  if (rule.hours) return p.seconds >= rule.hours * 3600;
  if (rule.each) return (p.marks?.[key]?.length ?? 0) >= rule.each;
  if (rule.maps) return wonMaps(rule, p) >= rule.maps;
  if (rule.count) return times(rule, p) >= rule.count;
  return fits(rule, m);
}

/** how far on the way: [has, needs]; null where it is all or nothing in one match */
export function progress(rule, p, key) {
  const of = (has, needs) => [Math.min(has, needs), needs];
  if (rule.total) { const [k, n] = Object.entries(rule.total)[0]; return of(p?.totals[k] ?? 0, n); }
  if (rule.hours) return of(Math.floor((p?.seconds ?? 0) / 3600), rule.hours);
  if (rule.each) return of(p?.marks?.[key]?.length ?? 0, rule.each);
  if (rule.maps > 1) return of(wonMaps(rule, p), rule.maps);
  if (rule.count > 1) return of(times(rule, p), rule.count);
  return null;
}

/** where the website puts it */
export const kindOf = rule => (rule.maps ? 'levels' : rule.total || rule.hours || rule.each || rule.count > 1 ? 'career' : 'skill');
