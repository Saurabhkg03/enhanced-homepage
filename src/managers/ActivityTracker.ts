import { App, Component, TFile } from "obsidian";
import { SettingsManager } from "./SettingsManager";
import { ViewWithFile } from "../types/obsidian-internal";

const OPEN_SAVE_DELAY_MS = 4000;
const EDIT_THROTTLE_MS = 15000;

export class ActivityTracker extends Component {
    private app: App;
    private settingsManager: SettingsManager;
    private debounceTimer: number | null = null;
    private dirty = false;
    private unloaded = false;
    private lastDiskSaveAt = 0;
    private lastSavedEditedPath: string | null = null;

    constructor(app: App, settingsManager: SettingsManager) {
        super();
        this.app = app;
        this.settingsManager = settingsManager;
    }

    onload() {
        this.unloaded = false;
        this.app.workspace.onLayoutReady(async () => {
            await this.settingsManager.loadPromise;
            if (this.unloaded) return;

            this.registerEvent(
                this.app.workspace.on('file-open', (file: TFile | null) => {
                    if (file) {
                        this.trackFileOpen(file);
                    }
                })
            );

            this.registerEvent(
                this.app.vault.on('modify', (file) => {
                    if (file instanceof TFile) {
                        this.trackFileModify(file);
                    }
                })
            );

            this.registerEvent(
                this.app.workspace.on('quit', () => {
                    void this.flushSave();
                })
            );
        });
    }

    onunload() {
        this.unloaded = true;
        void this.flushSave();
    }

    private ensureData() {
        if (!this.settingsManager.settings.continueWorkingData) {
            this.settingsManager.settings.continueWorkingData = {};
        }
        return this.settingsManager.settings.continueWorkingData;
    }

    private trackFileOpen(file: TFile) {
        if (file.extension !== 'canvas' && file.extension !== 'md') return;

        const data = this.ensureData();
        const noteRef = {
            path: file.path,
            title: file.basename,
            timestamp: Date.now()
        };

        if (file.extension === 'canvas') {
            data.lastCanvas = noteRef;
        } else {
            data.lastOpenedNote = noteRef;
        }

        this.scheduleSave(OPEN_SAVE_DELAY_MS);
    }

    private trackFileModify(file: TFile) {
        if (file.extension !== 'md' && file.extension !== 'canvas') return;

        const data = this.ensureData();
        data.lastEditedNote = {
            path: file.path,
            title: file.basename,
            timestamp: Date.now()
        };

        // Throttle disk writes while typing in the same note; memory stays synced immediately
        const sameNote = this.lastSavedEditedPath === file.path;
        const sinceLastSave = Date.now() - this.lastDiskSaveAt;
        const delay = sameNote && sinceLastSave < EDIT_THROTTLE_MS
            ? Math.max(OPEN_SAVE_DELAY_MS, EDIT_THROTTLE_MS - sinceLastSave)
            : OPEN_SAVE_DELAY_MS;

        this.scheduleSave(delay);
    }

    private trackWorkspaceSession() {
        const data = this.ensureData();
        const leaves = [
            ...this.app.workspace.getLeavesOfType('markdown'),
            ...this.app.workspace.getLeavesOfType('canvas'),
        ];

        const tabs: { path: string; title: string; type: string }[] = [];
        for (const leaf of leaves) {
            let file: TFile | null = (leaf.view as ViewWithFile).file ?? null;
            if (!file) {
                const stateFile = leaf.getViewState()?.state?.file;
                if (typeof stateFile === "string") {
                    const resolved = this.app.vault.getAbstractFileByPath(stateFile);
                    if (resolved instanceof TFile) file = resolved;
                }
            }
            if (file) {
                tabs.push({ path: file.path, title: file.basename, type: file.extension });
            }
        }

        if (tabs.length > 0) {
            data.lastWorkspace = {
                timestamp: Date.now(),
                tabsCount: tabs.length,
                tabs
            };
        }
    }

    private scheduleSave(delayMs: number) {
        this.dirty = true;
        if (this.debounceTimer !== null) {
            window.clearTimeout(this.debounceTimer);
        }
        this.debounceTimer = window.setTimeout(() => {
            this.debounceTimer = null;
            void this.flushSave();
        }, delayMs);
    }

    private async flushSave() {
        if (this.debounceTimer !== null) {
            window.clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
        }
        if (!this.dirty || !this.settingsManager.settings) return;

        this.dirty = false;
        this.trackWorkspaceSession();
        this.lastDiskSaveAt = Date.now();
        this.lastSavedEditedPath = this.settingsManager.settings.continueWorkingData?.lastEditedNote?.path ?? null;
        await this.settingsManager.saveSettings(true);
    }
}
