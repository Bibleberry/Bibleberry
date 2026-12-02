import type { RouteRestoration } from '../navigation/index.ts'

const activeScreenSelector = '.r06-screen:not([hidden])'
const deferredRouteSelector = '[data-reader-route-loading], [data-reader-route-load-failure]'
const monthAgendaSelector = '[data-month-agenda]'

export function captureScreenRestoration(
  viewport: HTMLElement,
  lastFocused: HTMLElement | null,
): RouteRestoration | undefined {
  const screen = viewport.querySelector<HTMLElement>(activeScreenSelector)
  if (!screen || screen.querySelector(deferredRouteSelector)) return
  const agenda = screen.querySelector(monthAgendaSelector)
  if (screen.hasAttribute('data-month-screen') && !agenda) return

  // Record an element's position in this screen without storing labels, text,
  // or form values from the reader. Check the element type again on return.
  const steps: string[] = []
  const focused = lastFocused && screen.contains(lastFocused) ? lastFocused : document.activeElement
  const library = screen.querySelector('.library-page')
  const libraryFocus = focused instanceof HTMLElement && library?.contains(focused)
    ? focused.closest('[data-library-focus]')?.getAttribute('data-library-focus') ?? undefined
    : undefined
  if (focused instanceof HTMLElement && screen.contains(focused)) {
    for (let node = focused; node !== screen && node.parentElement; node = node.parentElement) {
      const index = Array.from(node.parentElement.children).indexOf(node)
      steps.unshift(`${node.localName}:${index}`)
    }
  }
  return {
    scrollTop: viewport.scrollTop,
    focusId: libraryFocus ? `library:${libraryFocus}` : steps.length ? steps.join('/') : undefined,
    ...(agenda?.getAttribute('data-month-agenda') === 'preview' ? { monthPreview: true } : {}),
  }
}

function findSavedFocus(screen: HTMLElement, focusId: string): HTMLElement | null {
  if (focusId.startsWith('library:')) {
    const library = screen.querySelector<HTMLElement>('.library-page')
    // Wait for the gateway catalogue so a returning month control can receive focus.
    if (library?.querySelector('[data-library-restoration-ready]')?.getAttribute('data-library-restoration-ready') !== 'true') {
      return null
    }
    const id = focusId.slice('library:'.length)
    const target = Array.from(library.querySelectorAll<HTMLElement>('[data-library-focus]'))
      .find(control => control.getAttribute('data-library-focus') === id)
    return target && !target.matches(':disabled') && !target.closest('[hidden], [inert]') && target.getClientRects().length
      ? target
      : screen
  }
  let node: Element | undefined = screen
  for (const step of focusId.split('/')) {
    const [tag, index] = step.split(':')
    node = node.children[Number(index)]
    if (node?.localName !== tag) return null
  }
  return node instanceof HTMLElement && !node.closest('[hidden], [inert]') && node.getClientRects().length
    ? node
    : null
}

export function restoreScreen(
  viewport: HTMLElement,
  restoration: RouteRestoration | undefined,
  focusScreen: boolean,
) {
  const screen = viewport.querySelector<HTMLElement>(activeScreenSelector)
  if (!screen) return
  const month = screen.hasAttribute('data-month-screen')
  if (month) viewport.scrollTop = 0
  let focusId = restoration?.focusId

  // A focused host owns its initial focus (for example, the Monthly Introduction).
  if (focusScreen && !screen.contains(document.activeElement)) screen.focus({ preventScroll: true })

  const restore = () => {
    if (screen.querySelector('[data-reader-route-load-failure]')) return true
    if (screen.querySelector('[data-reader-route-loading]')) return false
    const agenda = month ? screen.querySelector(monthAgendaSelector) : null
    if (month && !agenda) return false
    const preview = agenda?.getAttribute('data-month-agenda') === 'preview'
    const saved = restoration && (!month || Boolean(restoration.monthPreview) === preview)
      ? restoration
      : undefined
    if (!saved) focusId = undefined
    const currentWeek = saved ? null : agenda?.querySelector('[data-current-week]')
    const targetScroll = currentWeek
      ? viewport.scrollTop + currentWeek.getBoundingClientRect().top - viewport.getBoundingClientRect().top
      : saved?.scrollTop ?? 0
    viewport.scrollTop = targetScroll
    if (focusId) {
      const target = findSavedFocus(screen, focusId)
      if (target) {
        target.focus({ preventScroll: true })
        if (document.activeElement === target) focusId = undefined
      }
    }
    if (currentWeek && focusScreen) {
      currentWeek.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true })
    }
    const cover = currentWeek && screen.querySelector<HTMLImageElement>('.month-header__cover img')
    return (!cover || cover.complete) && viewport.scrollTop >= targetScroll - 1 && !focusId
  }

  if (restore()) return

  // Gateway-backed hosts can grow after their loading state. Give their content
  // a chance to return before restoring a deeper offset or focus target.
  const restoreWhenReady = () => {
    if (restore()) stop()
  }
  const observer = new ResizeObserver(restoreWhenReady)
  observer.observe(screen)
  // A new Month calendar or a loaded News feed can occupy the same height as
  // its loading view. Observe their content so a returning control can receive focus.
  const waitsForContent = month || screen.hasAttribute('data-news-screen')
    || Boolean(screen.querySelector('.library-page, [data-reader-route-loading]'))
  const contentObserver = waitsForContent ? new MutationObserver(restoreWhenReady) : undefined
  contentObserver?.observe(screen, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-library-restoration-ready'] })
  if (month) {
    screen.addEventListener('load', restoreWhenReady, true)
    screen.addEventListener('error', restoreWhenReady, true)
  }
  function stop() {
    observer.disconnect()
    contentObserver?.disconnect()
    screen?.removeEventListener('load', restoreWhenReady, true)
    screen?.removeEventListener('error', restoreWhenReady, true)
    viewport.removeEventListener('pointerdown', cancelRestore)
    viewport.removeEventListener('keydown', cancelRestore)
    viewport.removeEventListener('wheel', cancelRestore)
    viewport.removeEventListener('touchstart', cancelRestore)
  }
  function cancelRestore() {
    if (!month || screen?.querySelector(monthAgendaSelector)) stop()
  }
  viewport.addEventListener('pointerdown', cancelRestore)
  viewport.addEventListener('keydown', cancelRestore)
  viewport.addEventListener('wheel', cancelRestore, { passive: true })
  viewport.addEventListener('touchstart', cancelRestore, { passive: true })
  return stop
}
