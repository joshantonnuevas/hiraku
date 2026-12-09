// Runs before the page paints: apply the saved theme and language (kept out of index.html so the CSP needs no inline scripts).
try { const t = localStorage.getItem('hiraku-theme'); if (t) document.documentElement.dataset.theme = t; } catch {}
try { const l = localStorage.getItem('hiraku-lang'); document.documentElement.lang = l || (/^ja\b/i.test(navigator.language || '') ? 'ja' : 'en'); } catch {}
try {
  // Classic (orange) is the default color theme; "sakura" is the plain stylesheet, so it needs no attribute.
  const meta = { sakura: '#7d2e46', shu: '#c8102e', ai: '#1f3a5f', matcha: '#55721a', classic: '#bf3a22' };
  let p = localStorage.getItem('hiraku-palette'); if (!meta[p]) p = 'classic';
  if (p !== 'sakura') document.documentElement.dataset.palette = p;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', meta[p]);
} catch {}
