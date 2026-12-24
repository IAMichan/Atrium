/** Which deleted messages of the open chat show what they said. */
export interface ShownDeleted {
  /** Every one of them, also those that load while you scroll. */
  all: boolean
  /** The messages for which it is the other way around. */
  except: string[]
}

export const NONE_SHOWN: ShownDeleted = { all: false, except: [] }

export const showsDeleted = (shown: ShownDeleted, id: string): boolean =>
  shown.all !== shown.except.includes(id)

export const toggleShown = (shown: ShownDeleted, id: string): ShownDeleted => ({
  ...shown,
  except: shown.except.includes(id) ? shown.except.filter((x) => x !== id) : [...shown.except, id],
})
