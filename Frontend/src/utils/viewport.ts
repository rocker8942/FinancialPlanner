const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Moves focus to an element and brings it into view in one step.
 * The scroll animates unless the visitor prefers reduced motion.
 */
export function focusIntoView(element: HTMLElement, block: ScrollLogicalPosition = 'start') {
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
}
