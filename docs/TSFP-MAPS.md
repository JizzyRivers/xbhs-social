# TimeSplitters maps API

wat TimeSplitters DX talks to. maps made in Future Perfect's MapMaker, sent in from the console, loaded anywhere by a 6 letter code.

`http://api.xboxhomebrew.store/api/tsfp/v1` (plain http, the console cant do https. the site uses the same thing over https)

## rules

- a map is exactly **32768 bytes**, sent as is. always send `Content-Length`, chunked wont work
- answers are UTF-8 text, tab separated, one map a line, lines end in `\n`. lines starting w `#` are comments
- new columns only ever go on the end, so ignore wat u dont know
- errors: a status n one line `error<TAB>word<TAB>message`. go by the word, the message is for showing to ppl
- codes are 6 of `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (no I O 0 1), any case

## calls

| | | answer |
|---|---|---|
| `GET /maps` | the list, 20 a page. `X-Total` header has how many | lines |
| `GET /maps/CODE` | the map | 32768 bytes |
| `GET /maps/CODE/info` | one line, w the map's text as an extra column | line |
| `POST /maps` | send a map, the body is the map | `CODE<TAB>state` |
| `POST /maps/CODE/vote` | body `+1` or `-1`, header `X-Tsfp-Voter` | `up<TAB>down` |
| `POST /maps/CODE/report` | something wrong w it | `ok` |
| `POST /maps/CODE/delete` | header `X-Tsfp-Owner`, the key it was sent w | `ok` |

list options: `sort=new` / `top` / `name`, `q=` words in the name/author/text/code, `page=` from 1, `mode=` a bit number 1 to 14 in modes, `tile=` a tile set, `story=0` or `1`

columns: `code name author size sha256 up down downloads created flags story modes tileset` (n `text` on info)

- `sha256` is the whole file, hex. check it after downloading
- `created` is unix time
- `flags` bit 0: sent in by a member of the site, so the name is really theirs
- `modes`: bit n is set when mode n can be played on the map: 1 Story, 2 Deathmatch, 3 Team Deathmatch, 4 Capture the Bag, 5 BagTag, 6 Elimination, 7 Shrink, 8 Vampire, 9 Thief, 10 Virus, 11 Zones, 12 Assault, 13 Gladiator, 14 Monkey Assistant. `story` is the same as mode 1. `tileset` 1 to 5
- name up to 32 letters, author 24, text 224. control characters n line breaks come out as spaces

## sending one

headers:

- `X-Tsfp-Owner`: 64 hex digits, random, **a new one for every map**. keep it, its the only way to delete the map from the console
- `X-Tsfp-Author`: the name to show, UTF-8

`201` = new, `200` = somebody already sent that exact map n u get its code (it stays theirs).
state is `pending`, `listed` or `unlisted`. the code works right away in all of them, `listed` just means its in the public list, which an admin does by hand.

the site draws a lil floor plan of each map from its tiles (`site/timesplitters/plan.js`), no game art in it.

every map goes thru TimeSplitters DX's own checker first (`src/tsfp/validator.cjs`, change it over there not here). everything behind the map's own bytes has to be zero, the game leaves old memory there so clear it before sending.

## linked consoles

the easy way: the xbox shows 6 letters, u type em in at xboxhomebrew.store/account. how that goes is in [LINKING.md](https://github.com/JizzyRivers/xboxgames-online/blob/main/LINKING.md), n `client/link.c` over there does it all. wat comes out is the same kind of key as below n signs the same

or by hand. somebody w an account can link their xbox so maps show up under their name. the site shows a key once:

```
PFNY-766L-9Q2G-VDZG-JXHJ
```

take the dashes out n make it capitals. first 4 = key name, other 16 = secret. the secret never goes over the wire, u sign w it:

```
sign = first 32 bytes of BLAKE2b-512( "tsfp upload\n" + secret + "\n" + sha256 of the map in lowercase hex )
```

unkeyed BLAKE2b w a **64 byte** output, then cut to 32 (not BLAKE2b-256, that comes out different). in monocypher: `crypto_blake2b(hash, 64, msg, len)`.

headers `X-Tsfp-Key: PFNY` n `X-Tsfp-Sign:` 64 hex digits, on top of the normal two. the author is then the account's name.

to check urs: secret `766L9Q2GVDZGJXHJ`, sha256 `c35020473aed1b4642cd726cad727b63fff2824ad68cedd7ffb73c7cbd890479` (32768 zero bytes) gives

```
bfeb02f019bbb891c673d40964627a0cc38597d4cd05485e8a915c472a2495ce
```

sent it before u linked? send the same map again from the same xbox, signed. same owner key + good signature = it goes under ur account, answer is `200`. a map that already has an account keeps it.

the signature is only good for that one map, so somebody listening in cant send in another as u. they could copy the owner key off the wire tho, since its plain http, n delete that one map, or claim it if it has no account yet. thats why its one key per map.

## words

`size` `key` `vote` `body` 4xx: u sent something wrong · `invalid` 422: not a map the game can load · `code` 404 · `path` 404 · `account` 401: console got unlinked · `removed` 403: an admin took it down, it cant come back · `slow` 429 · `full` 429: too many of urs wait for a look, 503: too many of everybodys · `closed` 503 · `damaged` `server` 500

## limits, per address

10 new maps a day, 40 waiting for a look at once (per account if the console is linked), 120 calls a minute, 200 downloads an hour, 30 wrong codes an hour, 60 votes an hour, 10 reports a day. one vote per address per map, a new one replaces the old. 3 reports take a map out of the list till an admin looks. maps not listed n not downloaded for 90 days get deleted.

## no answer

got a 502, 503, 504, a timeout or a dropped connection? wait a few secs n try the same call again. all of them are safe to repeat: the same map gets its same code back, a vote or report from the same address counts once, a second delete says `code` cuz its already gone.
