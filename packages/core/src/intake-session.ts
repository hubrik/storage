/**
 * The staff intake loop: scan a bin (or a shelf or floor spot), add items one by one,
 * then scan the shelf the bin goes on. Shelves and spots stay where they are, so they skip that.
 */
/** What things are put in. Straight on a shelf goes what is as big as a bin and does not fit in one. */
export type ContainerKind = 'bin' | 'shelf' | 'spot';
export type SizeCategory = 'small' | 'medium' | 'large' | 'oversized';

export type IntakeSession = {
  step: 'container' | 'items' | 'shelf';
  container?: { code: string; kind: ContainerKind; checked: boolean };
  itemsInContainer: number;
  totalItems: number;
  containers: number;
};

export type IntakeAction =
  | { type: 'container_scanned'; code: string; kind: ContainerKind; checked: boolean }
  | { type: 'item_added' }
  | { type: 'container_done' }
  | { type: 'shelf_scanned' }
  | { type: 'cancel_container' };

export const newIntakeSession = (): IntakeSession => ({
  step: 'container',
  itemsInContainer: 0,
  totalItems: 0,
  containers: 0,
});

export function intakeReducer(state: IntakeSession, action: IntakeAction): IntakeSession {
  switch (action.type) {
    case 'container_scanned':
      if (state.step !== 'container') return state;
      return {
        ...state,
        step: 'items',
        container: { code: action.code, kind: action.kind, checked: action.checked },
        itemsInContainer: 0,
      };
    case 'item_added':
      if (state.step !== 'items') return state;
      return {
        ...state,
        itemsInContainer: state.itemsInContainer + 1,
        totalItems: state.totalItems + 1,
      };
    case 'container_done':
      if (state.step !== 'items') return state;
      if (state.itemsInContainer === 0)
        return { ...state, step: 'container', container: undefined };
      // A shelf or floor spot is a fixed place: nothing to put on a shelf.
      if (state.container?.kind !== 'bin') return finished(state);
      return { ...state, step: 'shelf' };
    case 'shelf_scanned':
      if (state.step !== 'shelf') return state;
      return finished(state);
    case 'cancel_container':
      if (state.step === 'shelf') return { ...state, step: 'items' };
      return state;
  }
}

function finished(state: IntakeSession): IntakeSession {
  return {
    ...state,
    step: 'container',
    container: undefined,
    itemsInContainer: 0,
    containers: state.containers + 1,
  };
}

/** Bins take everything but oversized; shelves and spots are for what does not fit in one. */
export function sizesFor(kind: ContainerKind): SizeCategory[] {
  return kind === 'bin' ? ['small', 'medium', 'large'] : ['large', 'oversized'];
}

export const SIZE_LABELS: Record<SizeCategory, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  oversized: 'Oversized',
};
