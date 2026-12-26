import { Component, useEffect, type ReactNode } from 'react'
import { reloadPage } from '@/lib/webUpdate'
import { useStore } from '@/store'

interface Props {
  children: ReactNode
  /** What shows in the place of the broken part. Nothing when it is left out. */
  fallback?: (again: () => void) => ReactNode
  /** Another value means that something else is shown, so it tries again by itself. */
  resetKey?: unknown
}

interface State {
  failed: boolean
  resetKey: unknown
}

/**
 * Keeps an error while drawing to one part of the window. Without it React takes everything away
 * and the window stays empty. React writes the error itself to the console.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { failed: false, resetKey: this.props.resetKey }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps({ resetKey }: Props, state: State): Partial<State> | null {
    return Object.is(resetKey, state.resetKey) ? null : { failed: false, resetKey }
  }

  private again = (): void => this.setState({ failed: false })

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return this.props.fallback?.(this.again) ?? null
  }
}

/** One page or panel; the rest of the window goes on. */
export function PageBoundary({ children, resetKey }: Pick<Props, 'children' | 'resetKey'>) {
  return (
    <ErrorBoundary
      resetKey={resetKey}
      fallback={(again) => (
        <main className="stage" role="alert">
          <h1>This part of Atrium stopped working</h1>
          <p>The rest still works, and your messages are safe.</p>
          <button type="button" className="btn primary" onClick={again}>
            Try again
          </button>
        </main>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}

/** Something on top of the window. When it breaks it closes, or it would keep the shortcuts. */
export function OverlayBoundary({ children, close }: { children: ReactNode; close: () => void }) {
  return <ErrorBoundary fallback={() => <Closed close={close} />}>{children}</ErrorBoundary>
}

/** In the place of something that broke, or whose code did not come: the next time it tries again. */
export function Closed({ close }: { close: () => void }): null {
  useEffect(() => {
    close()
    useStore.getState().showToast('This could not be shown', { tone: 'error' })
  }, [close])
  return null
}

/** The whole window, for what no smaller part caught. */
export function AppBoundary({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary
      fallback={() => (
        <div className="app">
          <main className="stage" role="alert">
            <h1>Atrium stopped working in this window</h1>
            <p>Your messages are safe. Open it again to go on.</p>
            <button type="button" className="btn primary" onClick={() => void reloadPage()}>
              Open again
            </button>
          </main>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}
