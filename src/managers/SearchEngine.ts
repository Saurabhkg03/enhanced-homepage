import { App, prepareFuzzySearch, SearchResult, TFile, TFolder } from "obsidian";
import { selectTopK, yieldToMain } from "../utils/performance";
import {
    AppWithInternals,
    BookmarkItem,
    BookmarksPluginInstance,
    MetadataCacheWithTags
} from "../types/obsidian-internal";

export interface HometabSearchResult {
    id: string;
    type: 'file' | 'folder' | 'tag' | 'command' | 'bookmark' | 'canvas' | 'alias';
    title: string;
    subtitle?: string;
    score: number;
    matches?: SearchResult;
    icon?: string;
    action: () => void;
    quickActions?: { icon: string; tooltip: string; action: (e: MouseEvent) => void }[];
}

interface SearchCandidate {
    id: string;
    type: HometabSearchResult['type'];
    title: string;
    subtitle?: string;
    score: number;
    matches?: SearchResult;
    icon?: string;
    file?: TFile;
    commandId?: string;
    bookmarkPath?: string;
}

const MAX_RESULTS = 100;

export class SearchEngine {
    private app: App;

    constructor(app: App) {
        this.app = app;
    }

    public async search(query: string, isCancelled?: () => boolean): Promise<HometabSearchResult[]> {
        if (!query.trim()) return [];

        const fuzzySearch = prepareFuzzySearch(query);
        const candidates: SearchCandidate[] = [];

        // 1. Files & Folders
        const allFiles = this.app.vault.getAllLoadedFiles();
        let lastYield = performance.now();

        for (let i = 0; i < allFiles.length; i++) {
            if ((i & 63) === 0 && i > 0 && performance.now() - lastYield > 12) {
                await yieldToMain();
                if (isCancelled?.()) return [];
                lastYield = performance.now();
            }

            const fileOrFolder = allFiles[i];
            if (fileOrFolder instanceof TFolder) {
                if (fileOrFolder.path === "/") continue;
                const match = fuzzySearch(fileOrFolder.name);
                if (match) {
                    candidates.push({
                        id: "folder:" + fileOrFolder.path,
                        type: "folder",
                        title: fileOrFolder.name,
                        subtitle: fileOrFolder.path,
                        score: match.score - 2,
                        matches: match,
                        icon: "folder"
                    });
                }
            } else if (fileOrFolder instanceof TFile) {
                const isCanvas = fileOrFolder.extension === "canvas";
                const match = fuzzySearch(fileOrFolder.basename);

                if (match) {
                    candidates.push({
                        id: "file:" + fileOrFolder.path,
                        type: isCanvas ? "canvas" : "file",
                        title: fileOrFolder.basename,
                        subtitle: fileOrFolder.path,
                        score: match.score,
                        matches: match,
                        icon: isCanvas ? "layout-dashboard" : "file",
                        file: fileOrFolder
                    });
                } else {
                    const cache = this.app.metadataCache.getFileCache(fileOrFolder);
                    const frontmatter = cache?.frontmatter as unknown as Record<string, unknown> | undefined;
                    const rawAliases = frontmatter?.aliases ?? frontmatter?.alias;
                    const aliases = Array.isArray(rawAliases)
                        ? rawAliases
                        : typeof rawAliases === "string"
                            ? [rawAliases]
                            : null;

                    if (aliases) {
                        for (const alias of aliases) {
                            if (typeof alias !== "string") continue;
                            const aliasMatch = fuzzySearch(alias);
                            if (aliasMatch) {
                                candidates.push({
                                    id: "alias:" + fileOrFolder.path + ":" + alias,
                                    type: "alias",
                                    title: alias,
                                    subtitle: `Alias for ${fileOrFolder.basename}`,
                                    score: aliasMatch.score - 1,
                                    matches: aliasMatch,
                                    icon: "forward",
                                    file: fileOrFolder
                                });
                                break;
                            }
                        }
                    }
                }
            }
        }

        // 2. Tags
        const tagsObj: Record<string, number> = (this.app.metadataCache as MetadataCacheWithTags).getTags?.() || {};
        for (const tag in tagsObj) {
            const match = fuzzySearch(tag);
            if (match) {
                candidates.push({
                    id: "tag:" + tag,
                    type: "tag",
                    title: tag,
                    score: match.score,
                    matches: match,
                    icon: "hashtag"
                });
            }
        }

        // 3. Commands
        const commands = (this.app as AppWithInternals).commands?.listCommands?.() || [];
        for (const cmd of commands) {
            const match = fuzzySearch(cmd.name);
            if (match) {
                candidates.push({
                    id: "cmd:" + cmd.id,
                    type: "command",
                    title: cmd.name,
                    subtitle: "Command",
                    score: match.score,
                    matches: match,
                    icon: "terminal",
                    commandId: cmd.id
                });
            }
        }

        // 4. Bookmarks
        const bookmarksPlugin = (this.app as AppWithInternals).internalPlugins?.getPluginById?.<BookmarksPluginInstance>("bookmarks");
        if (bookmarksPlugin?.enabled) {
            const getBookmarks = (items: BookmarkItem[]) => {
                for (const item of items) {
                    if (item.type === "file" && item.path) {
                        const title = item.title || item.path;
                        const match = fuzzySearch(title);
                        if (match) {
                            candidates.push({
                                id: "bookmark:" + item.path,
                                type: "bookmark",
                                title,
                                subtitle: "Bookmark",
                                score: match.score + 5,
                                matches: match,
                                icon: "bookmark",
                                bookmarkPath: item.path
                            });
                        }
                    } else if (item.type === "group") {
                        getBookmarks(item.items || []);
                    }
                }
            };
            const bookmarks = bookmarksPlugin.instance?.getBookmarks?.() || [];
            getBookmarks(bookmarks);
        }

        const top = selectTopK(candidates, MAX_RESULTS, (a, b) => b.score - a.score);

        // Materialize action & quickAction closures ONLY for the top 100 displayed results
        return top.map((c): HometabSearchResult => {
            if (c.file) {
                const file = c.file;
                return {
                    id: c.id,
                    type: c.type,
                    title: c.title,
                    subtitle: c.subtitle,
                    score: c.score,
                    matches: c.matches,
                    icon: c.icon,
                    action: () => {
                        void this.app.workspace.getLeaf(false).openFile(file);
                    },
                    quickActions: [
                        {
                            icon: "columns",
                            tooltip: "Open in split",
                            action: (e) => {
                                e.stopPropagation();
                                void this.app.workspace.getLeaf("split").openFile(file);
                            }
                        }
                    ]
                };
            }

            if (c.commandId) {
                const commandId = c.commandId;
                return {
                    id: c.id,
                    type: c.type,
                    title: c.title,
                    subtitle: c.subtitle,
                    score: c.score,
                    matches: c.matches,
                    icon: c.icon,
                    action: () => {
                        (this.app as AppWithInternals).commands?.executeCommandById?.(commandId);
                    }
                };
            }

            if (c.bookmarkPath) {
                const bookmarkPath = c.bookmarkPath;
                return {
                    id: c.id,
                    type: c.type,
                    title: c.title,
                    subtitle: c.subtitle,
                    score: c.score,
                    matches: c.matches,
                    icon: c.icon,
                    action: () => {
                        const file = this.app.vault.getAbstractFileByPath(bookmarkPath);
                        if (file instanceof TFile) {
                            void this.app.workspace.getLeaf(false).openFile(file);
                        }
                    }
                };
            }

            return {
                id: c.id,
                type: c.type,
                title: c.title,
                subtitle: c.subtitle,
                score: c.score,
                matches: c.matches,
                icon: c.icon,
                action: () => {}
            };
        });
    }
}
