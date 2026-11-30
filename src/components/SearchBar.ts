import { App, SearchResult, setIcon } from "obsidian";
import { SearchEngine, HometabSearchResult } from "../managers/SearchEngine";
import { SettingsManager } from "../managers/SettingsManager";

export class SearchBar {
    private app: App;
    private containerEl: HTMLElement;
    private searchEngine: SearchEngine;
    private settingsManager: SettingsManager;

    private inputEl: HTMLInputElement;
    private resultsContainerEl: HTMLElement;

    private debounceTimer: number | null = null;
    private currentSearchId = 0;

    private navigableItems: HTMLElement[] = [];
    private selectedIndex = -1;

    private documentClickListener: ((e: MouseEvent) => void) | null = null;
    private windowKeydownListener: ((e: KeyboardEvent) => void) | null = null;

    constructor(app: App, containerEl: HTMLElement, settingsManager: SettingsManager) {
        this.app = app;
        this.containerEl = containerEl;
        this.settingsManager = settingsManager;
        this.searchEngine = new SearchEngine(this.app);
    }

    public render() {
        this.destroy();

        this.containerEl.empty();
        this.containerEl.addClass("hometab-search-bar-container");

        const wrapperEl = this.containerEl.createDiv({ cls: "hometab-search-wrapper" });

        const iconEl = wrapperEl.createDiv({ cls: "hometab-search-icon" });
        setIcon(iconEl, "search");

        this.inputEl = wrapperEl.createEl("input", {
            type: "text",
            placeholder: "Search notes, tags, commands...",
            cls: "hometab-search-input"
        });

        const hintEl = wrapperEl.createDiv({ cls: "hometab-search-hint" });
        hintEl.createSpan({ text: "Ctrl K", cls: "hometab-search-hint-key" });
        hintEl.createSpan({ text: "/", cls: "hometab-search-hint-key" });

        this.resultsContainerEl = this.containerEl.createDiv({ cls: "hometab-search-results hidden" });

        this.inputEl.addEventListener("input", () => this.onInput());
        this.inputEl.addEventListener("keydown", (e) => this.onKeyDown(e));
        this.inputEl.addEventListener("focus", () => {
            if (this.inputEl.value.trim().length === 0) {
                this.showEmptyState();
            } else {
                this.resultsContainerEl.removeClass("hidden");
            }
        });

        this.documentClickListener = (e: MouseEvent) => {
            if (!this.resultsContainerEl.hasClass("hidden") && !this.containerEl.contains(e.target as Node)) {
                this.hideResults();
            }
        };
        document.addEventListener("click", this.documentClickListener);

        this.windowKeydownListener = (e: KeyboardEvent) => {
            if (!this.containerEl.isShown()) return;
            const isK = e.key?.toLowerCase() === "k" || e.code === "KeyK";
            const isCtrlK = (e.ctrlKey || e.metaKey) && isK;
            const target = e.target as HTMLElement | null;
            const isEditable =
                !!target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable);
            const hasOpenModal = !!document.querySelector(".modal-container");
            const isSlash = e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditable && !hasOpenModal;

            if (isCtrlK || isSlash) {
                e.preventDefault();
                e.stopPropagation();
                this.inputEl.focus();
                this.inputEl.select();
                if (this.inputEl.value.trim().length > 0) {
                    this.onInput();
                } else {
                    this.showEmptyState();
                }
            }
        };
        window.addEventListener("keydown", this.windowKeydownListener, true);
    }

    public destroy() {
        this.currentSearchId++;
        if (this.debounceTimer !== null) {
            window.clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
        }
        if (this.documentClickListener) {
            document.removeEventListener("click", this.documentClickListener);
            this.documentClickListener = null;
        }
        if (this.windowKeydownListener) {
            window.removeEventListener("keydown", this.windowKeydownListener, true);
            this.windowKeydownListener = null;
        }
        this.navigableItems = [];
        this.selectedIndex = -1;
    }

    private showEmptyState() {
        this.resultsContainerEl.empty();
        this.navigableItems = [];
        this.selectedIndex = -1;

        const recent = this.settingsManager.settings.recentSearches || [];
        const pinned = this.settingsManager.settings.pinnedSearches || [];

        if (recent.length === 0 && pinned.length === 0) {
            this.resultsContainerEl.createDiv({ cls: "hometab-search-empty", text: "Start typing to search..." });
        } else {
            const frag = createFragment();
            let itemIdx = 0;

            if (pinned.length > 0) {
                frag.appendChild(createDiv({ cls: "hometab-search-section-title", text: "Pinned Searches" }));
                for (const p of pinned) {
                    const idx = itemIdx++;
                    const el = createDiv({ cls: "hometab-search-history-item" });
                    setIcon(el.createDiv({ cls: "history-icon" }), "pin");
                    el.createDiv({ cls: "history-text", text: p });
                    el.addEventListener("mouseenter", () => this.selectIndex(idx, false));
                    el.addEventListener("click", () => {
                        this.inputEl.value = p;
                        this.onInput();
                    });
                    this.navigableItems.push(el);
                    frag.appendChild(el);
                }
            }

            if (recent.length > 0) {
                frag.appendChild(createDiv({ cls: "hometab-search-section-title", text: "Recent Searches" }));
                for (const r of recent) {
                    const idx = itemIdx++;
                    const el = createDiv({ cls: "hometab-search-history-item" });
                    setIcon(el.createDiv({ cls: "history-icon" }), "history");
                    el.createDiv({ cls: "history-text", text: r });

                    const deleteBtn = el.createDiv({ cls: "history-delete-btn" });
                    setIcon(deleteBtn, "x");
                    deleteBtn.title = "Remove search";

                    deleteBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        this.removeFromHistory(r);
                    });

                    el.addEventListener("mouseenter", () => this.selectIndex(idx, false));
                    el.addEventListener("click", () => {
                        this.inputEl.value = r;
                        this.onInput();
                    });
                    this.navigableItems.push(el);
                    frag.appendChild(el);
                }
            }

            this.resultsContainerEl.appendChild(frag);
        }
        this.resultsContainerEl.removeClass("hidden");
    }

    private removeFromHistory(query: string) {
        const recent = (this.settingsManager.settings.recentSearches || []).filter(r => r !== query);
        this.settingsManager.settings.recentSearches = recent;
        void this.settingsManager.saveSettings(true);
        this.showEmptyState();
    }

    private addToHistory(query: string) {
        let recent = (this.settingsManager.settings.recentSearches || []).filter(r => r !== query);
        recent.unshift(query);
        if (recent.length > 10) recent = recent.slice(0, 10);
        this.settingsManager.settings.recentSearches = recent;
        void this.settingsManager.saveSettings(true);
    }

    private onInput() {
        if (this.debounceTimer !== null) {
            window.clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
        }

        const query = this.inputEl.value;
        if (query.trim().length === 0) {
            this.currentSearchId++;
            this.showEmptyState();
            return;
        }

        const searchId = ++this.currentSearchId;
        this.debounceTimer = window.setTimeout(async () => {
            this.debounceTimer = null;
            const results = await this.searchEngine.search(query, () => searchId !== this.currentSearchId);
            if (searchId === this.currentSearchId) {
                this.renderResults(results);
            }
        }, 150);
    }

    private onKeyDown(e: KeyboardEvent) {
        if (this.resultsContainerEl.hasClass("hidden")) return;

        const len = this.navigableItems.length;
        if (len === 0) return;

        if (e.key === "ArrowDown") {
            e.preventDefault();
            this.selectIndex((this.selectedIndex + 1) % len, true);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            const next = this.selectedIndex <= 0 ? len - 1 : this.selectedIndex - 1;
            this.selectIndex(next, true);
        } else if (e.key === "Enter") {
            e.preventDefault();
            const targetIdx = this.selectedIndex >= 0 && this.selectedIndex < len ? this.selectedIndex : 0;
            this.navigableItems[targetIdx]?.click();
        } else if (e.key === "Escape") {
            this.hideResults();
            this.inputEl.blur();
        }
    }

    private selectIndex(newIndex: number, scroll: boolean) {
        if (newIndex === this.selectedIndex) return;
        if (this.selectedIndex >= 0 && this.selectedIndex < this.navigableItems.length) {
            this.navigableItems[this.selectedIndex].removeClass("is-selected");
        }
        this.selectedIndex = newIndex;
        if (this.selectedIndex >= 0 && this.selectedIndex < this.navigableItems.length) {
            const el = this.navigableItems[this.selectedIndex];
            el.addClass("is-selected");
            if (scroll) {
                el.scrollIntoView({ block: "nearest" });
            }
        }
    }

    private renderHighlightedText(container: HTMLElement, text: string, matches?: SearchResult) {
        if (!matches || !matches.matches || matches.matches.length === 0) {
            container.setText(text);
            return;
        }

        const matchPositions = matches.matches;
        let lastIndex = 0;

        for (const [start, end] of matchPositions) {
            if (start > lastIndex) {
                container.appendChild(document.createTextNode(text.substring(lastIndex, start)));
            }
            const highlightEl = container.createSpan({ cls: "suggestion-highlight" });
            highlightEl.setText(text.substring(start, end));
            lastIndex = end;
        }

        if (lastIndex < text.length) {
            container.appendChild(document.createTextNode(text.substring(lastIndex)));
        }
    }

    private renderResults(results: HometabSearchResult[]) {
        this.navigableItems = [];
        this.selectedIndex = -1;
        this.resultsContainerEl.empty();

        if (results.length === 0) {
            this.resultsContainerEl.createDiv({ cls: "hometab-search-empty", text: "No results found." });
        } else {
            const frag = createFragment();
            for (let i = 0; i < results.length; i++) {
                const result = results[i];
                const itemEl = createDiv({ cls: "hometab-search-result-item" });

                const iconContainer = itemEl.createDiv({ cls: "hometab-search-result-icon" });
                setIcon(iconContainer, result.icon || "file");

                const contentContainer = itemEl.createDiv({ cls: "hometab-search-result-content" });
                const titleEl = contentContainer.createDiv({ cls: "hometab-search-result-title" });
                this.renderHighlightedText(titleEl, result.title, result.matches);

                if (result.subtitle) {
                    const subtitleEl = contentContainer.createDiv({ cls: "hometab-search-result-subtitle" });
                    subtitleEl.setText(result.subtitle);
                }

                if (result.quickActions && result.quickActions.length > 0) {
                    const actionsContainer = itemEl.createDiv({ cls: "hometab-search-result-actions" });
                    for (const qa of result.quickActions) {
                        const qaEl = actionsContainer.createDiv({ cls: "hometab-search-qa-btn" });
                        setIcon(qaEl, qa.icon);
                        qaEl.setAttribute("aria-label", qa.tooltip);
                        qaEl.addEventListener("click", (e) => {
                            this.addToHistory(this.inputEl.value.trim());
                            qa.action(e);
                            this.hideResults();
                            this.inputEl.value = "";
                            this.inputEl.blur();
                        });
                    }
                }

                const idx = i;
                itemEl.addEventListener("mouseenter", () => {
                    this.selectIndex(idx, false);
                });

                itemEl.addEventListener("click", () => {
                    this.addToHistory(this.inputEl.value.trim());
                    result.action();
                    this.hideResults();
                    this.inputEl.value = "";
                    this.inputEl.blur();
                });

                this.navigableItems.push(itemEl);
                frag.appendChild(itemEl);
            }
            this.resultsContainerEl.appendChild(frag);
        }

        this.resultsContainerEl.removeClass("hidden");
    }

    private hideResults() {
        this.resultsContainerEl.addClass("hidden");
        this.resultsContainerEl.empty();
        this.navigableItems = [];
        this.selectedIndex = -1;
    }
}
