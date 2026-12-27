import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../storage.js';

test('PostgreSQL storage initializes once and persists collections', async () => {
  const rows = new Map();
  let creates = 0;
  const neonFactory = () => async (parts,...values) => {
    const statement = parts.join('?').trim().toLowerCase();
    if (statement.startsWith('create table')) { creates++; return []; }
    if (statement.startsWith('select')) return rows.has(values[0]) ? [{records:rows.get(values[0])}] : [];
    if (statement.startsWith('insert')) { rows.set(values[0],JSON.parse(values[1])); return []; }
    throw new Error('Unexpected statement');
  };
  const store = createStore('',{VERCEL:'1',DATABASE_URL:'example',SUPABASE_URL:'unused',SUPABASE_SECRET_KEY:'unused'},{neonFactory});
  assert.equal(store.configured,true);
  assert.deepEqual(await store.read('projects'),[]);
  await store.write('projects',[{id:'one',name:'Demo'}]);
  assert.deepEqual(await store.read('projects'),[{id:'one',name:'Demo'}]);
  assert.equal(creates,1);
});

test('PostgreSQL failure returns a storage-unavailable error', async () => {
  const store = createStore('',{VERCEL:'1',DATABASE_URL:'example'},{neonFactory:() => async () => { throw new Error('unavailable'); }});
  await assert.rejects(store.read('projects'), {message:'PostgreSQL storage is unavailable.',status:503});
});
