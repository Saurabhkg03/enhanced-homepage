import { BaseWidget } from "./BaseWidget";
import { setIcon, TFile } from "obsidian";
import { yieldToMain } from "../utils/performance";

interface OnThisDayConfig {
    limit?: number;
    dateProperty?: string;
    useFilenameDate?: boolean;
    useCtimeFallback?: boolean;
}

interface MemoryNote {
    file: TFile;
    year: number;
    yearsAgo: number;
}

export class OnThisDayWidget extends BaseWidget {
    constructor() {
        super({
            id: "on-this-day",
            kind: "on-this-day",
            name: "On This Day",
            description: "Surfaces notes created or written on this day across past years",
            icon: "history",
            defaultW: 4,
            defaultH: 6,
            minW: 3,
            minH: 4
        });
    }

    async render(): Promise<void> {
        this.showLoading("Looking for memories...");
        await yieldToMain();
        const cfg = this.getPlacementConfig<OnThisDayConfig>();
        const limit = Math.max(1, Math.min(20, Number(cfg.limit) || 6));
        const propKey = cfg.dateProperty?.trim() || "date";
        const useFilename = cfg.useFilenameDate !== false;
        const useCtime = cfg.useCtimeFallback !== false;

        const now = new Date();
        const targetMonth = now.getMonth() + 1;
        const targetDay = now.getDate();
        const currentYear = now.getFullYear();

        const matches: MemoryNote[] = [];

        for (const file of this.app.vault.getMarkdownFiles()) {
            const ymd = this.extractNoteYmd(file, propKey, useFilename, useCtime);
            if (!ymd) continue;
            if (ymd.month === targetMonth && ymd.day === targetDay && ymd.year < currentYear) {
                matches.push({
                    file,
                    year: ymd.year,
                    yearsAgo: currentYear - ymd.year
                });
            }
        }

        matches.sort((a, b) => b.year - a.year || b.file.stat.mtime - a.file.stat.mtime);
        const top = matches.slice(0, limit);

        if (top.length === 0) {
            const emptyEl = this.bodyEl.createDiv({ cls: "hometab-rich-empty-state" });
            setIcon(emptyEl.createDiv({ cls: "hometab-empty-icon-badge" }), "history");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No memories for today" });
            emptyEl.createDiv({
                cls: "hometab-empty-guidance",
                text: `Notes from ${now.toLocaleString(undefined, { month: "short", day: "numeric" })} in previous years will appear here.`
            });
            return;
        }

        const listEl = this.bodyEl.createDiv({ cls: "hometab-recent-notes-list" });
        const frag = createFragment();
        for (const item of top) {
            const row = createDiv({ cls: "hometab-list-item" });
            const iconEl = row.createDiv({ cls: "hometab-list-item-icon" });
            setIcon(iconEl, "calendar-clock");

            const info = row.createDiv({ cls: "hometab-list-item-info" });
            info.createDiv({ text: item.file.basename, cls: "hometab-list-item-title" });
            info.createDiv({
                text: `${item.year} · ${item.yearsAgo}y ago`,
                cls: "hometab-list-item-meta"
            });

            row.addEventListener("click", () => void this.app.workspace.getLeaf(false).openFile(item.file));
            frag.appendChild(row);
        }
        listEl.appendChild(frag);
    }

    private extractNoteYmd(
        file: TFile,
        propKey: string,
        useFilename: boolean,
        useCtime: boolean
    ): { year: number; month: number; day: number } | null {
        const cache = this.app.metadataCache.getFileCache(file);
        const frontmatter: Record<string, unknown> | undefined = cache?.frontmatter;
        const rawProp = frontmatter?.[propKey];
        if (typeof rawProp === "string" || rawProp instanceof Date) {
            const parsed = this.parseDateStr(String(rawProp));
            if (parsed) return parsed;
        }

        if (useFilename) {
            const m = file.basename.match(/(\d{4})[-_](\d{2})[-_](\d{2})/);
            if (m) {
                return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
            }
        }

        if (useCtime && file.stat.ctime > 0) {
            const d = new Date(file.stat.ctime);
            return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
        }
        return null;
    }

    private parseDateStr(str: string): { year: number; month: number; day: number } | null {
        const m = str.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if (!m) return null;
        return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    }
}
