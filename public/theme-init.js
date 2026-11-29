(function () {
  var pref = 'system';
  try {
    pref = localStorage.getItem('nb.theme') || 'system';
  } catch (e) {
    // Storage unavailable: follow the system.
  }
  var dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
