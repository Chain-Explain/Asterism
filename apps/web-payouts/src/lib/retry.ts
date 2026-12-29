/** The network ran the transaction and rejected it, so it changed nothing. */
export class TransactionFailed extends Error {}

/**
 * Runs `attempt` again if its transaction was rejected on chain.
 *
 * The contracts number programmes and batches in order. When two people create
 * one at the same moment, both transactions are prepared for the same number
 * and the later one fails; preparing it again picks up the next number. The wait
 * is random so that the same people do not clash again. Any other error, such as a refusal or an unconfirmed transaction, is not retried.
 */
export async function retryFailed<T>(
  attempt: () => Promise<T>,
  attempts = 5,
  maxWaitMs = 8000,
): Promise<T> {
  for (let left = attempts - 1; ; left--) {
    try {
      return await attempt();
    } catch (e) {
      if (!(e instanceof TransactionFailed) || left <= 0) throw e;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * maxWaitMs));
    }
  }
}
