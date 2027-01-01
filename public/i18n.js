import { en } from './en.js';

// German is written in the pages and scripts; English is looked up by the German text.
const storageKey = 'sprache';
const languages = ['de', 'en'];
const attributes = ['aria-label', 'title', 'placeholder'];
// Time zones of the German-speaking region; the device reports them, nobody is asked.
const germanZones = /^Europe\/(Vienna|Berlin|Busingen|Zurich|Vaduz|Luxembourg)$/;
// What each translated node says in German, so that it can change language at any time.
const sources = new WeakMap();
let language = preferred();

function preferred() {
  try {
    const saved = localStorage.getItem(storageKey);
    if (languages.includes(saved)) return saved;
  } catch { /* Without storage, the region decides. */ }
  // German is the standard. English only for a known region elsewhere, unless the browser prefers German.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const elsewhere = /^[A-Z]\w+\/\w/.test(zone) && !zone.startsWith('Etc/') && !germanZones.test(zone);
  return elsewhere && !/^de\b/i.test(navigator.language) ? 'en' : 'de';
}
function translate(source, values = {}) {
  if (typeof source === 'function') return source();
  const text = language === 'en' && Object.hasOwn(en, source) ? en[source] : source;
  return text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}
function remember(node, slot, source, values) {
  if (!sources.has(node)) sources.set(node, new Map());
  sources.get(node).set(slot, { source, values });
}
function render(node) {
  for (const [slot, { source, values }] of sources.get(node) || []) {
    const text = translate(source, values);
    if (slot !== 'text') node.setAttribute(slot, text);
    else if (node.textContent !== text) node.textContent = text;
  }
}
function walk(root, visit) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.currentNode; node; node = walker.nextNode()) visit(node);
}

export const currentLanguage = () => language;
export const dateLocale = () => language === 'en' ? 'en-GB' : 'de-AT';
export const formatNumber = number => number.toLocaleString(language);

/** Shows a German text, or the result of a function, in the current language. Never use this for messages people write. */
export function setText(element, source, values) {
  for (const child of element.childNodes) sources.delete(child);
  remember(element, 'text', source, values);
  render(element);
}
/** For messages people write: shown as they are, and left alone when the language changes. */
export function setPlainText(element, text) {
  sources.get(element)?.delete('text');
  element.textContent = text;
}
export function setLabel(element, attribute, source, values) {
  remember(element, attribute, source, values);
  render(element);
}
export function removeLabel(element, attribute) {
  sources.get(element)?.delete(attribute);
  element.removeAttribute(attribute);
}
/** Registers the German text already present in the markup and translates it. */
export function localize(root) {
  walk(root, node => {
    if (node.nodeType === Node.TEXT_NODE) {
      const [, before, text, after] = /^(\s*)([^]*?)(\s*)$/.exec(node.data);
      const source = text.replace(/\s+/g, ' ');
      if (Object.hasOwn(en, source)) remember(node, 'text', () => {
        const shown = translate(source);
        // A sentence may end earlier in English; then no space belongs before its full stop.
        return (/^[.,]/.test(shown) ? '' : before) + shown + after;
      });
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      for (const attribute of attributes) {
        const source = node.getAttribute(attribute);
        if (source && Object.hasOwn(en, source)) remember(node, attribute, source);
      }
    }
    render(node);
  });
}

const buttons = document.querySelectorAll('[data-language]');
function showLanguage() {
  document.documentElement.lang = language;
  for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.language === language));
}
for (const button of buttons) button.addEventListener('click', () => {
  language = button.dataset.language;
  // Only an explicit choice is stored, and nothing but the choice.
  try { localStorage.setItem(storageKey, language); } catch { /* The choice then lasts until the page closes. */ }
  showLanguage();
  walk(document, render);
  document.dispatchEvent(new Event('languagechanged'));
});
showLanguage();
localize(document);
