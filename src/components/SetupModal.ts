import { App, Modal, Notice, Setting, setIcon } from "obsidian";
import { SettingsManager } from "../managers/SettingsManager";
import {
    GRADIENT_PRESETS,
    resolveWallpaperUrl,
    saveUploadedWallpaper,
    SCENIC_PRESETS
} from "../utils/wallpapers";

export class SetupModal extends Modal {
    private settingsManager: SettingsManager;
    private onComplete: () => void;
    private saved = false;

    private draftName: string;
    private draftBg: string;
    private draftOpacity: number;
    private draftGlass: boolean;
    private draftOpenOnStartup: boolean;
    private draftOpenInNewTab: boolean;
    private draftReplaceNewTabs: boolean;
    private draftShowDate: boolean;
    private draftShowSearch: boolean;

    constructor(app: App, settingsManager: SettingsManager, onComplete: () => void) {
        super(app);
        this.settingsManager = settingsManager;
        this.onComplete = onComplete;

        const s = settingsManager.settings;
        this.draftName = s.greetingName || "User";
        this.draftBg = s.backgroundImage || "preset:scenic-7";
        this.draftOpacity = s.backgroundOpacity ?? 0.65;
        this.draftGlass = s.enableGlassmorphism ?? true;
        this.draftOpenOnStartup = s.openOnStartup !== false;
        this.draftOpenInNewTab = s.openInNewTab !== false;
        this.draftReplaceNewTabs = s.replaceNewTabs !== false;
        this.draftShowDate = s.showDate !== false;
        this.draftShowSearch = s.showSearchBar !== false;
    }

    onOpen(): void {
        const { contentEl, containerEl } = this;
        containerEl.addClass("hometab-setup-modal-wrapper");
        contentEl.empty();
        contentEl.addClass("hometab-setup-modal");

        const header = contentEl.createDiv({ cls: "hometab-setup-header" });
        const iconBadge = header.createDiv({ cls: "hometab-setup-logo-badge" });
        setIcon(iconBadge, "home");
        header.createEl("h2", { text: "Welcome to Enhanced Homepage", cls: "hometab-prompt-title" });
        header.createEl("p", {
            text: "Quickly personalize your workspace. You can change any of these later in settings.",
            cls: "hometab-prompt-subtitle"
        });

        const body = contentEl.createDiv({ cls: "hometab-setup-body" });

        new Setting(body)
            .setName("Your name")
            .setDesc("Displayed in the dashboard greeting")
            .addText((text) =>
                text
                    .setPlaceholder("User")
                    .setValue(this.draftName)
                    .onChange((val) => {
                        this.draftName = val;
                    })
            );

        // Built-in Gradient & Scenic Wallpapers
        body.createDiv({ text: "Gradient themes", cls: "hometab-config-section-label" });
        const presetGrid = body.createDiv({ cls: "hometab-setup-presets" });

        body.createDiv({ text: "Default wallpapers", cls: "hometab-config-section-label" });
        const scenicGrid = body.createDiv({ cls: "hometab-setup-scenic-grid" });

        const presetCards: HTMLElement[] = [];
        const customPreviewRow = body.createDiv({ cls: "hometab-setup-media-row" });

        const syncActivePreset = () => {
            for (const card of presetCards) {
                card.toggleClass("is-active", card.getAttribute("data-preset-id") === this.draftBg);
            }
        };

        for (const preset of GRADIENT_PRESETS) {
            const card = presetGrid.createDiv({
                cls: "hometab-setup-preset-card",
                attr: { "data-preset-id": preset.id }
            });
            const swatch = card.createDiv({ cls: "hometab-setup-preset-swatch" });
            if (preset.id === "preset:none") {
                swatch.addClass("is-none");
                setIcon(swatch, "ban");
            } else {
                swatch.setCssStyles({ backgroundImage: preset.css });
            }
            card.createSpan({ text: preset.name, cls: "hometab-setup-preset-label" });
            card.addEventListener("click", () => {
                this.draftBg = preset.id;
                syncActivePreset();
                renderCustomPreview();
            });
            presetCards.push(card);
        }

        for (const scenic of SCENIC_PRESETS) {
            const card = scenicGrid.createDiv({
                cls: "hometab-setup-preset-card is-scenic",
                attr: { "data-preset-id": scenic.id, title: scenic.name }
            });
            const swatch = card.createDiv({ cls: "hometab-setup-preset-swatch" });
            if (scenic.imageUrl) {
                swatch.setCssStyles({ backgroundImage: `url("${scenic.imageUrl}")` });
            }
            card.addEventListener("click", () => {
                this.draftBg = scenic.id;
                syncActivePreset();
                renderCustomPreview();
            });
            presetCards.push(card);
        }

        // Custom URL + Local Media Uploader (matching 3-dot menu picker)
        const mediaSetting = new Setting(body)
            .setName("Custom image or media upload")
            .setDesc("Paste an image URL or upload an image from your device");

        let urlInputEl: HTMLInputElement | null = null;
        mediaSetting.addText((text) => {
            urlInputEl = text.inputEl;
            text
                .setPlaceholder("https://...")
                .setValue(this.draftBg.startsWith("preset:") || this.draftBg.startsWith("local:") ? "" : this.draftBg)
                .onChange((val) => {
                    const trimmed = val.trim();
                    if (trimmed) {
                        this.draftBg = trimmed;
                        syncActivePreset();
                        renderCustomPreview();
                    }
                });
        });

        const fileInput = customPreviewRow.createEl("input", {
            type: "file",
            attr: { accept: "image/*" },
            cls: "hometab-wallpaper-file-input hidden"
        });

        mediaSetting.addButton((btn) =>
            btn
                .setIcon("image-plus")
                .setTooltip("Upload from media")
                .onClick(() => fileInput.click())
        );

        const previewThumb = customPreviewRow.createDiv({ cls: "hometab-setup-custom-preview hidden" });

        const renderCustomPreview = () => {
            if (!this.draftBg || this.draftBg.startsWith("preset:")) {
                previewThumb.addClass("hidden");
                previewThumb.setCssStyles({ backgroundImage: "" });
                return;
            }
            const resolved = resolveWallpaperUrl(this.draftBg, this.app.vault.adapter);
            if (!resolved) {
                previewThumb.addClass("hidden");
                return;
            }
            previewThumb.removeClass("hidden");
            previewThumb.setCssStyles({ backgroundImage: `url("${resolved}")` });
        };

        fileInput.addEventListener("change", (e) => {
            const files = (e.target as HTMLInputElement).files;
            if (!files || files.length === 0) return;
            void (async () => {
                try {
                    const localRef = await saveUploadedWallpaper(
                        this.app.vault.adapter,
                        this.settingsManager.getWallpaperDir(),
                        files[0]
                    );
                    this.draftBg = localRef;
                    if (urlInputEl) urlInputEl.value = "";
                    const recents = this.settingsManager.settings.recentWallpapers || [];
                    this.settingsManager.settings.recentWallpapers = [
                        localRef,
                        ...recents.filter((w) => w !== localRef)
                    ].slice(0, 9);
                    syncActivePreset();
                    renderCustomPreview();
                } catch {
                    new Notice("Could not load selected image.");
                }
            })();
        });

        body.appendChild(customPreviewRow);
        syncActivePreset();
        renderCustomPreview();

        new Setting(body)
            .setName("Background opacity")
            .addSlider((slider) =>
                slider
                    .setLimits(0, 1, 0.05)
                    .setValue(this.draftOpacity)
                    .onChange((val) => {
                        this.draftOpacity = val;
                    })
            );

        new Setting(body)
            .setName("Glassmorphism cards")
            .setDesc("Apply translucent blurred styling over widgets and search bar")
            .addToggle((toggle) =>
                toggle.setValue(this.draftGlass).onChange((val) => {
                    this.draftGlass = val;
                })
            );

        body.createDiv({ text: "Behavior & layout", cls: "hometab-config-section-label" });

        new Setting(body)
            .setName("Open on startup")
            .addToggle((toggle) => toggle.setValue(this.draftOpenOnStartup).onChange((v) => (this.draftOpenOnStartup = v)));

        new Setting(body)
            .setName("Open in new tab")
            .addToggle((toggle) => toggle.setValue(this.draftOpenInNewTab).onChange((v) => (this.draftOpenInNewTab = v)));

        new Setting(body)
            .setName("Replace empty tabs")
            .addToggle((toggle) => toggle.setValue(this.draftReplaceNewTabs).onChange((v) => (this.draftReplaceNewTabs = v)));

        new Setting(body)
            .setName("Show date & live clock")
            .addToggle((toggle) => toggle.setValue(this.draftShowDate).onChange((v) => (this.draftShowDate = v)));

        new Setting(body)
            .setName("Show global search bar")
            .addToggle((toggle) => toggle.setValue(this.draftShowSearch).onChange((v) => (this.draftShowSearch = v)));

        const footer = contentEl.createDiv({ cls: "hometab-prompt-btn-container hometab-setup-footer" });
        const skipBtn = footer.createEl("button", { text: "Skip", cls: "hometab-prompt-btn-secondary" });
        skipBtn.addEventListener("click", () => {
            void this.finishSetup(false);
        });

        const startBtn = footer.createEl("button", { text: "Get started", cls: "hometab-prompt-btn-primary" });
        startBtn.addEventListener("click", () => {
            void this.finishSetup(true);
        });
    }

    private async finishSetup(applyChanges: boolean) {
        if (this.saved) return;
        this.saved = true;

        const s = this.settingsManager.settings;
        if (applyChanges) {
            s.greetingName = this.draftName.trim() || "User";
            s.backgroundImage = this.draftBg || "preset:scenic-7";
            s.backgroundOpacity = this.draftOpacity;
            s.enableGlassmorphism = this.draftGlass;
            s.openOnStartup = this.draftOpenOnStartup;
            s.openInNewTab = this.draftOpenInNewTab;
            s.replaceNewTabs = this.draftReplaceNewTabs;
            s.showDate = this.draftShowDate;
            s.showSearchBar = this.draftShowSearch;
        }
        s.hasCompletedSetup = true;
        await this.settingsManager.saveSettings();
        this.close();
        this.onComplete();
    }

    onClose(): void {
        if (!this.saved) {
            this.saved = true;
            this.settingsManager.settings.hasCompletedSetup = true;
            void this.settingsManager.saveSettings(true);
        }
        this.contentEl.empty();
    }
}
