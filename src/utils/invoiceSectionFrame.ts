/** Primary invoice lists fill leftover height only when they have rows. An empty list stays as tall as its message. */
export function invoiceSectionFrameClass(
  grow: boolean,
  itemCount: number,
  opts?: { relaxSecondaryCap?: boolean },
): string {
  const stretch = grow && itemCount > 0;
  // Secondary lists need a max-height so they scroll inside overflow-hidden parents instead of
  // growing unbounded and clipping pagination. Embedded Concepten uses a taller cap so Externe
  // stays readable without starving Concept Facturen.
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
