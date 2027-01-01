import { currentLanguage } from './i18n.js';

/** An explainer video behind its start image. Nothing loads before show() is called. */
export function createFilm(root) {
  const video = root.querySelector('video');
  const play = root.querySelector('.film-play');
  const rest = () => { video.controls = false; play.hidden = false; };
  play.addEventListener('click', () => {
    play.hidden = true;
    video.controls = true;
    video.focus({ preventScroll: true });
    video.play().catch(() => { /* Closed or switched before it started. */ });
  });
  video.addEventListener('ended', () => { video.load(); rest(); });
  return {
    /** Picks the version in the current language. */
    show() {
      const suffix = currentLanguage() === 'en' ? '-en' : '';
      const file = `/erklaervideo${suffix}.mp4`;
      if (video.getAttribute('src') === file) return;
      video.poster = `/vorschau${suffix}.jpg`;
      video.src = file;
      rest();
    },
    pause: () => video.pause(),
  };
}
