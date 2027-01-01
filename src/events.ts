import type { Sound } from './audio/sound.ts';
import type { ButtonPress } from './buttons.ts';

// What the keyboard and the mouse did, as data. The listeners here decide nothing: they
// note each key and click in a queue, and the frame hands the queue to handle.ts.

/** One thing the player did with the keyboard or the mouse. */
export type Press =
  | { on: 'key'; code: string }
  | { on: 'keyup'; code: string }
  /** The mouse is somewhere new, in CSS pixels from the canvas corner. */
  | { on: 'mouse'; x: number; y: number }
  /** The left button went down on the canvas, with shift held or not. */
  | { on: 'click'; shift: boolean }
  /** The left button came up, wherever the mouse is by then. */
  | { on: 'release' }
  /** A button of the refit screen was pressed. */
  | { on: 'button'; press: ButtonPress }
  | { on: 'wheel'; deltaY: number }
  /** The mouse was dragged with the right button down, or with either on the refit screen, by this many pixels. */
  | { on: 'turn'; dx: number; dy: number }
  /** The window lost the keyboard: keys may never be seen to come back up. */
  | { on: 'blur' };

/**
 * Start listening to the window, adding to `queue` whatever the player does. Two things cannot
 * wait for the frame, because browsers only allow them while the key or button is still going
 * down: waking the sound, and stopping the browser's own answer to a key or click.
 * The right button turns the camera while it is dragged, and does nothing else. `page` is the
 * refit screen: its buttons say what they do, and a drag anywhere else on it turns the ship there.
 * So does one that starts on a gun, which is only pressed if the mouse comes up where it went down.
 */
export function listen(canvas: HTMLCanvasElement, page: HTMLElement, queue: Press[], sound: Sound): void {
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
  /** A drag is turning the camera, or the ship on the refit screen. */
  let turning = false;
  /** How far the mouse has moved since a button went down on the refit screen, or null if none did. */
  let dragged: number | null = null;
  /** The gun on the ship there that the button went down on. */
  let held: ButtonPress | null = null;
  window.addEventListener('mousemove', (e) => {
    queue.push(mouse(e));
    if (turning) queue.push({ on: 'turn', dx: e.movementX, dy: e.movementY });
    if (dragged !== null) dragged += Math.abs(e.movementX) + Math.abs(e.movementY);
  });
  for (const el of [canvas, page]) el.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sound.unlock();
    if (e.button === 2) turning = true;
    if (e.button !== 0) return;
    queue.push(mouse(e), { on: 'click', shift: e.shiftKey });
  });
  page.addEventListener('mousedown', (e) => {
    sound.unlock();
    // A button that was clicked must not keep the keyboard: Enter would press it again.
    e.preventDefault();
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-press]');
    const gun = button?.closest('.marks') ? button : null;
    if (!button || gun) {
      turning = gun !== null || e.target instanceof HTMLCanvasElement;
      held = gun && (JSON.parse(gun.dataset.press!) as ButtonPress);
      dragged = turning ? 0 : null;
    } else if (e.button === 0 && !button.disabled) queue.push({ on: 'button', press: JSON.parse(button.dataset.press!) as ButtonPress });
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2 || dragged !== null) turning = false;
    // A click on the sea round the ship there, which is not a drag, shuts what is open. One on a gun chooses it.
    if (e.button === 0 && dragged !== null && dragged < 4) queue.push({ on: 'button', press: held ?? { do: 'back' } });
    dragged = null;
    if (e.button === 0) queue.push(mouse(e), { on: 'release' });
  });
  window.addEventListener('blur', () => {
    turning = false;
    dragged = null;
    queue.push({ on: 'blur' });
  });
  window.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      queue.push({ on: 'wheel', deltaY: e.deltaY });
    },
    { passive: false },
  );
}
