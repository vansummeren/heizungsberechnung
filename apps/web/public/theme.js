// Applies the theme chosen in the app before the first paint (no flash of the wrong
// theme). A separate file because the Content-Security-Policy forbids inline scripts.
try {
  var t = localStorage.getItem('hb.theme');
  if (t === 'light' || t === 'dark' || t === 'christmas') document.documentElement.dataset.theme = t;
} catch (e) {}
