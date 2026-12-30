# the open api

wat u can build on without askin anybody. a discord bot, a stream overlay, a website, a page in ur own launcher, whatever. no key, no sign up, works from any page (CORS is open) n every answer is json unless it says otherwise

`https://xboxhomebrew.store/api/social/v1`

on the console? it cant do https, so same thing on `http://api.xboxhomebrew.store/api/social/v1`

## who n what

| | |
|---|---|
| `GET /online` | how many ppl r on right now, per game |
| `GET /games` | every game the store knows, its modes, maps, boards n achievements |
| `GET /boards/GAME/BOARD?map=` | a top 25. `map` for the boards that r per map (`maps` in `/games` lists em) |
| `GET /gamerscore` | top 25 by gamerscore |
| `GET /achievements` | all of em n how many % of players got each (`have`) |
| `GET /players/NAME` | one player: games, totals, achievements |
| `GET /news` | the last 20 records n achievements |
| `GET /events` | game nights open to everybody |

```
curl https://xboxhomebrew.store/api/social/v1/online

{"online":2,"games":[{"id":"timesplitters","name":"TimeSplitters DX","online":2,"playing":2,"open":1}, ...]}
```

`online` = on in that game, `playing` = in a match, `open` = in a room friends can hop in. numbers only. **who** it is only goes to their friends, n ppl who hide r not counted

in a board `at` is a time in ms, n `sure: true` means two consoles sent the same result

## maps

TimeSplitters maps ppl made: `GET https://xboxhomebrew.store/api/tsfp/v1/web/maps?q=&sort=new|top|name&page=` n the file at `/api/tsfp/v1/maps/CODE`. all of it in [TSFP-MAPS.md](TSFP-MAPS.md)

## be nice

- 240 calls a minute per address, then u get a `429`. ask `/online` every 30 secs or so, not every second
- errors r a status n `{"message": "..."}`
- new fields can show up any time, skip wat u dont know. nothing here gets renamed or taken out of v1
- names n map titles r typed by players. escape em before they go in a page
- somebody can switch off their records, then `/players/NAME` is a 404 n they drop off the boards. dont keep old copies around

## make a game that talks to it

friends, invites, match results n achievements in ur own game. thats the console side, its a sealed protocol so nobody can fake it on the wire: [SOCIAL.md](SOCIAL.md), n the c code that already does it all is `client/social.c` in [xboxgames-online](https://github.com/JizzyRivers/xboxgames-online). ur game needs an entry in `src/social/games.js`, send a pull request

## not open

messages, friends lists n who exactly is on. those r for the player n go by their own sign in, theres no way yet to let another app in on ur account. if u got a good use for it open an issue n say wat it is
