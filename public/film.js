import { currentLanguage } from './i18n.js';

/** An explainer video behind its start image. Nothing loads before show() is called.
    With `from`, the seconds per language, every opening starts at that point instead of the beginning. */
export function createFilm(root, { from } = {}) {
  const video = root.querySelector('video');
  const play = root.querySelector('.film-play');
  const rest = () => { video.controls = false; play.hidden = false; };
  const seek = () => { video.currentTime = from[currentLanguage()]; };
  play.addEventListener('click', () => {
    play.hidden = true;
    video.controls = true;
    video.focus({ preventScroll: true });
    if (from) {
      if (video.readyState) seek(); else video.addEventListener('loadedmetadata', seek, { once: true });
    }
    video.play().catch(() => { /* Closed or switched before it started. */ });
  });
  video.addEventListener('ended', () => { video.load(); rest(); });
  return {
    /** Picks the version in the current language. */
    show() {
      const suffix = currentLanguage() === 'en' ? '-en' : '';
      const file = `/erklaervideo${suffix}.mp4`;
      if (video.getAttribute('src') === file) {
        // Back to the start image, ready to begin at the chosen point again.
        if (from && play.hidden) { video.load(); rest(); }
        return;
      }
      video.poster = `/vorschau${suffix}.jpg`;
      video.src = file;
      rest();
    },
    pause: () => video.pause(),
  };
}
