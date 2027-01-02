# harbor.json

One file says everything Harbor has to know about your game: what it is called,
which numbers it sends, its records and its achievements. It goes at the top of
your zip, next to `default.xbe`. Check it at
https://xboxhomebrew.store/developers/ or with `node tools/check.mjs` in the
template: both say exactly what is wrong.

The store works out every record and achievement itself. The game only says what
happened in a match, so you can add achievements later without a new build, as
long as they use numbers the game already sends.

```json
{
  "harbor": 1,
  "id": "star-catch",
  "name": "Star Catch",
  "modes": { "solo": { "name": "Alone", "solo": true }, "duel": { "name": "Duel", "versus": true } },
  "maps": { "meadow": "1. Meadow", "harbor": "2. Harbor" },
  "stats": { "score": 100000, "stars": 500 },
  "boards": {
    "best": { "name": "Best round", "best": "score", "modes": ["solo", "duel"] },
    "stars": { "name": "Stars", "total": "stars" }
  },
  "achievements": [
    { "id": "ten", "title": "A handful", "words": "Catch 10 stars in one round", "points": 10, "rule": { "match": { "stars": 10 } } }
  ]
}
```

| Part | What it is |
|---|---|
| `harbor` | 1, the version of this format |
| `id` | Your game's own id: small letters, digits and `-`, 3 to 24. The game says it too (`harbor_start`). It can never change |
| `name` | What people see, 31 letters at most |
| `modes` | id: name. Or `{ "name", "solo", "versus" }`. `solo`: it can be played by one person; without it a match has two players or more. `versus`: each player wins or loses on their own, as in a deathmatch. Without it all win or lose together |
| `maps` | id: name. Levels, tracks, whatever your game has. One that only ever has one place still needs one |
| `stats` | The numbers you send for each player, and the most each can be in one match. A match with more is refused, so make it a number nobody can reach honestly |
| `boards` | The records. `best`: the best single match, on each map. With `modes`, and `won` if only a won match counts. `total`: a stat added up over everything somebody ever played. There is also `"total": "wins"` |
| `achievements` | 10 to 150, **together exactly 1,000 points**, 100 at most for one |

Ids in there are small letters, digits, `-` and `_`. Names, titles and words are
plain letters (ASCII): 48 for a title, 90 for the words, the Xbox has no room for
more.

`score` is never added up over matches. `hits` needs `shots` next to it, and
`heads` needs `kills`: the store refuses more hits than shots.

## Rules

One of these for each achievement:

| Rule | Earned when |
|---|---|
| `{ "match": { "stars": 10 } }` | One match had 10 or more. Several stats: all of them in the same match. **0 means exactly none**: `{ "bumps": 0 }` |
| `{ "accuracy": [50, 100] }` | One match had 50 percent or more hits, with 100 shots or more |
| `{ "under": 300, "won": true }` | One match took less than 300 seconds |
| `{ "players": 4 }` | One match had 4 players or more |
| `{ "total": { "stars": 1000 } }` | So many over all matches |
| `{ "hours": 10 }` | Played for so long altogether |
| `{ "count": 10, "mode": "duel" }` | So many matches of that mode |
| `{ "maps": 3, "mode": "solo" }` | Won so many different maps in that mode. `of`: only these maps count |
| `{ "each": 3, "match": { "bumps": 0 } }` | Did that on so many different maps |

The first four go together in one rule, and all of those and `each` and `count`
can have `"won": true` and `"mode"`. The first four can have `"map"` too.

Something your game notices itself, like a secret that was found? Send it as a
stat that is 0 or 1, and ask for `{ "match": { "secret": 1 } }`.

## Pictures

`harbor/<achievement>.png` in the zip, for example `harbor/ten.png`. Square, 64 x 64
or bigger, 128 x 128 is what is shown. An achievement without one gets a plain
badge.

## Good achievements

The points count like those of every other game, so somebody plays your game and
looks at them before it goes in. What we look for:

- All 1,000 can be had, by somebody who is not you.
- It takes hours, not minutes. Ten points for starting is fine, a hundred is not.
- Not only for people with a friend online: if your game can be played alone, so
  can most of the points.
- No other game's names, pictures or characters that are not yours to use.

## Later versions

Send a new version of your app with the new `harbor.json` in it. You may add
modes, maps, stats, records and achievements, change words, and move points
around (still 1,000). Taking something away is refused: people have it, and older
builds still send it. A new version without a `harbor.json` leaves everything as
it was.
