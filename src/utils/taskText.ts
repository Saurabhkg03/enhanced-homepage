import { App } from "obsidian";

/**
 * Safely renders inline task text containing Markdown links `[label](url)`,
 * Obsidian wikilinks `[[target|alias]]` / `[[target]]`, bare `https?://` URLs,
 * and basic `**bold**` / `*italic*` / `` `code` `` formatting using DOM nodes only
 * (no `innerHTML`).
 */
export function renderTaskText(
    container: HTMLElement,
    rawText: string,
    app: App,
    sourcePath: string
): void {
    container.empty();
    if (!rawText) return;

    // Combined token regex:
    // 1: [label](url)
    // 2: [[target|alias]] or [[target]]
    // 3: **bold**
    // 4: `code`
    // 5: *italic*
    // 6: bare https?:// url
    const tokenRegex =
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*|(https?:\/\/[^\s]+)/g;

    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(rawText)) !== null) {
        if (match.index > lastIndex) {
            container.appendChild(document.createTextNode(rawText.slice(lastIndex, match.index)));
        }

        if (match[1] !== undefined && match[2] !== undefined) {
            // Markdown external link [label](url)
            const linkEl = container.createEl("a", {
                text: match[1],
                cls: "hometab-task-link external-link",
                attr: {
                    href: match[2],
                    target: "_blank",
                    rel: "noopener noreferrer",
                    title: match[2]
                }
            });
            linkEl.addEventListener("click", (e) => {
                e.stopPropagation();
            });
        } else if (match[3] !== undefined) {
            // Wikilink [[target|alias]] or [[target]]
            const target = match[3].trim();
            const label = (match[4] ?? match[3]).trim();
            const linkEl = container.createEl("a", {
                text: label,
                cls: "hometab-task-link internal-link",
                attr: {
                    href: target,
                    "data-href": target
                }
            });
            linkEl.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                void app.workspace.openLinkText(target, sourcePath, false);
            });
        } else if (match[5] !== undefined) {
            container.createEl("strong", { text: match[5] });
        } else if (match[6] !== undefined) {
            container.createEl("code", { text: match[6], cls: "hometab-task-inline-code" });
        } else if (match[7] !== undefined) {
            container.createEl("em", { text: match[7] });
        } else if (match[8] !== undefined) {
            const url = match[8];
            const linkEl = container.createEl("a", {
                text: url,
                cls: "hometab-task-link external-link",
                attr: {
                    href: url,
                    target: "_blank",
                    rel: "noopener noreferrer"
                }
            });
            linkEl.addEventListener("click", (e) => {
                e.stopPropagation();
            });
        }

        lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < rawText.length) {
        container.appendChild(document.createTextNode(rawText.slice(lastIndex)));
    }
}
