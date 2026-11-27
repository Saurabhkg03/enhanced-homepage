import { Plugin } from "obsidian";
import { WorkspaceWithCustomEvents } from "../types/obsidian-internal";
import {
    DashboardPage,
    DEFAULT_POMODORO_STATE,
    DEFAULT_SETTINGS,
    EnhancedHometabSettings
} from "../types/settings";
import { WidgetKind, WidgetPlacement } from "../types/widget";
import {
    createDefaultPage,
    createWidgetPlacement,
    generateUid,
    WIDGET_CATALOG
} from "../widgets/WidgetCatalog";
import {
    DEFAULT_GRID_GAP,
    DEFAULT_MAX_CONTENT_WIDTH,
    DEFAULT_ROW_HEIGHT,
    GRID_COLUMNS,
    MAX_GRID_GAP,
    MAX_ROW_HEIGHT,
    MIN_GRID_GAP,
    MIN_ROW_HEIGHT
} from "../constants";
import { cloneRecord, isRecord } from "../utils/data";

const LEGACY_SIZES: Partial<Record<WidgetKind, { w: number; h: number }>> = {
    "quick-actions": { w: 12, h: 3 },
    "continue-working": { w: 12, h: 5 },
    "recent-notes": { w: 4, h: 6 },
    "daily-note": { w: 4, h: 6 },
    "pinned": { w: 4, h: 6 },
    "tags": { w: 4, h: 5 },
    "backlinks": { w: 4, h: 5 }
};

export class SettingsManager {
    private plugin: Plugin;
    public settings: EnhancedHometabSettings;
    public loadPromise: Promise<void>;
    public setupModalShown = false;
    private pendingSave: Promise<void> = Promise.resolve();

    constructor(plugin: Plugin) {
        this.plugin = plugin;
    }

    async loadSettings() {
        const loadedData = (await this.plugin.loadData()) as Partial<EnhancedHometabSettings> | null | undefined;
        this.settings = { ...DEFAULT_SETTINGS, ...(loadedData ?? {}) };

        if (loadedData && typeof loadedData.hasCompletedSetup !== "boolean") {
            // Existing users upgrading from earlier versions skip first-run onboarding
            this.settings.hasCompletedSetup = true;
        }

        if (loadedData?.widgets) {
            this.settings.widgets = { ...DEFAULT_SETTINGS.widgets, ...loadedData.widgets };
        }
        this.settings.pomodoroState = {
            ...DEFAULT_POMODORO_STATE,
            ...(loadedData?.pomodoroState || {}),
            dailyStats: { ...(loadedData?.pomodoroState?.dailyStats || {}) }
        };
        this.settings.habitData = {
            records: { ...(loadedData?.habitData?.records || {}) }
        };

        this.settings.rowHeight = clamp(this.settings.rowHeight ?? DEFAULT_ROW_HEIGHT, MIN_ROW_HEIGHT, MAX_ROW_HEIGHT);
        this.settings.gridGap = clamp(this.settings.gridGap ?? DEFAULT_GRID_GAP, MIN_GRID_GAP, MAX_GRID_GAP);
        this.settings.maxContentWidth = Math.max(0, Number(this.settings.maxContentWidth ?? DEFAULT_MAX_CONTENT_WIDTH) || 0);

        // Migrate legacy single-page widgetOrder -> multi-page 12-column structure
        if (!Array.isArray(this.settings.pages) || this.settings.pages.length === 0) {
            if (loadedData && Array.isArray(loadedData.widgetOrder) && loadedData.widgetOrder.length > 0) {
                this.settings.pages = [this.migrateLegacyPage(loadedData)];
                this.settings.activePageId = this.settings.pages[0].id;
            } else {
                const defaultPage = createDefaultPage("Home", "default");
                this.settings.pages = [defaultPage];
                this.settings.activePageId = defaultPage.id;
            }
            await this.saveSettings(true);
        } else {
            this.sanitizePages(this.settings.pages);
            if (!this.settings.layoutSchemaVersion || this.settings.layoutSchemaVersion < 2) {
                // Upgrade v1 migrated default 6-col backlinks/tags back to balanced 3-per-row (w: 4)
                for (const page of this.settings.pages) {
                    for (const w of page.widgets) {
                        if (w.id === "backlinks_migrated" && w.w === 6) w.w = 4;
                        if (w.id === "tags_migrated" && w.w === 6) w.w = 4;
                    }
                }
                this.settings.layoutSchemaVersion = 2;
                await this.saveSettings(true);
            }
            if (!this.settings.pages.some((p) => p.id === this.settings.activePageId)) {
                this.settings.activePageId = this.settings.pages[0].id;
            }
        }
    }

    private migrateLegacyPage(loadedData: Partial<EnhancedHometabSettings>): DashboardPage {
        const order = loadedData.widgetOrder || [];
        const widgetSettings = loadedData.widgets || {};
        const placements: WidgetPlacement[] = [];

        const seen = new Set<string>();
        const allIds = [...order, ...Object.keys(widgetSettings)];

        for (const rawId of allIds) {
            if (seen.has(rawId)) continue;
            seen.add(rawId);

            if (!(rawId in WIDGET_CATALOG)) continue;
            if (widgetSettings[rawId]?.enabled === false) continue;

            const kind = rawId as WidgetKind;
            const size = LEGACY_SIZES[kind];
            placements.push(
                createWidgetPlacement(kind, {
                    id: `${kind}_migrated`,
                    w: size?.w,
                    h: size?.h
                })
            );
        }

        if (placements.length === 0) {
            return createDefaultPage("Home", "default");
        }

        return {
            id: "default",
            name: "Home",
            widgets: placements
        };
    }

    private sanitizePages(pages: DashboardPage[]) {
        for (const page of pages) {
            if (!page.id) page.id = generateUid("page");
            if (!page.name) page.name = "Untitled Page";
            if (!Array.isArray(page.widgets)) page.widgets = [];
            page.widgets = page.widgets
                .filter((w) => w && w.kind in WIDGET_CATALOG)
                .map((w) => {
                    const entry = WIDGET_CATALOG[w.kind];
                    return {
                        id: w.id || generateUid(w.kind),
                        kind: w.kind,
                        title: w.title,
                        w: clamp(Number(w.w) || entry.defaultW, entry.minW, GRID_COLUMNS),
                        h: clamp(Number(w.h) || entry.defaultH, entry.minH, 24),
                        config: { ...entry.defaultConfig(), ...(w.config || {}) }
                    };
                });
        }
    }

    public getActivePage(): DashboardPage {
        const pages = this.settings.pages;
        const found = pages.find((p) => p.id === this.settings.activePageId);
        if (found) return found;
        if (pages.length === 0) {
            const fallback = createDefaultPage("Home", "default");
            pages.push(fallback);
            this.settings.activePageId = fallback.id;
            return fallback;
        }
        this.settings.activePageId = pages[0].id;
        return pages[0];
    }

    public async setActivePage(pageId: string, silent = false) {
        if (this.settings.pages.some((p) => p.id === pageId)) {
            this.settings.activePageId = pageId;
            await this.saveSettings(silent);
        }
    }

    public async addPage(name: string, useDefaultWidgets = false): Promise<DashboardPage> {
        const id = generateUid("page");
        const page: DashboardPage = useDefaultWidgets
            ? createDefaultPage(name, id)
            : { id, name, widgets: [] };
        this.settings.pages.push(page);
        this.settings.activePageId = page.id;
        await this.saveSettings();
        return page;
    }

    public async addDefaultPage(): Promise<DashboardPage> {
        const base = "Home";
        let idx = 1;
        let name = base;
        const existingNames = new Set(this.settings.pages.map((p) => p.name));
        while (existingNames.has(name)) {
            idx++;
            name = `${base} ${idx}`;
        }
        return this.addPage(name, true);
    }

    public async renamePage(pageId: string, newName: string) {
        const page = this.settings.pages.find((p) => p.id === pageId);
        if (!page || !newName.trim()) return;
        page.name = newName.trim();
        await this.saveSettings();
    }

    public async duplicatePage(pageId: string): Promise<DashboardPage | null> {
        const src = this.settings.pages.find((p) => p.id === pageId);
        if (!src) return null;
        const copy: DashboardPage = {
            id: generateUid("page"),
            name: `${src.name} (Copy)`,
            icon: src.icon,
            widgets: src.widgets.map((w) => ({
                ...w,
                id: generateUid(w.kind),
                config: cloneRecord(w.config || {})
            }))
        };
        const idx = this.settings.pages.indexOf(src);
        this.settings.pages.splice(idx + 1, 0, copy);
        this.settings.activePageId = copy.id;
        await this.saveSettings();
        return copy;
    }

    public async movePage(pageId: string, delta: -1 | 1) {
        const idx = this.settings.pages.findIndex((p) => p.id === pageId);
        if (idx === -1) return;
        const targetIdx = idx + delta;
        if (targetIdx < 0 || targetIdx >= this.settings.pages.length) return;
        const [moved] = this.settings.pages.splice(idx, 1);
        this.settings.pages.splice(targetIdx, 0, moved);
        await this.saveSettings();
    }

    public async reorderPage(fromId: string, toId: string) {
        if (fromId === toId) return;
        const fromIdx = this.settings.pages.findIndex((p) => p.id === fromId);
        const toIdx = this.settings.pages.findIndex((p) => p.id === toId);
        if (fromIdx === -1 || toIdx === -1) return;
        const [moved] = this.settings.pages.splice(fromIdx, 1);
        this.settings.pages.splice(toIdx, 0, moved);
        await this.saveSettings();
    }

    public async deletePage(pageId: string) {
        if (this.settings.pages.length <= 1) return;
        const idx = this.settings.pages.findIndex((p) => p.id === pageId);
        if (idx === -1) return;
        this.settings.pages.splice(idx, 1);
        if (this.settings.activePageId === pageId) {
            const next = this.settings.pages[Math.min(idx, this.settings.pages.length - 1)];
            this.settings.activePageId = next.id;
        }
        await this.saveSettings();
    }

    public exportLayoutJson(): string {
        const payload = {
            version: 1,
            exportedAt: new Date().toISOString(),
            activePageId: this.settings.activePageId,
            rowHeight: this.settings.rowHeight,
            gridGap: this.settings.gridGap,
            maxContentWidth: this.settings.maxContentWidth,
            alwaysShowPageTabs: this.settings.alwaysShowPageTabs,
            pages: this.settings.pages
        };
        return JSON.stringify(payload, null, 2);
    }

    public async importLayoutJson(rawJson: string): Promise<{ ok: boolean; error?: string; pagesCount?: number }> {
        try {
            const parsed = JSON.parse(rawJson) as unknown;
            if (!isRecord(parsed)) {
                return { ok: false, error: "Invalid JSON object." };
            }

            let pages: DashboardPage[] | null = null;
            if (Array.isArray(parsed.pages) && parsed.pages.length > 0) {
                pages = parsed.pages as DashboardPage[];
            } else if (Array.isArray(parsed.widgets)) {
                const name = typeof parsed.name === "string" ? parsed.name : "Imported Page";
                pages = [{ id: generateUid("page"), name, widgets: parsed.widgets as WidgetPlacement[] }];
            }

            if (!pages || pages.length === 0) {
                return { ok: false, error: "No valid pages found in JSON." };
            }

            this.sanitizePages(pages);
            this.settings.pages = pages;
            const activePageId = parsed.activePageId;
            this.settings.activePageId =
                typeof activePageId === "string" && pages.some((p) => p.id === activePageId)
                    ? activePageId
                    : pages[0].id;

            if (typeof parsed.rowHeight === "number") {
                this.settings.rowHeight = clamp(parsed.rowHeight, MIN_ROW_HEIGHT, MAX_ROW_HEIGHT);
            }
            if (typeof parsed.gridGap === "number") {
                this.settings.gridGap = clamp(parsed.gridGap, MIN_GRID_GAP, MAX_GRID_GAP);
            }
            if (typeof parsed.maxContentWidth === "number") {
                this.settings.maxContentWidth = Math.max(0, parsed.maxContentWidth);
            }
            if (typeof parsed.alwaysShowPageTabs === "boolean") {
                this.settings.alwaysShowPageTabs = parsed.alwaysShowPageTabs;
            }

            await this.saveSettings();
            return { ok: true, pagesCount: pages.length };
        } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : "Failed to parse JSON." };
        }
    }

    async saveSettings(silent = false) {
        this.pendingSave = this.pendingSave
            .catch(() => {})
            .then(() => this.plugin.saveData(this.settings));
        await this.pendingSave;
        if (!silent) {
            (this.plugin.app.workspace as WorkspaceWithCustomEvents).trigger("enhanced-homepage:settings-updated");
        }
    }

    public getWallpaperDir(): string {
        const pluginDir =
            this.plugin.manifest.dir ||
            `${this.plugin.app.vault.configDir}/plugins/${this.plugin.manifest.id}`;
        return `${pluginDir}/wallpapers`;
    }

    async migrateBase64Wallpapers() {
        if (!this.settings) return;
        const adapter = this.plugin.app.vault.adapter;
        const wallpaperDir = this.getWallpaperDir();
        let migrated = false;

        const extractDataUrl = async (url: string, suffix: string): Promise<string> => {
            const match = url.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/s);
            if (!match) return url;

            const rawSubtype = match[1].toLowerCase();
            const ext = rawSubtype === "jpeg" ? "jpg" : rawSubtype === "svg+xml" ? "svg" : rawSubtype;
            const base64 = match[2].replace(/\s+/g, "");
            const binaryStr = atob(base64);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }

            if (!(await adapter.exists(wallpaperDir))) {
                await adapter.mkdir(wallpaperDir);
            }

            const filePath = `${wallpaperDir}/wallpaper_${Date.now()}_${suffix}.${ext}`;
            await adapter.writeBinary(filePath, bytes.buffer);
            migrated = true;
            return `local:${filePath}`;
        };

        const cache = new Map<string, string>();

        if (this.settings.backgroundImage?.startsWith("data:image/")) {
            const localRef = await extractDataUrl(this.settings.backgroundImage, "bg");
            cache.set(this.settings.backgroundImage, localRef);
            this.settings.backgroundImage = localRef;
        }

        if (Array.isArray(this.settings.recentWallpapers)) {
            for (let i = 0; i < this.settings.recentWallpapers.length; i++) {
                const wp = this.settings.recentWallpapers[i];
                if (wp?.startsWith("data:image/")) {
                    const existing = cache.get(wp);
                    if (existing) {
                        this.settings.recentWallpapers[i] = existing;
                    } else {
                        const localRef = await extractDataUrl(wp, String(i));
                        cache.set(wp, localRef);
                        this.settings.recentWallpapers[i] = localRef;
                    }
                }
            }
        }

        if (migrated) {
            await this.saveSettings(true);
        }
    }

    get<K extends keyof EnhancedHometabSettings>(key: K): EnhancedHometabSettings[K] {
        return this.settings[key];
    }
}

function clamp(n: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, n));
}
