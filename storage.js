import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';

export function createStore(dataDir, env = process.env) {
  const remote = Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
  const hosted = Boolean(env.VERCEL);
  if (!remote && !hosted) mkdirSync(dataDir, {recursive:true});
  async function command(args) {
    try {
      const response = await fetch(env.UPSTASH_REDIS_REST_URL, {
        method:'POST',
        headers:{Authorization:'Bearer ' + env.UPSTASH_REDIS_REST_TOKEN, 'Content-Type':'application/json'},
        body:JSON.stringify(args), signal:AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (result.error) throw new Error();
      return result.result;
    } catch {
      const error = new Error('Hosted storage is unavailable. Check the storage configuration.');
      error.status = 503;
      throw error;
    }
  }
  function requireStorage() {
    if (hosted && !remote) {
      const error = new Error('Hosted storage is not configured.');
      error.status = 503;
      throw error;
    }
  }
  return {
    async read(name) {
      requireStorage();
      if (remote) {
        const value = await command(['GET','experiment-studio:' + name]);
        return value ? JSON.parse(value) : [];
      }
      const file = path.join(dataDir, name + '.json');
      return existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : [];
    },
    async write(name, records) {
      requireStorage();
      const value = JSON.stringify(records,null,2);
      if (remote) { await command(['SET','experiment-studio:' + name,value]); return; }
      const file = path.join(dataDir, name + '.json');
      writeFileSync(file + '.tmp',value);
      renameSync(file + '.tmp',file);
    },
    configured: !hosted || remote
  };
}
