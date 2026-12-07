const recentByIp = new Map();

function respond(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).json(body);
}

function allowedRate(ip) {
  const now = Date.now();
  const recent = (recentByIp.get(ip) || []).filter(time => now - time < 60 * 60 * 1000);
  if (recent.length >= 10) return false;
  recent.push(now);
  recentByIp.set(ip, recent);
  return true;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return respond(res, 405, { error: 'method_not_allowed' });
  }
  const siteOrigin = process.env.SITE_ORIGIN;
  if (!siteOrigin || req.headers.origin !== siteOrigin) return respond(res, 403, { error: 'origin_not_allowed' });
  const ip = String(req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  if (!allowedRate(ip)) return respond(res, 429, { error: 'rate_limited' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (body.consent !== true) return respond(res, 400, { error: 'consent_required' });
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const className = typeof body.className === 'string' ? body.className.trim() : '';
  if (!name && !className) return respond(res, 400, { error: 'empty_profile' });
  if ([...name].length > 40 || /[\p{C}\r\n]/u.test(name)) return respond(res, 400, { error: 'invalid_name' });
  if (className && !/^י[1-8]$/.test(className)) return respond(res, 400, { error: 'invalid_class' });

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return respond(res, 503, { error: 'notification_not_configured' });
  const message = [
    'פרטי משתמש/ת באתר הכנה למבחן באזרחות',
    `שם/כינוי: ${name || 'לא נמסר'}`,
    `כיתה: ${className || 'לא נבחרה'}`,
  ].join('\n');

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: message }),
    });
    if (!response.ok) return respond(res, 502, { error: 'notification_failed' });
    return respond(res, 200, { ok: true });
  } catch {
    return respond(res, 502, { error: 'notification_failed' });
  }
};
