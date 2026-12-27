/** Where a person's own choice between light and dark is kept. Without one, the site follows the device. */
const KEY = 'theme';
const DEVICE_DARK = '(prefers-color-scheme: dark)';

/**
 * Runs in the head, before anything is drawn, so a dark page never flashes light. It also follows the
 * device, and a choice made in another tab. What `data-theme` changes is in globals.css.
 */
export const THEME_SCRIPT = `(function(){
var device=matchMedia('${DEVICE_DARK}');
function set(){
var own=null;
try{own=localStorage.getItem('${KEY}')}catch(e){}
document.documentElement.dataset.theme=own==='dark'||own==='light'?own:device.matches?'dark':'light';
}
set();
device.addEventListener('change',set);
addEventListener('storage',set);
})()`;

export function isDark(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

/** Calls back each time the page turns light or dark. */
export function onThemeChange(changed: () => void): () => void {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => watch.disconnect();
}

export function chooseTheme(dark: boolean): void {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  try {
    // The same as the device: nothing to remember, so the site goes on following it.
    if (dark === window.matchMedia(DEVICE_DARK).matches) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, dark ? 'dark' : 'light');
  } catch {
    // Storage is turned off. The choice lasts until the page is loaded again.
  }
}
