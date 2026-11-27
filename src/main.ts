import { Plugin, WorkspaceLeaf } from "obsidian";
import { HomeView } from "./views/HomeView";
import { VIEW_TYPE_HOMETAB } from "./constants";
import { SettingsManager } from "./managers/SettingsManager";
import { EnhancedHometabSettingTab } from "./views/SettingsTab";
import { ActivityTracker } from "./managers/ActivityTracker";
import { PomodoroManager } from "./managers/PomodoroManager";

export default class EnhancedHometabPlugin extends Plugin {
    public settingsManager: SettingsManager;
    public activityTracker: ActivityTracker;
    public pomodoroManager: PomodoroManager;

    onload() {
        this.settingsManager = new SettingsManager(this);
        this.settingsManager.loadPromise = this.settingsManager.loadSettings();

        this.activityTracker = new ActivityTracker(this.app, this.settingsManager);
        this.addChild(this.activityTracker);

        this.pomodoroManager = new PomodoroManager(this.app, this.settingsManager);
        this.addChild(this.pomodoroManager);

        this.registerView(
            VIEW_TYPE_HOMETAB,
            (leaf: WorkspaceLeaf) => new HomeView(leaf, this)
        );

        this.addRibbonIcon("home", "Open homepage", () => {
            void this.activateView();
        });

        this.addCommand({
            id: "open",
            name: "Open homepage",
            callback: () => {
                void this.activateView();
            }
        });

        this.addSettingTab(new EnhancedHometabSettingTab(this.app, this));

        this.app.workspace.onLayoutReady(() => {
            void this.registerLayoutObserver();
        });
    }

    private async registerLayoutObserver() {
        await this.settingsManager.loadPromise;

        this.registerEvent(
            this.app.workspace.on("active-leaf-change", (leaf) => {
                if (
                    this.settingsManager.settings.replaceNewTabs &&
                    leaf &&
                    leaf.getRoot() === this.app.workspace.rootSplit &&
                    leaf.view?.getViewType() === "empty"
                ) {
                    void leaf.setViewState({ type: VIEW_TYPE_HOMETAB, active: true });
                }
            })
        );

        let openedOnStartup = false;
        if (this.settingsManager.settings.replaceNewTabs) {
            const activeLeaf = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit);
            const leaves = this.app.workspace.getLeavesOfType("empty");
            for (const leaf of leaves) {
                if (leaf.getRoot() !== this.app.workspace.rootSplit) continue;
                const isCurrent = leaf === activeLeaf;
                if (isCurrent || (!leaf.isDeferred && leaf.view?.containerEl?.isShown())) {
                    await leaf.setViewState({ type: VIEW_TYPE_HOMETAB, active: isCurrent });
                    openedOnStartup = true;
                }
            }
        }

        if (this.settingsManager.settings.openOnStartup && !openedOnStartup) {
            const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_HOMETAB);
            if (existing.length === 0) {
                await this.activateView(this.settingsManager.settings.openInNewTab);
            }
        }

        void this.settingsManager.migrateBase64Wallpapers();
    }

    onunload() {
        // Child components (ActivityTracker, PomodoroManager) unload automatically
    }

    async activateView(forceNewTab?: boolean) {
        const { workspace } = this.app;
        const useNewTab = forceNewTab ?? this.settingsManager.settings.openInNewTab;

        let leaf: WorkspaceLeaf | null = null;
        const leaves = workspace.getLeavesOfType(VIEW_TYPE_HOMETAB);

        if (leaves.length > 0) {
            leaf = leaves[0];
        } else {
            leaf = workspace.getLeaf(useNewTab ? "tab" : false);
            await leaf.setViewState({ type: VIEW_TYPE_HOMETAB, active: true });
        }

        void workspace.revealLeaf(leaf);
    }
}
