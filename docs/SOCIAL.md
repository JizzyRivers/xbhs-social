# Friends, records and achievements

For the games that know the store: who is playing what, friends, invites
without typing a room code, match results, records and achievements. Under
`https://xboxhomebrew.store/api/social/v1`, and for consoles, which cannot do
HTTPS, `http://api.xboxhomebrew.store/api/social/v1`.

The people are the store's accounts. A console speaks for one with the key it
got when it was linked (Proteus writes `E:\XboxHomebrew\link.txt`, LINKING.md
in xboxgames-online). A game without that file plays on without all this.

**A game does not have to speak this itself:** `client/social.c` in
xboxgames-online does, and `test/social.test.js` there runs it against this
store.

## Adding a game

1. An entry in `src/social/games.js`: its modes, the numbers it may send and
   the most each can be in one match, its boards and its achievements.
   Everything is worked out here, so a new achievement needs no new build.
2. In the game: read link.txt (`link_read`), `social_start` with the game's
   name from step 1, then on a thread that may wait for the network
   `social_request`, POST, `social_answer`, over and over. It says itself when
   something is due.
3. `social_at` when the player goes somewhere else: the menu, a room (open, if
   a friend may come in), a match.
4. `social_match` once, when the result is there. Every console sends the
   whole table and says which row is its own; they have to agree on the
   numbers and on the id (`social_match_id` over the room's code and a count
   of its matches), so send what the match itself worked out, not a pad or a
   clock of one console.
5. Show `social_next`'s events: achievements, a new best, who asks, who calls.

## Talking to it

Text, UTF-8, fields with a tab between them, a line for each thing. At most
4096 bytes either way. It is plain HTTP, so both ways carry a seal: BLAKE2b-512,
the first 32 bytes, in hex. `secret` is the last 16 letters of the console's
key, never sent.

`POST hello`

    hello <TAB> key id <TAB> nonce, 32 hex <TAB> public key, 64 hex <TAB> game <TAB> version
    seal <TAB> BLAKE2b("xbhs hello\n" secret "\n" the line above, without its end)

The public key is X25519, new at each start of the game. The answer:

    session <TAB> id, 16 hex <TAB> nonce, 32 hex <TAB> whose console it is
    seal <TAB> ...

Both now have the session's key: `BLAKE2b("xbhs social\n" secret "\n" the
console's nonce "\n" the store's nonce)`. From here on the seal is
`BLAKE2b("xbhs up\n" key text)` on the way to the store and `"xbhs down\n"` on
the way back, over everything before the line with the seal.

`POST turn`: the session and a number that goes up, then any of the others.

    id <TAB> number
    at <TAB> menu, lobby or playing <TAB> up to 48 letters for friends <TAB> 1 if they can join
    ask, yes, no or drop <TAB> name
    call <TAB> name <TAB> the friend's public key <TAB> box
    heard <TAB> id of a call
    match <TAB> id, 32 hex <TAB> mode <TAB> map <TAB> 1 if won <TAB> seconds <TAB> own slot
    row <TAB> slot, 0 to 7 <TAB> score=12,kills=3
    say <TAB> name <TAB> a message, up to 500 letters
    read <TAB> name <TAB> id of the last message that was shown
    mail
    bye
    seal <TAB> ...

`mail`, once after hello, says that this game can show messages and events; a
game that does not say it never gets `unread`, `note` or `event`. `row` belongs to the `match` before it. When no answer came, send the same
number with the same lines again: it is done once and answered the same. The
answer:

    ok <TAB> number
    done <TAB> ask, yes, no, drop, call or say <TAB> name <TAB> asked, friends, no, gone or sent
    error <TAB> word <TAB> words for the player
    counted <TAB> id <TAB> 1, or 0 when it was in already
    best <TAB> board <TAB> map <TAB> value <TAB> the one before
    won <TAB> id <TAB> title <TAB> what for <TAB> points
    met <TAB> name
    call <TAB> id <TAB> from <TAB> game <TAB> their public key <TAB> box
    asks <TAB> name
    unread <TAB> how many messages were not read yet
    note <TAB> id <TAB> from <TAB> text or voice <TAB> the text (120 letters at most), or the seconds
    event <TAB> id <TAB> title <TAB> minutes until it starts, 0 when it is on <TAB> game
    friend <TAB> name <TAB> 0
    friend <TAB> name <TAB> 1 in this game, 2 in another <TAB> game <TAB> state <TAB> text <TAB> 1 if open <TAB> public key
    more <TAB> how many friends did not fit

Call every 15 seconds, every 30 in a match, or a second after there is
something to say. Somebody is there for 90 seconds after the last one. A
session is forgotten after 10 minutes, or when the store starts again.

What goes wrong before the seal can be checked is one line without a seal:
`error <TAB> word <TAB> message`. `session`: say hello again. `account`: the
console is not linked any more. `slow`, `full`, `server`: later.

### Invites

`box` is for the friend's console alone, the store passes it on: 24 bytes of
nonce, 16 of MAC, then the room's code filled up with zeros to 32 bytes, in
XChaCha20-Poly1305 with the key `BLAKE2b("xbhs call\n" X25519(own, theirs)
sender's public key, receiver's public key)`. It waits five minutes. (The
public keys come from the store, so somebody who took over the store could
read invites. They could not read what is said in a room they have no code
for.)

## What counts

- Numbers beyond `stats` in games.js are refused, and a match of one player.
- A match counts once for each account. When two accounts of a match send the
  same table it is marked as sure: the ✓ on the website. The consoles are the
  players' own, so a table is as honest as they are; the ✓ takes two.
- `logs/matches.log` has every match as it came, with the console's key id.

## Who sees what

- When somebody plays and what: their friends, unless they switch it off.
- Records and achievements: everybody, by account name, unless switched off.
- Blocking is not told to who is blocked.
- `social.json` goes with an account when it is removed.

- Gamerscore goes with records: the same switch hides it.
- A message is for the two friends. Staff with `social.manage` see one only when
  who got it reports it. Messages are not encrypted on the store's disk.

## Messages, events, pictures

- `messages.json`: the newest 300 between two friends. One who empties a
  conversation empties their own side; deleting a message takes it from both.
- `voice/`: a WAV of 16 bits, one channel, 16 kHz, a minute at most, 50 for each
  player, gone after 30 days. The browser makes it; the store takes only the
  samples out and writes the file anew.
- `events.json`: for friends or for everybody, 90 days ahead at most, five at a
  time for each player, gone a week after they are over.
- `award-icons/`: pictures staff put in the place of ours in
  `site/players/icons/<game>/<achievement>.svg`. A new achievement needs one there.
- The page may use the microphone only because nginx says so for `/players/`.

## The website

JSON, for our own pages: `GET games`, `boards/<game>/<board>?map=`,
`players/<name>`, `news`, `me`, `unread`,
`achievements`, `gamerscore`, `events`, `threads`, `threads/<name>?before=`,
`voice/<id>` and `live` (a line for each change, text/event-stream); `POST settings {presence, boards}` and
`friends {name, what: ask | yes | no | drop | block | unblock}`,
`messages {name, text}`, `messages/read | delete | clear | report`,
`voice/<name>` (audio/wav), `events`, `events/answer | cancel`, `staff/...` with the
website's session cookie. The page is `site/players/`.

`ops/install-players.sh` puts all of it on the live store.
