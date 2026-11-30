import { ItemView, WorkspaceLeaf } from "obsidian";
import { VIEW_TYPE_HOMETAB, VIEW_TITLE_HOMETAB } from "../constants";
import { DashboardEngine } from "../managers/DashboardEngine";
import EnhancedHometabPlugin from "../main";

export class HomeView extends ItemView {
    private dashboardEngine: DashboardEngine | null = null;
    private plugin: EnhancedHometabPlugin;
    private openPromise: Promise<void> | null = null;
    private lifecycleId = 0;

    constructor(leaf: WorkspaceLeaf, plugin: EnhancedHometabPlugin) {
        super(leaf);
        this.plugin = plugin;
    }

    getViewType() {
        return VIEW_TYPE_HOMETAB;
    }

    getDisplayText() {
        return VIEW_TITLE_HOMETAB;
    }

    getIcon(): string {
        return "home";
    }

    async onOpen(): Promise<void> {
        if (this.openPromise) return this.openPromise;

        const lifecycleId = this.lifecycleId;
        const mountDashboard = () => {
            if (lifecycleId !== this.lifecycleId) return;

            if (this.dashboardEngine) {
                this.removeChild(this.dashboardEngine);
                this.dashboardEngine = null;
            }

            // Keep the existing view intact until settings are ready. This
            // avoids a blank frame when Obsidian reopens or restores the leaf.
            this.contentEl.empty();
            this.dashboardEngine = new DashboardEngine(
                this.app,
                this.contentEl,
                this.plugin.settingsManager,
                this.plugin.pomodoroManager
            );
            this.addChild(this.dashboardEngine);
        };

        // Render synchronously on frame 1 when cached boot settings are already available
        if (this.plugin.settingsManager.hasBootSettings) {
            mountDashboard();
            return;
        }

        const openPromise = (async () => {
            await this.plugin.settingsManager.loadPromise;
            mountDashboard();
        })();
        this.openPromise = openPromise;

        try {
            await openPromise;
        } finally {
            if (this.openPromise === openPromise) this.openPromise = null;
        }
    }

    async onClose() {
        this.lifecycleId++;
        this.openPromise = null;
        if (this.dashboardEngine) {
            this.removeChild(this.dashboardEngine);
            this.dashboardEngine = null;
        }
        this.contentEl.empty();
    }
}
