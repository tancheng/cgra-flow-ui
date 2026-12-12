import crypto from 'node:crypto';

function safeDecode(value, maxLen) {
  if (!value || typeof value !== 'string') return null;
  try {
    return decodeURIComponent(value).trim().slice(0, maxLen) || null;
  } catch {
    return value.trim().slice(0, maxLen) || null;
  }
}

function parseCoord(value, min, max) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 100) / 100;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    '';

  if (!supabaseUrl || !supabaseKey) {
    return res.status(200).json({ ok: false, skipped: 'missing_supabase_env' });
  }

  const forwarded = req.headers['x-forwarded-for'];
  const rawIp =
    (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
    req.headers['x-real-ip'] ||
    req.socket?.remoteAddress ||
    'unknown';

  // Hash IP with salt so raw IP addresses are never stored in the database
  const salt = process.env.VISITOR_HASH_SALT || supabaseUrl;
  const visitorHash = crypto
    .createHash('sha256')
    .update(`${salt}:${rawIp}`)
    .digest('hex');

  const country = safeDecode(req.headers['x-vercel-ip-country'], 8);
  const region = safeDecode(req.headers['x-vercel-ip-country-region'], 64);
  const city = safeDecode(req.headers['x-vercel-ip-city'], 128);
  const latitude = parseCoord(req.headers['x-vercel-ip-latitude'], -90, 90);
  const longitude = parseCoord(req.headers['x-vercel-ip-longitude'], -180, 180);

  let bodyPath = '/';
  try {
    const parsedBody = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (typeof parsedBody.path === 'string' && parsedBody.path.startsWith('/')) {
      bodyPath = parsedBody.path.slice(0, 256);
    }
  } catch {
    // Keep default '/'
  }

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/site_visits`, {
      method: 'POST',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({
        visitor_hash: visitorHash,
        country,
        region,
        city,
        latitude,
        longitude,
        path: bodyPath
      })
    });

    if (!response.ok) {
      return res.status(200).json({ ok: false, status: response.status });
    }

    return res.status(200).json({ ok: true, country, city });
  } catch {
    return res.status(200).json({ ok: false, skipped: 'network_error' });
  }
}
