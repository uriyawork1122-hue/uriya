const { createHash } = require('node:crypto');

const BOARD_KEY = 'civics:leaderboard';
const MAX_QUESTIONS = 20;

function respond(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(body);
}

async function redis(commands) {
  const base = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!base || !token) throw new Error('storage_not_configured');
  const response = await fetch(base.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!response.ok) throw new Error('storage_unavailable');
  const result = await response.json();
  if (!Array.isArray(result) || result.some(item => item.error)) throw new Error('storage_unavailable');
  return result;
}

async function rateLimit(req) {
  const ip = String(req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  const key = createHash('sha256').update(ip).digest('hex').slice(0, 24);
  const script = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n";
  const [result] = await redis([['EVAL', script, '1', `civics:rate:${key}`, '60']]);
  return Number(result.result) <= 40;
}

module.exports = async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const [ranked] = await redis([['ZREVRANGE', BOARD_KEY, '0', '9']]);
      const ids = Array.isArray(ranked.result) ? ranked.result : [];
      if (!ids.length) return respond(res, 200, []);
      const profiles = await redis(ids.map(id => ['GET', `civics:player:${id}`]));
      const rows = profiles.map(row => {
        try {
          const value = JSON.parse(row.result);
          return { name: value.name, solved: value.solved };
        } catch { return null; }
      }).filter(row => row && typeof row.name === 'string');
      return respond(res, 200, rows);
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return respond(res, 405, { error: 'method_not_allowed' });
    }
    if (!process.env.SITE_ORIGIN || req.headers.origin !== process.env.SITE_ORIGIN) {
      return respond(res, 403, { error: 'origin_not_allowed' });
    }
    if (!(await rateLimit(req))) return respond(res, 429, { error: 'rate_limited' });

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const id = typeof body.id === 'string' ? body.id : '';
    if (!/^[a-f0-9-]{36}$/i.test(id)) return respond(res, 400, { error: 'invalid_profile' });

    const playerKey = `civics:player:${id}`;
    if (body.removeProfile === true) {
      await redis([['DEL', playerKey], ['ZREM', BOARD_KEY, id]]);
      return respond(res, 200, { ok: true, removed: true });
    }
    if (body.consent !== true) return respond(res, 400, { error: 'consent_required' });

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const className = typeof body.className === 'string' ? body.className.trim() : '';
    const solved = Number(body.solved);
    if (!name || [...name].length > 40 || /[\p{C}\r\n]/u.test(name)) return respond(res, 400, { error: 'invalid_name' });
    if (className && !/^י[1-8]$/.test(className)) return respond(res, 400, { error: 'invalid_class' });
    if (!Number.isInteger(solved) || solved < 0 || solved > MAX_QUESTIONS) return respond(res, 400, { error: 'invalid_score' });

    const profile = JSON.stringify({ name, className, solved });
    if (solved === 0) {
      await redis([['SET', playerKey, profile], ['ZREM', BOARD_KEY, id]]);
    } else {
      await redis([['SET', playerKey, profile], ['ZADD', BOARD_KEY, String(solved), id]]);
    }
    return respond(res, 200, { ok: true });
  } catch {
    return respond(res, 503, { error: 'service_unavailable' });
  }
};
