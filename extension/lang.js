// the app's language, in the extension: the texts come from the app and are kept in storage (i18n.js is a copy of public/i18n.js,
// made by npm run i18n: an extension may not load code from outside)
import './i18n.js';

let tr = (s) => s;
const use = ({ lang, dict }) => { tr = dict && lang !== 'th' ? self.I18N.make(dict) : (s) => s; };
export const T = (s) => tr(s);
export const langReady = chrome.storage.local.get(['lang', 'dict']).then(use, () => {});
// true = the language changed
export async function syncLang(app, s) {
  const lang = s.lang || 'th';
  const was = await chrome.storage.local.get(['lang', 'langAt']);
  if ((was.lang || 'th') === lang && (was.langAt || 0) === (s.langAt || 0)) return false;
  let dict = null;
  const get = async (l) => (await fetch(`${app}/i18n/${l}.json`)).json();
  if (lang !== 'th') { try { dict = self.I18N.pairs(await get('th'), await get(lang)); } catch { return false; } }   // { Thai text: translation }
  await chrome.storage.local.set({ lang, langAt: s.langAt || 0, dict });
  use({ lang, dict });
  return true;
}
export async function usePage({ follow = false } = {}) {
  const { lang, dict } = await chrome.storage.local.get(['lang', 'dict']);
  self.I18N_LANG = lang; self.I18N_DICT = dict;
  self.I18N.boot(self);
  // the language changed in the app while this page is open (the popup asks the app on opening): show it in the new one
  // (the popup only: the right-click window would lose what you typed)
  // (a page translated once can't be turned into a third language, so it loads again)
  if (follow) chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.lang && (c.lang.newValue || 'th') !== (lang || 'th')) location.reload(); });
}
