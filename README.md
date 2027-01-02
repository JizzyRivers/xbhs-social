# xbhs social

the server behind the social stuff on [xboxhomebrew.store](https://xboxhomebrew.store/players/). one account for every og xbox game that wants in: friends, whos on, invites without typin a code, records, achievements, messages, voice notes, game nights n shared TimeSplitters maps

brute force dx, timesplitters dx, gauntlet dx n halo dx run on it rn

its not xbox live n not tryna be. its for stuff live never had

## build somethin on it

u dont need to run this for that. [docs/API.md](docs/API.md) is the open api: whats bein played, boards, achievements, players, maps. no key, any language, any page

wanna put it in ur own game? start with [harbor-starter](https://github.com/JizzyRivers/harbor-starter), its a whole game with everythin hooked up. ur game gets friends, records n 1,000 gamerscore of its own, u describe it in one file ([docs/HARBOR-JSON.md](docs/HARBOR-JSON.md)). how it talks: [docs/SOCIAL.md](docs/SOCIAL.md)

## run ur own

node 20 or newer

```
npm install
npm start
```

then its on http://127.0.0.1:5000 n everything it keeps goes in `data/`. `PORT`, `LISTEN` n `STORE_DIR` change that. putting it on the internet? put https in front, it wont take passwords without it

**testin a game u make?** put its `harbor.json` in `data/games/` n start again, now this server knows it. `LISTEN=0.0.0.0` so ur xbox can reach it

`npm test` runs the tests

## wats in here

- `src/social/games.js` the games: wat they can send, their boards, their achievements. **new game or new achievement starts here**
- `src/services/SocialService.js` friends, presence, invites, matches, records
- `src/services/MessageService.js`, `EventService.js` messages n game nights
- `src/social/rewards.js`, `src/services/RewardsService.js` seasons, weekly quests n wat players wear. `FaceService.js` turns that into pictures an xbox can draw
- `src/services/AccountService.js`, `LinkService.js` accounts n linking a console
- `src/services/TsfpService.js`, `src/tsfp/` the map library n its checker
- `site/` the pages. some links in the menu go to parts of the store that aint in here

the live store runs these same files with its app catalogue around em. the catalogue n admin panel aint in here, other ppl wrote parts of that. so reviewing maps n handing out staff roles has no page here

## help out

- a game u wanna hook up, or achievements for one thats in already
- somethin cool on the api, tell us n we link it
- letting other apps in on ur account the safe way (app asks, u say yes, u can take it back). thats the big missing piece

BSD-2-Clause or CC0, ur pick
