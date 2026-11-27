import { ItemView, WorkspaceLeaf } from "obsidian";
import { VIEW_TYPE_HOMETAB, VIEW_TITLE_HOMETAB } from "../constants";
import { DashboardEngine } from "../managers/DashboardEngine";
import EnhancedHometabPlugin from "../main";

export class HomeView extends ItemView {
    private dashboardEngine: DashboardEngine | null = null;
    private plugin: EnhancedHometabPlugin;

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

    async onOpen() {
        const container = this.contentEl;
        container.empty();

        await this.plugin.settingsManager.loadPromise;

        if (this.dashboardEngine) {
            this.removeChild(this.dashboardEngine);
            this.dashboardEngine = null;
        }

        this.dashboardEngine = new DashboardEngine(
            this.app,
            container,
            this.plugin.settingsManager,
            this.plugin.pomodoroManager
        );
        this.addChild(this.dashboardEngine);
    }

    async onClose() {
        if (this.dashboardEngine) {
            this.removeChild(this.dashboardEngine);
            this.dashboardEngine = null;
        }
        this.contentEl.empty();
    }
}
