/**
 * Copy user-requested text without reading the existing system clipboard.
 * The permission is requested only from the user's explicit button action.
 */
export async function copyText(text: string): Promise<void> {
    if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard writing is unavailable.");
    }
    await navigator.clipboard.writeText(text);
}
