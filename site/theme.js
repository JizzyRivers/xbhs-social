// The look of every page: retrowave, light, dark, Xbox green or Proteus. Loaded in the
// head, before anything is drawn, so a page never shows in the wrong one first.
(() => {
  const LOOKS = { retrowave: 'Retrowave', light: 'Light', dark: 'Dark', xbox: 'Xbox green', proteus: 'Proteus' }, root = document.documentElement;
  const saved = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
  const put = look => {
    root.dataset.theme = Object.hasOwn(LOOKS, look ?? '') ? look : 'retrowave';
    root.classList.toggle('calm', ['light', 'dark', 'proteus'].includes(root.dataset.theme));
    if (root.dataset.theme === 'proteus' && !document.getElementById('clay-fonts')) {                  // (only who picked it loads its letters)
      const fonts = Object.assign(document.createElement('link'), { id: 'clay-fonts', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;800&family=Rakkas&display=swap' });
      document.head.append(fonts);
    }
    document.querySelectorAll('.look select').forEach(s => { s.value = root.dataset.theme; });
  };
  put(saved());
  addEventListener('storage', e => { if (e.key === 'theme') put(e.newValue); });    // (the other tabs follow)
  document.addEventListener('DOMContentLoaded', () => {
    const box = document.createElement('label'), pick = document.createElement('select');
    box.className = 'look';
    const word = document.createElement('span');
    word.textContent = 'THEME ';
    pick.setAttribute('aria-label', 'Theme');
    box.append(word, pick);
    for (const [key, name] of Object.entries(LOOKS)) pick.add(new Option(name, key));
    pick.onchange = () => { try { localStorage.setItem('theme', pick.value); } catch { /* then for this page only */ } put(pick.value); };
    const header = document.querySelector('header');
    (header ?? document.body).append(box);
    if (!header) box.classList.add('corner');
    put(saved() ?? root.dataset.theme);
  });
})();
