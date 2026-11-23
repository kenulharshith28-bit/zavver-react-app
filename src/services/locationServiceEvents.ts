const listeners = new Set<(reviewId: string) => void>();

export function subscribeLocationServiceEvents(listener: (reviewId: string) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function publishLocationServiceEvent(reviewId: string) {
  for (const listener of listeners) {
    try { listener(reviewId); } catch { /* A UI refresh must not replay a saved event. */ }
  }
}
