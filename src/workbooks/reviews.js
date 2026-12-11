import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { requireAccount } from './accounts.js';

export function installReviews(app, companyDir, writeGuard) {
  function access(res, work) {
    const dir = companyDir(res);
    mkdirSync(dir,{recursive:true});
    const db = new DatabaseSync(join(dir,'reviews.sqlite3'));
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS history (
        version INTEGER PRIMARY KEY, book TEXT NOT NULL, item TEXT NOT NULL, status TEXT NOT NULL,
        note TEXT NOT NULL, author TEXT NOT NULL, updated TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS history_case ON history(book,item,version)`);
      work(db,res.locals.source.id);
    } finally { db.close(); }
  }
  app.get('/api/reviews',requireAccount,(_req,res) => access(res,(db,book) => {
    const rows = db.prepare('SELECT item,status,note,author,updated,MAX(version) AS version FROM history WHERE book=? GROUP BY item').all(book);
    res.json(Object.fromEntries(rows.map(row=>[row.item,row])));
  }));
  app.get('/api/reviews/:item/history',requireAccount,(req,res) => access(res,(db,book) => {
    res.json(db.prepare('SELECT status,note,author,updated,version FROM history WHERE book=? AND item=? ORDER BY version DESC').all(book,req.params.item));
  }));
  app.put('/api/reviews/:item',requireAccount,writeGuard,express.json({limit:'16kb'}),(req,res) => {
    const {status,note,version} = req.body || {};
    if (!/^[a-z-]+:.{1,180}$/.test(req.params.item) || !['Open','In review','Resolved'].includes(status) ||
        typeof note!=='string' || note.length>2000 || !Number.isSafeInteger(version))
      return res.status(400).json({error:'Invalid review.'});
    access(res,(db,book) => {
      const item=req.params.item, author=res.locals.account.user, updated=new Date().toISOString();
      const result=db.prepare(`INSERT INTO history(book,item,status,note,author,updated)
        SELECT ?,?,?,?,?,? WHERE ?=COALESCE((SELECT MAX(version) FROM history WHERE book=? AND item=?),0)`)
        .run(book,item,status,note,author,updated,version,book,item);
      if (!result.changes) return res.status(409).json({error:'Another reviewer saved a change. Reload before editing.'});
      res.json({status,note,author,updated,version:Number(result.lastInsertRowid)});
    });
  });
}
