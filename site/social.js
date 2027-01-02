// How many messages and friend requests wait, next to PLAYERS in the menu of every page.
(() => {
  const link = document.querySelector('header nav a[href="/players/"]');
  if (!link) return;
  const dot = document.createElement('b');
  dot.style.cssText = 'display:none;margin-left:6px;padding:1px 6px;border-radius:9px;background:var(--magenta);color:var(--on);font-size:.6rem;letter-spacing:0;text-shadow:none';
  link.append(dot);
  window.showWaiting = n => {
    dot.style.display = n ? 'inline-block' : 'none';
    dot.textContent = n > 99 ? '99+' : n;
    dot.setAttribute('aria-label', `${n} waiting`);
  };
  fetch('/api/social/v1/unread').then(r => r.json()).then(d => showWaiting(d.count ?? 0)).catch(() => {});
})();
