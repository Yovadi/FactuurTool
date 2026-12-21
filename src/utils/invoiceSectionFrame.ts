/** Primary invoice lists fill leftover height only when they have rows. An empty list stays as tall as its message. */
export function invoiceSectionFrameClass(
  grow: boolean,
  itemCount: number,
  opts?: { relaxSecondaryCap?: boolean; fitContent?: boolean },
): string {
  // Page-scroll layouts (Te factureren Concepten) size to their rows so the
  // workspace can scroll. Pane layouts keep a max-height so tables scroll
  // inside overflow-hidden parents instead of clipping pagination.
  if (opts?.fitContent) {
    return 'bg-dark-900 rounded-lg shadow-sm border border-dark-700 flex flex-col';
  }
  const stretch = grow && itemCount > 0;
  let secondaryCap = '';
  if (!grow) {
    secondaryCap = opts?.relaxSecondaryCap ? 'max-h-[55%]' : 'max-h-[40%]';
  }
  return [
    'bg-dark-900 rounded-lg shadow-sm border border-dark-700 min-h-0 flex flex-col overflow-hidden',
    stretch ? 'flex-1' : 'flex-shrink-0',
    secondaryCap,
  ].filter(Boolean).join(' ');
}
