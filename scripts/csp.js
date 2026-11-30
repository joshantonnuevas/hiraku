// Content-Security-Policy for the site. Only our own files, the pinned Supabase client from jsdelivr,
// Google Fonts and the project's own Supabase URL are allowed to load or be contacted.
'use strict';
function cspFor(supabaseUrl) {
  let api = '', ws = '';
  try { const u = new URL(supabaseUrl); if (u.protocol === 'https:') { api = u.origin; ws = `wss://${u.host}`; } } catch {}
  return [
    "default-src 'self'",
    "script-src 'self' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${api}`.trim(),
    `connect-src 'self' https://cdn.jsdelivr.net ${api} ${ws}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}
module.exports = { cspFor };
