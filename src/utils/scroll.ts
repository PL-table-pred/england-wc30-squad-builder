export function scrollToSection(element: HTMLElement | null) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  element?.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth' })
}
