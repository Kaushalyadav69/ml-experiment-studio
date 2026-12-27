import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../storage.js';

test('Supabase store reads and writes collections', async () => {
  const original = globalThis.fetch;
  const rows = new Map();
  globalThis.fetch = async (url, options) => {
    assert.match(url, /\/rest\/v1\/experiment_studio_collections/);
    assert.equal(options.headers.apikey, 'example-key');
    if (options.method === 'POST') {
      const row = JSON.parse(options.body);
      rows.set(row.name,row.records);
      return new Response(null,{status:201});
    }
    const name = new URL(url).searchParams.get('name').slice(3);
    return Response.json(rows.has(name) ? [{records:rows.get(name)}] : []);
  };
  try {
    const store = createStore('',{VERCEL:'1',SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'example-key'});
    assert.equal(store.configured,true);
    assert.deepEqual(await store.read('projects'),[]);
    await store.write('projects',[{id:'one',name:'Demo'}]);
    assert.deepEqual(await store.read('projects'),[{id:'one',name:'Demo'}]);
  } finally { globalThis.fetch = original; }
});
