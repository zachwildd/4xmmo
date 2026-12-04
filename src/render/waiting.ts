/** What there is to see before the world arrives, or after the server has gone: one line, and why if it is over. */
export function drawWaiting(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, closed: string | null): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1d5a7a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 18px -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(closed ?? 'Joining the world…', w / 2, h / 2);
  if (closed !== null) {
    ctx.font = '14px -apple-system, "Segoe UI", sans-serif';
    ctx.fillText('Reload the page to try again', w / 2, h / 2 + 30);
  }
}
