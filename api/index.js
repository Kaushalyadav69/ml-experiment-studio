import { handleRequest } from '../server.js';

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('route');
  const page = url.searchParams.get('page');
  url.searchParams.delete('route');
  url.searchParams.delete('page');
  if (route !== null || page !== null) {
    const pathname = page !== null ? '/' + page.replace(/^\/+/, '') : '/api/' + route.replace(/^\/+/, '');
    req.url = pathname + (url.searchParams.size ? '?' + url.searchParams.toString() : '');
  }
  return handleRequest(req, res);
}
