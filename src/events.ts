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
  /** The right button was pressed and let go without being dragged, with shift held or not. */
  | { on: 'rightclick'; shift: boolean }
  /** A button of the refit screen or of a unit's menu was pressed. */
  | { on: 'button'; press: ButtonPress }
  | { on: 'wheel'; deltaY: number }
  /** The mouse was dragged with the right button down, or with either on the refit screen, by this many pixels. */
  | { on: 'turn'; dx: number; dy: number }
  /** The window lost the keyboard: keys may never be seen to come back up. */
  | { on: 'blur' };

/** A button let go after the mouse has moved less than this, in pixels, was a click and not a drag. */
const SLIP = 4;

/**
 * Start listening to the window, adding to `queue` whatever the player does. Two things cannot
 * wait for the frame, because browsers only allow them while the key or button is still going
 * down: waking the sound, and stopping the browser's own answer to a key or click.
 * The right button turns the camera while it is dragged, and is a click only if it is let go where it went down. `page` is the
 * refit screen: its buttons say what they do, and a drag anywhere else on it turns the ship there.
 * So does one that starts on a gun, which is only pressed if the mouse comes up where it went down.
 * `menu` is the menu for a unit, which is only buttons.
 */
export function listen(canvas: HTMLCanvasElement, page: HTMLElement, menu: HTMLElement, queue: Press[], sound: Sound): void {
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
  /** How far the mouse has moved since the right button went down on the world, or null if it is up. It is a drag from `SLIP` pixels on. */
  let right: number | null = null;
  /** How far the mouse has moved since a button went down on the refit screen, or null if none did. */
  let dragged: number | null = null;
  /** The gun on the ship there that the button went down on. */
  let held: ButtonPress | null = null;
  window.addEventListener('mousemove', (e) => {
    queue.push(mouse(e));
    const moved = Math.abs(e.movementX) + Math.abs(e.movementY);
    if (right !== null) {
      right += moved;
      turning = right >= SLIP;
    }
    if (turning) queue.push({ on: 'turn', dx: e.movementX, dy: e.movementY });
    if (dragged !== null) dragged += moved;
  });
  for (const el of [canvas, page, menu]) el.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sound.unlock();
    if (e.button === 2) right = 0;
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
  menu.addEventListener('mousedown', (e) => {
    sound.unlock();
    e.preventDefault();
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-press]');
    if (button && e.button === 0) queue.push({ on: 'button', press: JSON.parse(button.dataset.press!) as ButtonPress });
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2 || dragged !== null) turning = false;
    if (e.button === 2) {
      if (right !== null && right < SLIP) queue.push(mouse(e), { on: 'rightclick', shift: e.shiftKey });
      right = null;
    }
    // A click on the sea round the ship there, which is not a drag, shuts what is open. One on a gun chooses it.
    if (e.button === 0 && dragged !== null && dragged < SLIP) queue.push({ on: 'button', press: held ?? { do: 'back' } });
    dragged = null;
    if (e.button === 0) queue.push(mouse(e), { on: 'release' });
  });
  window.addEventListener('blur', () => {
    turning = false;
    right = null;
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
