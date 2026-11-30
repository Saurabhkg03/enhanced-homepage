import { App, setIcon, TFile, TFolder } from "obsidian";
import { BaseWidget } from "./BaseWidget";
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

interface PersistedWordCachePayload {
    version: number;
    entries: Record<string, [number, number]>;
}

const WORD_CACHE_STORAGE_KEY = "enhanced-homepage:vault-word-cache";
const MAX_WORD_CACHE_ENTRIES = 5000;

const wordCountCache = new Map<string, { mtime: number; words: number }>();
let cacheHydrated = false;

function hydrateWordCache(app: App): void {
    if (cacheHydrated) return;
    cacheHydrated = true;
    try {
        const raw = app.loadLocalStorage(WORD_CACHE_STORAGE_KEY) as PersistedWordCachePayload | null;
        if (!raw || raw.version !== 1 || !raw.entries || typeof raw.entries !== "object") return;
        for (const [path, tuple] of Object.entries(raw.entries)) {
            if (Array.isArray(tuple) && tuple.length === 2 && typeof tuple[0] === "number" && typeof tuple[1] === "number") {
                wordCountCache.set(path, { mtime: tuple[0], words: tuple[1] });
                if (wordCountCache.size >= MAX_WORD_CACHE_ENTRIES) break;
            }
        }
    } catch {
        // Ignore corrupted localStorage payloads
    }
}

function setBoundedWordCache(path: string, mtime: number, words: number): void {
    if (wordCountCache.has(path)) {
        wordCountCache.delete(path);
    }
    wordCountCache.set(path, { mtime, words });
    if (wordCountCache.size > MAX_WORD_CACHE_ENTRIES) {
        const oldestKey = wordCountCache.keys().next().value;
        if (oldestKey !== undefined) {
            wordCountCache.delete(oldestKey);
        }
    }
}

function persistWordCache(app: App): void {
    try {
        const entries: Record<string, [number, number]> = {};
        for (const [path, entry] of wordCountCache.entries()) {
            entries[path] = [entry.mtime, entry.words];
        }
        const payload: PersistedWordCachePayload = { version: 1, entries };
        app.saveLocalStorage(WORD_CACHE_STORAGE_KEY, payload);
    } catch {
        // Ignore storage quota errors
    }
}

export class VaultStatsWidget extends BaseWidget {
    private renderSeq = 0;
    private unloaded = false;
    private loadingTimer: number | null = null;
    private hasRenderedOnce = false;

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
        if (this.loadingTimer !== null) {
            window.clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
        super.onunload();
    }

    refresh(changedPaths?: ReadonlySet<string>): void {
        if (!this.bodyEl) return;
        if (changedPaths) {
            for (const path of changedPaths) {
                const file = this.app.vault.getAbstractFileByPath(path);
                if (!(file instanceof TFile)) {
                    wordCountCache.delete(path);
                }
            }
        }
        void this.renderStats();
    }

    async render(): Promise<void> {
        this.hasRenderedOnce = false;
        await this.renderStats();
    }

    private async renderStats(): Promise<void> {
        this.unloaded = false;
        const seq = ++this.renderSeq;
        hydrateWordCache(this.app);

        const cfg = this.getPlacementConfig<VaultStatsConfig>();
        const cols = Math.max(2, Math.min(4, Number(cfg.columns) || 4));
        const excludes = (cfg.excludeFolders || []).map((f) => f.replace(/^\/+|\/+$/g, "")).filter(Boolean);
        const m = cfg.metrics || {};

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

        // Estimate words immediately from persisted/in-memory cache so cold starts don't block on "..."
        let cachedWordsSum = 0;
        let cachedHits = 0;
        for (const f of mdFiles) {
            const cached = wordCountCache.get(f.path);
            if (cached) {
                cachedWordsSum += cached.words;
                cachedHits++;
            }
        }
        const initialWordsValue =
            mdFiles.length === 0
                ? "0"
                : cachedHits > 0
                    ? formatCompact(cachedWordsSum)
                    : "...";

        this.bodyEl.empty();
        this.hasRenderedOnce = true;

        const grid = this.bodyEl.createDiv({ cls: "hometab-vstats-grid" });
        grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

        const tiles: Array<{ key: string; label: string; value: string; icon: string; color: string }> = [];
        if (m.notes !== false) tiles.push({ key: "notes", label: "Notes", value: formatCompact(mdFiles.length), icon: "file-text", color: "#3b82f6" });
        if (m.words !== false) tiles.push({ key: "words", label: "Words", value: initialWordsValue, icon: "align-left", color: "#8b5cf6" });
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
            if (tile.key === "words" && cachedHits > 0) {
                valEl.title = `${cachedWordsSum.toLocaleString()} words`;
            }
            card.createDiv({ text: tile.label, cls: "hometab-vstat-label" });
            if (tile.key === "words") wordsValueEl = valEl;
        }

        if (m.words !== false && wordsValueEl) {
            const { total, cacheMutated } = await this.reconcileTotalWords(mdFiles, seq);
            if (!this.unloaded && seq === this.renderSeq && wordsValueEl) {
                wordsValueEl.setText(formatCompact(total));
                wordsValueEl.title = `${total.toLocaleString()} words`;
            }
            if (cacheMutated) {
                persistWordCache(this.app);
            }
        }
    }

    private async reconcileTotalWords(files: TFile[], seq: number): Promise<{ total: number; cacheMutated: boolean }> {
        let total = 0;
        let cacheMutated = false;

        // Prune deleted paths when cache grows beyond current file list
        if (wordCountCache.size > files.length + 50) {
            const activePaths = new Set(files.map((f) => f.path));
            for (const key of wordCountCache.keys()) {
                if (!activePaths.has(key)) {
                    wordCountCache.delete(key);
                    cacheMutated = true;
                }
            }
        }

        let readsSinceYield = 0;
        for (let i = 0; i < files.length; i++) {
            if (this.unloaded || seq !== this.renderSeq) return { total, cacheMutated };
            const file = files[i];
            const cached = wordCountCache.get(file.path);
            if (cached && cached.mtime === file.stat.mtime) {
                // Touch LRU entry
                setBoundedWordCache(file.path, cached.mtime, cached.words);
                total += cached.words;
                continue;
            }
            if (readsSinceYield >= 20) {
                readsSinceYield = 0;
                await yieldToMain();
                if (this.unloaded || seq !== this.renderSeq) return { total, cacheMutated };
            }
            const text = await this.app.vault.cachedRead(file);
            readsSinceYield++;
            const count = countWords(text);
            setBoundedWordCache(file.path, file.stat.mtime, count);
            cacheMutated = true;
            total += count;
        }
        return { total, cacheMutated };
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
