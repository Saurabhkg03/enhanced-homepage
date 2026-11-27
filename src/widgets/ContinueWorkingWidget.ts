import { setIcon, TFile } from "obsidian";
import { BaseWidget } from "./BaseWidget";
import { SettingsManager } from "../managers/SettingsManager";
import { ContinueWorkingHistory } from "../types/settings";

export class ContinueWorkingWidget extends BaseWidget {
    private settingsManager: SettingsManager;
    private lastSignature = "";

    constructor(settingsManager: SettingsManager) {
        super({
            id: "continue-working",
            kind: "continue-working",
            name: "Continue Working",
            description: "Resume where you left off",
            icon: "play-circle",
            defaultW: 12,
            defaultH: 5,
            minW: 4,
            minH: 4
        });
        this.settingsManager = settingsManager;
    }

    refresh(): void {
        this.renderIntoContainer(true);
    }

    render(): void {
        this.lastSignature = "";
        this.renderIntoContainer(false);
    }

    private computeSignature(data?: ContinueWorkingHistory): string {
        if (!this.hasHistory(data)) return "empty";
        const activeNote = data!.lastEditedNote || data!.lastOpenedNote || data!.lastCanvas;
        const heroTimeAgo = activeNote ? this.formatTimeAgo(activeNote.timestamp) : "";
        return [
            activeNote?.path || "",
            heroTimeAgo,
            data!.lastEditedNote?.path || "",
            data!.lastOpenedNote?.path || "",
            data!.lastCanvas?.path || "",
            String(data!.lastWorkspace?.tabsCount || 0)
        ].join("|");
    }

    private renderIntoContainer(isRefresh: boolean): void {
        const data = this.settingsManager.settings.continueWorkingData;
        const signature = this.computeSignature(data);

        if (isRefresh && signature === this.lastSignature) return;
        this.lastSignature = signature;

        this.bodyEl.empty();

        if (signature === "empty") {
            const emptyEl = this.bodyEl.createDiv({ cls: "hometab-rich-empty-state" });
            const iconBadge = emptyEl.createDiv({ cls: "hometab-empty-icon-badge" });
            setIcon(iconBadge, "play-circle");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No recent activity yet" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "Open or edit a note to resume quickly from here." });
            return;
        }

        const contentEl = this.bodyEl.createDiv({ cls: "hometab-continue-working-content" });
        this.renderHeroSection(contentEl, data!);
        this.renderDetailsSection(contentEl, data!);
    }

    private hasHistory(data?: ContinueWorkingHistory): boolean {
        if (!data) return false;
        const checkExists = (path: string | undefined) => {
            if (!path) return false;
            return this.app.vault.getAbstractFileByPath(path) instanceof TFile;
        };
        return (
            checkExists(data.lastEditedNote?.path) ||
            checkExists(data.lastOpenedNote?.path) ||
            checkExists(data.lastCanvas?.path) ||
            (data.lastWorkspace?.tabsCount ?? 0) > 1
        );
    }

    private renderHeroSection(containerEl: HTMLElement, data: ContinueWorkingHistory) {
        const activeNote = data.lastEditedNote || data.lastOpenedNote || data.lastCanvas;
        if (!activeNote || !this.app.vault.getAbstractFileByPath(activeNote.path)) return;

        const heroEl = containerEl.createDiv({ cls: "hometab-cw-hero" });
        const infoEl = heroEl.createDiv({ cls: "hometab-cw-hero-info" });
        const badgeEl = infoEl.createDiv({ cls: "hometab-cw-hero-badge" });
        setIcon(badgeEl, "clock");
        badgeEl.createSpan({ text: "RECENT ACTIVITY" });

        infoEl.createDiv({ cls: "hometab-cw-hero-title", text: activeNote.title });
        infoEl.createDiv({ cls: "hometab-cw-hero-subtitle", text: `Opened ${this.formatTimeAgo(activeNote.timestamp)}` });

        const btnEl = heroEl.createEl("button", { cls: "hometab-btn hometab-btn-primary hometab-cw-resume-btn" });
        setIcon(btnEl, "play");
        btnEl.createSpan({ text: "Resume" });
        btnEl.addEventListener("click", () => void this.openNote(activeNote));
    }

    private renderDetailsSection(containerEl: HTMLElement, data: ContinueWorkingHistory) {
        const gridEl = containerEl.createDiv({ cls: "hometab-cw-grid" });

        const renderCard = (
            title: string,
            icon: string,
            item: { path?: string; title?: string; tabsCount?: number } | null | undefined,
            onClick: () => void
        ) => {
            if (!item) return;
            if (item.path && !this.app.vault.getAbstractFileByPath(item.path)) return;

            const card = gridEl.createDiv({ cls: "hometab-cw-card" });
            const iconEl = card.createDiv({ cls: "hometab-cw-card-icon" });
            setIcon(iconEl, icon);

            const textEl = card.createDiv({ cls: "hometab-cw-card-text" });
            textEl.createDiv({ cls: "hometab-cw-card-title", text: title });

            const metaText = item.tabsCount ? `${item.tabsCount} Tabs open` : item.title;
            textEl.createDiv({ cls: "hometab-cw-card-meta", text: metaText });
            card.addEventListener("click", onClick);
        };

        if (data.lastEditedNote) {
            renderCard("Last Edited", "edit-2", data.lastEditedNote, () => void this.openNote(data.lastEditedNote!));
        }
        if (data.lastOpenedNote && data.lastOpenedNote.path !== data.lastEditedNote?.path) {
            renderCard("Last Opened", "file-text", data.lastOpenedNote, () => void this.openNote(data.lastOpenedNote!));
        }
        if (data.lastCanvas) {
            renderCard("Last Canvas", "layout-dashboard", data.lastCanvas, () => void this.openNote(data.lastCanvas!));
        }
        if (data.lastWorkspace && data.lastWorkspace.tabsCount > 1) {
            renderCard("Previous Session", "layout", data.lastWorkspace, () => {
                void (async () => {
                    const tabs = data.lastWorkspace!.tabs;
                    let isFirst = true;
                    for (const tab of tabs) {
                        const file = this.app.vault.getAbstractFileByPath(tab.path);
                        if (file instanceof TFile) {
                            const leaf = isFirst ? this.app.workspace.getLeaf(false) : this.app.workspace.getLeaf("tab");
                            await leaf.openFile(file);
                            isFirst = false;
                        }
                    }
                })();
            });
        }
    }

    private async openNote(item: { path: string }) {
        const file = this.app.vault.getAbstractFileByPath(item.path);
        if (file instanceof TFile) {
            await this.app.workspace.getLeaf(false).openFile(file);
        }
    }

    private formatTimeAgo(timestamp: number): string {
        const diff = Math.max(0, Date.now() - timestamp);
        const minutes = Math.floor(diff / 60000);
        if (minutes < 1) return "Just now";
        if (minutes < 60) return `${minutes}m ago`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours}h ago`;
        const days = Math.floor(hours / 24);
        if (days === 1) return "Yesterday";
        return `${days}d ago`;
    }
}
