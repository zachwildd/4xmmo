import type { Sound } from './audio/sound.ts';

// What the keyboard and the mouse did, as data. The listeners here decide nothing: they
// note each key and click in a queue, and the frame hands the queue to handle.ts.

/** One thing the player did with the keyboard or the mouse. */
export type Press =
  | { on: 'key'; code: string }
  | { on: 'keyup'; code: string }
  /** The mouse is somewhere new, in CSS pixels from the canvas corner. */
  | { on: 'mouse'; x: number; y: number }
  /** A mouse button went down on the canvas: 0 left, 1 middle, 2 right. */
  | { on: 'click'; button: 0 | 1 | 2; shift: boolean }
  /** The left button came up. */
  | { on: 'release' }
  | { on: 'wheel'; deltaY: number }
  /** The window lost the keyboard: keys and buttons may never be seen to come back up. */
  | { on: 'blur' };

/**
 * Start listening to the window, adding to `queue` whatever the player does. Two things cannot
 * wait for the frame, because browsers only allow them while the key or button is still going
 * down: waking the sound, and stopping the browser's own answer to a key or click.
 */
export function listen(canvas: HTMLCanvasElement, queue: Press[], sound: Sound): void {
  const mouse = (e: MouseEvent): Press => {
    const rect = canvas.getBoundingClientRect();
    return { on: 'mouse', x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    sound.unlock();
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    queue.push({ on: 'key', code: e.code });
  });
  window.addEventListener('keyup', (e) => queue.push({ on: 'keyup', code: e.code }));
  window.addEventListener('mousemove', (e) => queue.push(mouse(e)));
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    queue.push(mouse(e), { on: 'click', button: 2, shift: e.shiftKey });
  });
  canvas.addEventListener('mousedown', (e) => {
    sound.unlock();
    // The right button is heard as a context menu, above.
    if (e.button !== 0 && e.button !== 1) return;
    // The middle button would otherwise start the browser scrolling.
    if (e.button === 1) e.preventDefault();
    queue.push(mouse(e), { on: 'click', button: e.button, shift: e.shiftKey });
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) queue.push({ on: 'release' });
  });
  window.addEventListener('blur', () => queue.push({ on: 'blur' }));
  window.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      queue.push({ on: 'wheel', deltaY: e.deltaY });
    },
    { passive: false },
  );
}
