// Mail to members: confirming an address, a lost password, what became of
// something they sent in. It goes to the mail server on this machine, which
// signs it and passes it on (ops/install-mail.sh). It never holds up the store.
//
// Off until somebody turns it on in /admin; mail.json in the store folder.
// Addresses and links are not written to the log.

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import nodemailer from 'nodemailer';
import { AccountError, writeJson } from './AccountService.js';
import { Limiter } from './Limiter.js';

const SITE = 'https://xboxhomebrew.store';
const FROM = { name: 'Xbox Homebrew Store', address: 'noreply@xboxhomebrew.store' };
const PER_DAY = 300;       // more than this is somebody playing with us
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** one address, and nothing that could be more than one */
export function checkEmail(input) {
  const s = String(input ?? '').trim();
  if (s.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/.test(s)) {
    throw new AccountError('That does not look like an email address');
  }
  return s;
}

export class MailService {
  constructor(contentRoot) {
    this.path = join(contentRoot, 'mail.json');
    this.data = { on: false, needed: true };
    try { if (existsSync(this.path)) Object.assign(this.data, JSON.parse(readFileSync(this.path, 'utf8'))); }
    catch (e) { console.error('[mail] settings:', e.message); }
    this.day = new Limiter(PER_DAY, 24 * 60 * 60 * 1000);
    this.last = null;      // how the last one went, for the panel
    this.queue = Promise.resolve();
    this.out = nodemailer.createTransport({
      host: process.env.MAIL_HOST ?? '127.0.0.1', port: Number(process.env.MAIL_PORT ?? 25), secure: false, ignoreTLS: true,
      name: 'xboxhomebrew.store', connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
      disableFileAccess: true, disableUrlAccess: true,
    });
  }

  get on() { return !!this.data.on; }
  /** do new accounts have to give an address? */
  get needed() { return this.on && !!this.data.needed; }
  view() { return { on: this.on, needed: !!this.data.needed, from: FROM.address, last: this.last }; }
  save({ on, needed }) {
    const next = { on: !!(on ?? this.data.on), needed: !!(needed ?? this.data.needed) };
    writeJson(this.path, next);
    this.data = next;
    return this.view();
  }

  message(to, { subject, lines, button, link, after = [] }) {
    const why = 'Nobody reads answers to this address.';
    const p = s => `<p style="margin:0 0 16px;white-space:pre-line">${esc(s)}</p>`;
    return {
      from: FROM, to: { name: '', address: to }, subject,
      headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
      text: [...lines, ...(link ? [`${button}:\n${link}`] : []), ...after, `-- \nxboxhomebrew.store\n${why}`].join('\n\n') + '\n',
      html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:520px">
${lines.map(p).join('\n')}
${link ? `<p style="margin:0 0 16px"><a href="${esc(link)}" style="display:inline-block;background:#140030;color:#00f7ff;padding:12px 20px;text-decoration:none;font-weight:bold">${esc(button)}</a></p>
<p style="margin:0 0 16px;font-size:12px;color:#666;word-break:break-all">Or open this address:<br>${esc(link)}</p>` : ''}
${after.map(p).join('\n')}
<p style="margin:24px 0 0;font-size:12px;color:#666">xboxhomebrew.store<br>${why}</p>
</div>`,
    };
  }

  async deliver(message) {
    try {
      const r = await this.out.sendMail(message);
      this.last = { ok: true, at: new Date().toISOString() };
      return r;
    } catch (e) {
      // (what the server says can have the address in it)
      const why = `the mail server ${e.responseCode ? `said no (${e.responseCode})` : 'did not answer'}`;
      this.last = { ok: false, at: new Date().toISOString(), why };
      console.error('[mail]', why);
      throw new AccountError(`Not sent: ${why}`, 502);
    }
  }
  send(to, what) {
    if (!this.on || !to) return;
    if (!this.day.take('all')) { console.error('[mail] too many today, one left out'); return; }
    this.queue = this.queue.then(() => this.deliver(this.message(to, what))).catch(() => {});
  }

  // ── What there is to say ───────────────────────────────────────────────────
  // The part after # is not sent to any server, so it is in no log.
  test(to) {
    if (!this.day.take('all')) throw new AccountError('Too much mail today', 429);
    return this.deliver(this.message(checkEmail(to), { subject: 'Hello from the store', lines: ['This is a test. If you can read it, the store can send mail.'] }));
  }
  confirm(to, user, token) {
    this.send(to, {
      subject: 'Confirm your email address',
      lines: [`Hi ${user.displayName},`, 'Is this your address? Then confirm it, and we can send you a new password if you ever lose yours.'],
      button: 'Confirm it', link: `${SITE}/account/#confirm=${token}`,
      after: ['The link works for 2 days. Not you? Somebody typed your address by mistake: ignore this and you will not hear from us again.'],
    });
  }
  reset(user, token) {
    this.send(user.email, {
      subject: 'A new password',
      lines: [`Hi ${user.displayName},`, 'Somebody asked for a new password for your account. If it was you, choose one here:'],
      button: 'Choose a new password', link: `${SITE}/account/#reset=${token}`,
      after: ['The link works once, for 1 hour. Not you? Ignore this: your password stays as it is.'],
    });
  }
  passwordChanged(user) {
    this.send(user.email, {
      subject: 'Your password was changed',
      lines: [`Hi ${user.displayName},`, 'The password of your account was just changed, and your other devices are signed out.', 'Not you? Get your account back with a new password:'],
      button: 'Choose a new password', link: `${SITE}/account/#forgot`,
    });
  }
  addressChanged(old, user) {
    this.send(old, {
      subject: 'Your email address was changed',
      lines: [`Hi ${user.displayName},`, 'This address does not belong to your account any more, so this is the last mail to it.', 'Not you? Tell us on Discord, the link is at the bottom of the site.'],
    });
  }
  approved(user, { name, version, id, hidden }) {
    this.send(user?.disabled ? null : user?.email, {
      subject: `${name} ${version} is approved`,
      lines: [`Hi ${user?.displayName},`, `${name} ${version} was looked at and approved. ${hidden ? 'It is not shown in the store yet.' : 'It is in the store now.'} Thanks for sending it in!`],
      ...(!hidden && { button: 'See it in the store', link: `${SITE}/browse/?app=${id}` }),
    });
  }
  rejected(user, { name, version, reason }) {
    this.send(user?.disabled ? null : user?.email, {
      subject: `${name} ${version} is not in the store yet`,
      lines: [`Hi ${user?.displayName},`, `${name} ${version} was looked at, and something has to change first:`, reason, 'You can send it in again when that is done.'],
      button: 'Send it in again', link: `${SITE}/submit/`,
    });
  }
}
