/**
 * Yields control back to the main thread for a single turn so UI rendering
 * and input events are never starved during chunked vault scans.
 */
export function yieldToMain(): Promise<void> {
    const w = window as Window & { scheduler?: { yield?: () => Promise<void> } };
    if (w.scheduler && typeof w.scheduler.yield === "function") {
        return w.scheduler.yield();
    }
    return new Promise((resolve) => window.setTimeout(resolve, 0));
}

/**
 * Selects the top-K elements in O(N * K) without sorting or copying the full input array.
 */
export function selectTopK<T>(
    items: readonly T[],
    k: number,
    compareDesc: (a: T, b: T) => number
): T[] {
    if (k <= 0 || items.length === 0) return [];
    const top: T[] = [];
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (top.length < k) {
            top.push(item);
            let j = top.length - 1;
            while (j > 0 && compareDesc(top[j], top[j - 1]) < 0) {
                const tmp = top[j - 1];
                top[j - 1] = top[j];
                top[j] = tmp;
                j--;
            }
        } else if (compareDesc(item, top[k - 1]) < 0) {
            top[k - 1] = item;
            let j = k - 1;
            while (j > 0 && compareDesc(top[j], top[j - 1]) < 0) {
                const tmp = top[j - 1];
                top[j - 1] = top[j];
                top[j] = tmp;
                j--;
            }
        }
    }
    return top;
}
