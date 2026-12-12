import crypto from 'node:crypto';

function safeCountryCode(value) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim().toUpperCase().slice(0, 8);
  return /^[A-Z]{2,3}$/.test(trimmed) ? trimmed : null;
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

  // Hash IP with salt so raw IP addresses are never stored in the database.
  // Only country code (ISO 3166-1) is recorded — never city, region, coordinates, or URL path.
  const salt = process.env.VISITOR_HASH_SALT || supabaseUrl;
  const visitorHash = crypto
    .createHash('sha256')
    .update(`${salt}:${rawIp}`)
    .digest('hex');

  const country = safeCountryCode(req.headers['x-vercel-ip-country']);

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
        country
      })
    });

    if (!response.ok) {
      return res.status(200).json({ ok: false, status: response.status });
    }

    return res.status(200).json({ ok: true });
  } catch {
    return res.status(200).json({ ok: false, skipped: 'network_error' });
  }
}
