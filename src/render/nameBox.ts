// The box that asks a player what they are called, before they join. It is a form in index.html,
// and how it looks is in hud.css. It lies over everything, since there is no world to see yet.

/** Have `join` called with the name when the player has typed one. */
export function listenForName(form: HTMLFormElement, join: (name: string) => void): void {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    join(form.querySelector('input')!.value);
  });
  // What is typed here is not for the game, which would keep the space bar for itself.
  for (const on of ['keydown', 'keyup'] as const) form.addEventListener(on, (e) => e.stopPropagation());
}

/** Show the box if the player is being asked, and what was wrong with the last name they gave, if anything was. */
export function showNameBox(form: HTMLFormElement, asking: boolean, wrong: string): void {
  if (form.hidden !== asking) return;
  form.hidden = !asking;
  if (!asking) return;
  form.querySelector('p')!.textContent = wrong;
  form.querySelector('input')!.select();
}
