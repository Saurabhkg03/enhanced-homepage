import { BaseWidget } from "./BaseWidget";
import { setIcon, TFile, TFolder } from "obsidian";
import { yieldToMain } from "../utils/performance";
import { MetadataCacheWithTags } from "../types/obsidian-internal";

interface VaultStatsConfig {
    columns?: number;
    excludeFolders?: string[];
    vaultFoundingDate?: string;
    metrics?: {
        notes?: boolean;
        tags?: boolean;
        words?: boolean;
        attachments?: boolean;
        folders?: boolean;
        vaultAge?: boolean;
        createdToday?: boolean;
        modifiedWeek?: boolean;
    };
}

const wordCountCache = new Map<string, { mtime: number; words: number }>();

export class VaultStatsWidget extends BaseWidget {
    private renderSeq = 0;
    private unloaded = false;

    constructor() {
        super({
            id: "vault-stats",
            kind: "vault-stats",
            name: "Vault Statistics",
            description: "Notes, tags, word count, attachments, folders, and activity metrics",
            icon: "bar-chart-3",
            defaultW: 6,
            defaultH: 5,
            minW: 3,
            minH: 3
        });
    }

    onunload(): void {
        this.unloaded = true;
        this.renderSeq++;
        super.onunload();
    }

    async render(): Promise<void> {
        this.unloaded = false;
        const seq = ++this.renderSeq;
        const cfg = this.getPlacementConfig<VaultStatsConfig>();
        const cols = Math.max(2, Math.min(4, Number(cfg.columns) || 4));
        const excludes = (cfg.excludeFolders || []).map((f) => f.replace(/^\/+|\/+$/g, "")).filter(Boolean);
        const m = cfg.metrics || {};

        this.showLoading("Calculating vault statistics...");
        await yieldToMain();

        const isExcluded = (path: string) =>
            excludes.some((exc) => path === exc || path.startsWith(exc + "/"));

        const allLoaded = this.app.vault.getAllLoadedFiles();
        const mdFiles: TFile[] = [];
        let attachments = 0;
        let folders = 0;

        for (const f of allLoaded) {
            if (f.path === "/") continue;
            if (isExcluded(f.path)) continue;
            if (f instanceof TFolder) {
                folders++;
            } else if (f instanceof TFile) {
                if (f.extension === "md") mdFiles.push(f);
                else attachments++;
            }
        }

        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

        let createdToday = 0;
        let modifiedWeek = 0;
        let earliestCtime = Infinity;

        for (const f of mdFiles) {
            if (f.stat.ctime >= startOfToday) createdToday++;
            if (f.stat.mtime >= weekAgo) modifiedWeek++;
            if (f.stat.ctime > 0 && f.stat.ctime < earliestCtime) earliestCtime = f.stat.ctime;
        }

        let vaultAgeDays = 0;
        if (cfg.vaultFoundingDate) {
            const dm = cfg.vaultFoundingDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (dm) {
                const origin = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3])).getTime();
                vaultAgeDays = Math.max(1, Math.floor((Date.now() - origin) / 86400000) + 1);
            }
        }
        if (vaultAgeDays === 0 && Number.isFinite(earliestCtime)) {
            vaultAgeDays = Math.max(1, Math.floor((Date.now() - earliestCtime) / 86400000) + 1);
        }

        const tagsCount = Object.keys((this.app.metadataCache as MetadataCacheWithTags).getTags?.() || {}).length;

        const grid = this.bodyEl.createDiv({ cls: "hometab-vstats-grid" });
        grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

        const tiles: Array<{ key: string; label: string; value: string; icon: string; color: string }> = [];
        if (m.notes !== false) tiles.push({ key: "notes", label: "Notes", value: formatCompact(mdFiles.length), icon: "file-text", color: "#3b82f6" });
        if (m.words !== false) tiles.push({ key: "words", label: "Words", value: "...", icon: "align-left", color: "#8b5cf6" });
        if (m.tags !== false) tiles.push({ key: "tags", label: "Tags", value: formatCompact(tagsCount), icon: "tag", color: "#ec4899" });
        if (m.attachments !== false) tiles.push({ key: "attachments", label: "Attachments", value: formatCompact(attachments), icon: "paperclip", color: "#f59e0b" });
        if (m.folders !== false) tiles.push({ key: "folders", label: "Folders", value: formatCompact(folders), icon: "folder", color: "#10b981" });
        if (m.vaultAge !== false) tiles.push({ key: "vaultAge", label: "Vault Age", value: `${vaultAgeDays}d`, icon: "calendar-heart", color: "#06b6d4" });
        if (m.createdToday !== false) tiles.push({ key: "createdToday", label: "Created Today", value: String(createdToday), icon: "sparkles", color: "#22c55e" });
        if (m.modifiedWeek !== false) tiles.push({ key: "modifiedWeek", label: "Edited (7d)", value: formatCompact(modifiedWeek), icon: "edit-3", color: "#f97316" });

        let wordsValueEl: HTMLElement | null = null;
        for (const tile of tiles) {
            const card = grid.createDiv({ cls: "hometab-vstat-tile" });
            card.style.setProperty("--vstat-color", tile.color);
            const iconWrap = card.createDiv({ cls: "hometab-vstat-icon" });
            setIcon(iconWrap, tile.icon);
            const valEl = card.createDiv({ text: tile.value, cls: "hometab-vstat-value" });
            card.createDiv({ text: tile.label, cls: "hometab-vstat-label" });
            if (tile.key === "words") wordsValueEl = valEl;
        }

        if (m.words !== false && wordsValueEl) {
            const totalWords = await this.computeTotalWords(mdFiles, seq);
            if (!this.unloaded && seq === this.renderSeq && wordsValueEl) {
                wordsValueEl.setText(formatCompact(totalWords));
                wordsValueEl.title = `${totalWords.toLocaleString()} words`;
            }
        }
    }

    private async computeTotalWords(files: TFile[], seq: number): Promise<number> {
        let total = 0;
        for (let i = 0; i < files.length; i++) {
            if (this.unloaded || seq !== this.renderSeq) return total;
            const file = files[i];
            const cached = wordCountCache.get(file.path);
            if (cached && cached.mtime === file.stat.mtime) {
                total += cached.words;
                continue;
            }
            if (i > 0 && i % 20 === 0) {
                await yieldToMain();
                if (this.unloaded || seq !== this.renderSeq) return total;
            }
            const text = await this.app.vault.cachedRead(file);
            const count = countWords(text);
            wordCountCache.set(file.path, { mtime: file.stat.mtime, words: count });
            total += count;
        }
        return total;
    }
}

function countWords(text: string): number {
    const trimmed = text.trim();
    if (!trimmed) return 0;
    const cjk = (trimmed.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    const latin = trimmed
        .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
    return cjk + latin;
}

function formatCompact(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
    return n.toLocaleString();
}
