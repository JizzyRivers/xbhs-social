// The social part of xboxhomebrew.store on its own: accounts, linking, friends,
// presence, invites, records, achievements, messages, events and shared
// TimeSplitters maps. The live store runs the same files with its app catalogue
// around them; this file is the only one that is different.
//
//   PORT=5000 LISTEN=127.0.0.1 STORE_DIR=./data npm start
import express from 'express';
import session from 'express-session';
import { randomBytes } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { AccountService } from './services/AccountService.js';
import { FileSessionStore } from './services/FileSessionStore.js';
import { LinkService } from './services/LinkService.js';
import { MailService } from './services/MailService.js';
import { SocialService } from './services/SocialService.js';
import { MessageService } from './services/MessageService.js';
import { EventService } from './services/EventService.js';
import { FaceService } from './services/FaceService.js';
import { GameSheets } from './services/GameSheets.js';
import { IconService } from './services/IconService.js';
import { RewardsService } from './services/RewardsService.js';
import { TsfpService } from './services/TsfpService.js';
import { AdminAuth } from './middleware/adminAuth.js';
import accountRouter from './controllers/AccountController.js';
import linkRouter from './controllers/LinkController.js';
import socialRouter from './controllers/SocialController.js';
import tsfpRouter from './controllers/TsfpController.js';
import { validate } from './tsfp/validator.js';

const here = dirname(fileURLToPath(import.meta.url)), data = resolve(process.env.STORE_DIR ?? join(here, '../data'));
mkdirSync(join(data, 'logs'), { recursive: true });

const secretPath = join(data, '.session-secret');
if (!existsSync(secretPath)) writeFileSync(secretPath, randomBytes(32).toString('hex'), { mode: 0o600 });

const app = express();
// one proxy on the same machine may say who is asking; nobody else is believed
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // anybody may read the open calls from a page of their own. Cookies never go
  // along with that: there is no Allow-Credentials
  if (/^\/api\/(social|tsfp)\//.test(req.path)) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'X-Total');
  }
  next();
});
const sessions = new FileSessionStore(join(data, 'sessions.json'));
app.use(session({
  name: 'store.sid', store: sessions, secret: readFileSync(secretPath, 'utf8').trim(), resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'strict', secure: 'auto', maxAge: 8 * 60 * 60 * 1000 },
}));

const accounts = new AccountService(data);
const auth = new AdminAuth({ accounts, sessions, ipService: { addBan() {} } });
const tsfp = new TsfpService(data, validate), links = new LinkService(data, accounts), mail = new MailService(data);
// games you are making: put their harbor.json in data/games/ and start again
const sheets = new GameSheets(data);
for (const id of Object.keys(sheets.kept)) console.log(`on Harbor here: ${id}`);
const social = new SocialService(data, accounts);
social.messages = new MessageService(data, social);
social.events = new EventService(data, social);
social.rewards = new RewardsService(data, social);
social.faces = new FaceService();
social.faces.load().catch(e => console.error('[social] no pictures for the games:', e.message));
accounts.onRemove = id => { social.forget(id); social.messages.forget(id); social.events.forget(id); social.rewards.forget(id); };
for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => { social.flush(); social.messages.flush(); social.rewards.flush(); process.exit(0); });

app.use('/api/account', express.json(), accountRouter(accounts, auth, tsfp, links, mail));
app.use('/api/link/v1', linkRouter(links));
app.use('/api/tsfp/v1', tsfpRouter(tsfp, accounts, null));
app.use('/api/social/v1', express.json(), socialRouter(social, auth, new IconService(data), accounts));
app.use(express.static(join(here, '../site')));
app.get('/', (_req, res) => res.redirect('/players/'));

const port = Number(process.env.PORT ?? 5000), host = process.env.LISTEN ?? '127.0.0.1';
app.listen(port, host, () => console.log(`http://${host}:${port}   data in ${data}`));
