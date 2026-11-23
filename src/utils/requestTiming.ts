// Deliberately log only a fixed operation name, outcome and duration, never data
// or errors that could include session tokens or location details.
export async function measureTimesheetRequest<T>(
  operation: string,
  request: () => PromiseLike<T>,
): Promise<T> {
  const startedAt = performance.now();
  let outcome = "fulfilled";
  try {
    return await request();
  } catch (error) {
    outcome = "rejected";
    throw error;
  } finally {
    console.info("[RESUME PERFORMANCE]", {
      operation, outcome, durationMs: Math.round(performance.now() - startedAt),
    });
  }
}
