import type { NativeBackEventSource, R06BackFrame, R06NestedBackAction } from '../../src/native/backAdapter.ts'
import { attachR06NativeBack } from '../../src/native/backAdapter.ts'
import type { BrowserNavigation } from '../../src/readerShell/navigation/navigationBrowser.ts'

interface ObservedHook {
  read(): { navigation: BrowserNavigation; busy: boolean }
  dispatch(action: R06NestedBackAction): void
}

let hook: ObservedHook | undefined

export function registerNativeBackHarness(current: ObservedHook): () => void {
  hook = current
  return () => { if (hook === current) hook = undefined }
}

function visible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && !element.closest('[hidden], [inert]')
}

function action(container: ParentNode, selector: string): (() => void) | undefined {
  const button = container.querySelector<HTMLButtonElement>(selector)
  if (button && visible(button) && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
    return () => button.click()
  }
}

function readSurface(): Pick<R06BackFrame, 'overlay' | 'exitChallenge' | 'closeGuidance'> {
  const screen = document.querySelector('.r06-screen:not([hidden])')
  const overlays = Array.from(document.querySelectorAll<HTMLElement>(
    'dialog[open], [role="dialog"], [role="alertdialog"], .month-intro',
  )).filter(visible)
  if (overlays.length > 0) {
    const [top] = overlays
    // Unknown or ambiguous surfaces block fallthrough. Use only existing
    // surface-owned buttons for which the harness can prove the semantics.
    const dismiss = overlays.length === 1 ? action(top, [
      '.month-intro__close',
      '.shelf-dialog__close',
      '.saved-scripture-dialog__close',
      '.hub-card-announcement__close',
      '[aria-label="Close Scripture card"]',
    ].join(', ')) : undefined
    return { overlay: { dismiss: dismiss ?? null } }
  }
  if (!screen) return {}
  return {
    exitChallenge: action(screen, '.challenge-player__exit'),
    closeGuidance: action(screen, '[aria-label="Close App Tutorial"], [aria-label="Skip replay and return to More"]'),
  }
}

export function connectNativeBackHarness(source: NativeBackEventSource): () => void {
  return attachR06NativeBack(source, {
    readFrame() {
      const frame = hook?.read()
      if (!frame) return
      return {
        ...frame,
        address: { hash: location.hash, historyState: history.state },
        ...readSurface(),
      }
    },
    dispatch(action) {
      hook?.dispatch(action)
    },
  })
}
