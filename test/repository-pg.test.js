import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createRepository } from '../repository.js';

// Run the production SQL against PostgreSQL in-process using a Neon-shaped adapter.
function adapter(db) {
  const query = (text,params=[]) => {
    const run = async target => (await target.query(text,params)).rows;
    return {run,then:(resolve,reject)=>run(db).then(resolve,reject)};
  };
  return {query,transaction:queries=>db.transaction(async tx=>{
    const results=[]; for (const q of queries) results.push(await q.run(tx)); return results;
  })};
}
test('PostgreSQL schema, ownership, metrics, reports and optimistic updates',async()=>{
  const db=new PGlite();
  try {
    const repo=createRepository({env:{DATABASE_URL:'test'},neonFactory:()=>adapter(db)});
    assert.equal((await repo.health()).mode,'postgresql');
    const project=await repo.put('projects','alice',{id:'p1',name:'Marks',createdAt:'2026-01-01'});
    const run=await repo.put('experiments','alice',{id:'e1',projectId:project.id,name:'A',model:'Linear',
      dataset:'Marks',metrics:{MAE:5},report:'Report',createdAt:'2026-01-01'});
    const read=await repo.get('experiments','alice',run.id);
    assert.deepEqual(read.metrics,{MAE:5}); assert.equal(read.report,'Report');
    assert.equal(await repo.get('experiments','bob',run.id),null);
    assert.deepEqual(await repo.list('projects','bob'),[]);
    await assert.rejects(repo.remove('projects','alice',project.id),{status:409});
    const updated=await repo.put('experiments','alice',{...read,metrics:{MAE:3},report:''},read.version);
    assert.notEqual(updated.version,read.version);
    await assert.rejects(repo.put('experiments','alice',{...read,metrics:{MAE:99}},read.version),{status:409});
    assert.deepEqual((await repo.get('experiments','alice',run.id)).metrics,{MAE:3});
    const cmp=await repo.put('comparisons','alice',{id:'c1',name:'Comparison',report:'Text',createdAt:'2026-01-01'});
    assert.equal((await repo.get('comparisons','alice',cmp.id)).report,'Text');
    assert.equal(await repo.remove('comparisons','bob',cmp.id),false);
    assert.equal(await repo.remove('comparisons','alice',cmp.id),true);
    assert.equal(await repo.remove('experiments','alice',run.id),true);
    assert.equal(await repo.remove('projects','alice',project.id),true);
    assert.equal(await repo.identity('rate',{bucket:'test',start:60}),1);
    assert.equal(await repo.identity('rate',{bucket:'test',start:60}),2);
    assert.equal(await repo.identity('rate',{bucket:'test',start:120}),1);
  } finally { await db.close(); }
});

test('legacy collections block normal access until explicitly migrated',async()=>{
  const db=new PGlite();
  try {
    await db.query('create table experiment_studio_collections(name text primary key, records jsonb not null)');
    await db.query("insert into experiment_studio_collections values('projects','[{\"id\":\"old\"}]')");
    const options={env:{DATABASE_URL:'test'},neonFactory:()=>adapter(db)};
    await assert.rejects(createRepository(options).health(),{status:503});
    assert.equal((await createRepository({...options,allowLegacy:true}).health()).connected,true);
    await db.query("insert into studio_migrations(name) values('legacy-import-v1')");
    assert.equal((await createRepository(options).health()).connected,true);
  } finally { await db.close(); }
});
