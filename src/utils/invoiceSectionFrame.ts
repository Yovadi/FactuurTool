/** Primary invoice lists fill leftover height only when they have rows. An empty list stays as tall as its message. */
export function invoiceSectionFrameClass(
  grow: boolean,
  itemCount: number,
  opts?: { relaxSecondaryCap?: boolean },
): string {
  const stretch = grow && itemCount > 0;
  // Embedded Concepten panel is already half the Te factureren screen; a 40% secondary cap makes Externe feel cramped.
  const secondaryCap = grow || opts?.relaxSecondaryCap ? '' : 'max-h-[40%]';
  return [
    'bg-dark-900 rounded-lg shadow-sm border border-dark-700 min-h-0 flex flex-col overflow-hidden',
    stretch ? 'flex-1' : 'flex-shrink-0',
    secondaryCap,
  ].filter(Boolean).join(' ');
}
