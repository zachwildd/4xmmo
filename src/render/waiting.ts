/** What there is to see before the world arrives, or after the server has gone: one line, and under it what happens next. `reason` is empty while there is nothing wrong, and `over` is when it will not be tried again. */
export function drawWaiting(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, reason: string, over: boolean): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1d5a7a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 18px -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(reason || 'Joining the world…', w / 2, h / 2);
  if (reason) {
    ctx.font = '14px -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(over ? 'Reload the page to try again' : 'Trying again until it is back…', w / 2, h / 2 + 30);
  }
}
