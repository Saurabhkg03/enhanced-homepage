/**
 * Copy user-requested text without reading the existing system clipboard.
 * This fallback keeps the export action working in desktop and mobile views.
 */
export function copyText(text: string): void {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();

    try {
        if (!document.execCommand("copy")) {
            throw new Error("Copy command was rejected.");
        }
    } finally {
        textarea.remove();
    }
}
