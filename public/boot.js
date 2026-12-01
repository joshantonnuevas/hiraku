// Runs before the page paints: apply the saved theme and language (kept out of index.html so the CSP needs no inline scripts).
try { const t = localStorage.getItem('hiraku-theme'); if (t) document.documentElement.dataset.theme = t; } catch {}
try { const l = localStorage.getItem('hiraku-lang'); document.documentElement.lang = l || (/^ja\b/i.test(navigator.language || '') ? 'ja' : 'en'); } catch {}
try {
  const p = localStorage.getItem('hiraku-palette'), meta = { shu: '#c8102e', ai: '#1f3a5f', matcha: '#55721a', classic: '#bf3a22' };
  if (meta[p]) { document.documentElement.dataset.palette = p; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', meta[p]); }
} catch {}
