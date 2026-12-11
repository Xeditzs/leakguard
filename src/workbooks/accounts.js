import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest();
const cookieName = 'lg_access';

export function installAccounts(app, accounts, writeGuard, maxUploadMB) {
  if (!Array.isArray(accounts) || accounts.some(a => !a.user || !a.company ||
      typeof a.user !== 'string' || typeof a.company !== 'string' ||
      !/^[a-f0-9]{64}$/.test(a.keyHash)) ||
      new Set(accounts.map(a => a.keyHash)).size !== accounts.length)
    throw Error('Invalid LEAKGUARD_ACCOUNTS configuration.');
  function identify(key) {
    if (!/^[a-f0-9]{64}$/.test(key || '')) return null;
    const hash = digest(key);
    return accounts.find(a => timingSafeEqual(hash, Buffer.from(a.keyHash,'hex')));
  }
  app.use('/api', (req,res,next) => {
    const key = (req.headers.cookie || '').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    const account = identify(key);
    if (account) {
      res.locals.account = {user:account.user, company:account.company};
      res.locals.tenant = digest(account.company).toString('hex');
    }
    next();
  });
  app.get('/api/session', (_req,res) => res.json({account:res.locals.account || null, maxUploadMB}));
  const options = {httpOnly:true, sameSite:'strict', secure:process.env.NODE_ENV==='production', path:'/'};
  app.post('/api/login', writeGuard, express.json({limit:'1kb'}), (req,res) => {
    const key = req.body?.key;
    if (typeof key !== 'string' || !identify(key)) return res.status(401).json({error:'Invalid workspace key.'});
    res.cookie(cookieName,key,options).sendStatus(204);
  });
  app.post('/api/logout', writeGuard, (_req,res) => res.clearCookie(cookieName,options).sendStatus(204));
}

export function requireAccount(_req,res,next) {
  if (!res.locals.account) return res.status(401).json({error:'Sign in to your company workspace.'});
  next();
}
