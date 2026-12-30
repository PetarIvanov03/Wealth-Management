// Before the first picture, so that nothing is drawn in the other theme first. A file of its own, because the
// Content-Security-Policy allows no inline scripts. The rest of the look is set by src/ui/preferences.tsx.
(function () {
  var theme = null;
  try {
    theme = localStorage.getItem('wm.theme');
  } catch (e) {
    /* storage unavailable: follow the device */
  }
  if (theme !== 'dark' && theme !== 'light') theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
})();
