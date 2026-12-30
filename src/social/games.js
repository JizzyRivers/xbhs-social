// What the store knows about each game: which numbers a console may send, the
// boards they make, and the achievements. All of it is worked out here, so a
// new achievement needs no new build of the game.
//
//   stats   name: the most one player can have in one match; more is refused
//   maps    what the website calls them (without a name: as the game sends it)
//   boards  best: the best single match, on each map of these modes
//           total: everything somebody ever did
//   awards  total {stat: n}  over all matches     maps n     different maps won in `mode`
//           match {stat: n}  in one match         won        only a won one counts
//           count n          matches               mode       only this one counts

// (a mode where each player wins or loses alone)
export const VERSUS = ['deathmatch', 'squad'];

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
    },
  },
};

/** does this player have it now? p: what is kept of them in the game, m: the match just counted */
export function earned(rule, p, m) {
  const counts = !((rule.mode && m.mode !== rule.mode) || (rule.won && !m.won));
  if (rule.total) return Object.entries(rule.total).every(([k, n]) => (p.totals[k] ?? 0) >= n);
  if (rule.maps) return Object.keys(p.won?.[rule.mode] ?? {}).length >= rule.maps;
  if (rule.count) return (p.counts?.[`${rule.mode}${rule.won ? '+' : ''}`] ?? 0) >= rule.count;
  // (none lost is the one thing where less is better)
  return counts && Object.entries(rule.match).every(([k, n]) => (n === 0 ? (m.row[k] ?? 0) === 0 : (m.row[k] ?? 0) >= n));
}

/** how far on the way: [has, needs]; null where it is all or nothing in one match */
export function progress(rule, p) {
  if (rule.total) { const [k, n] = Object.entries(rule.total)[0]; return [Math.min(p?.totals[k] ?? 0, n), n]; }
  if (rule.maps) return [Math.min(Object.keys(p?.won?.[rule.mode] ?? {}).length, rule.maps), rule.maps];
  if (rule.count > 1) return [Math.min(p?.counts?.[`${rule.mode}${rule.won ? '+' : ''}`] ?? 0, rule.count), rule.count];
  return null;
}
