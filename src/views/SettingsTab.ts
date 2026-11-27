import { App, Notice, PluginSettingTab, Setting, SettingDefinitionItem } from "obsidian";
import EnhancedHometabPlugin from "../main";
import { PageModal } from "../components/PageModal";
import { SetupModal } from "../components/SetupModal";
import {
    DEFAULT_GRID_GAP,
    DEFAULT_MAX_CONTENT_WIDTH,
    DEFAULT_ROW_HEIGHT,
    MAX_GRID_GAP,
    MAX_ROW_HEIGHT,
    MIN_GRID_GAP,
    MIN_ROW_HEIGHT
} from "../constants";

export class EnhancedHometabSettingTab extends PluginSettingTab {
    plugin: EnhancedHometabPlugin;

    constructor(app: App, plugin: EnhancedHometabPlugin) {
        super(app, plugin);
        this.plugin = plugin;
        // Keep the settings tab working on Obsidian versions before 1.13,
        // which do not render declarative setting definitions yet.
        const legacyTab = this as unknown as Record<string, unknown>;
        legacyTab["display"] = () => this.renderSettings();
    }

    getSettingDefinitions(): SettingDefinitionItem[] {
        // The settings page is intentionally imperative so its existing
        // controls, layout, and search behavior remain unchanged.
        return [];
    }

    private renderSettings(): void {
        const { containerEl } = this;
        containerEl.empty();

        const sm = this.plugin.settingsManager;
        const s = sm.settings;

        new Setting(containerEl).setName("Startup & behavior").setHeading();

        new Setting(containerEl)
            .setName("Open on startup")
            .setDesc("Automatically open homepage when Obsidian launches")
            .addToggle((toggle) =>
                toggle.setValue(s.openOnStartup !== false).onChange(async (value) => {
                    s.openOnStartup = value;
                    await sm.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName("Open in new tab")
            .setDesc("Open homepage in a new tab instead of replacing the active tab")
            .addToggle((toggle) =>
                toggle.setValue(s.openInNewTab !== false).onChange(async (value) => {
                    s.openInNewTab = value;
                    await sm.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName("Replace new empty tabs")
            .setDesc("Automatically display homepage whenever an empty tab is opened")
            .addToggle((toggle) =>
                toggle.setValue(s.replaceNewTabs).onChange(async (value) => {
                    s.replaceNewTabs = value;
                    await sm.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName("Welcome setup wizard")
            .setDesc("Re-open the initial personalization wizard")
            .addButton((btn) =>
                btn.setButtonText("Run setup").onClick(() => {
                    new SetupModal(this.app, sm, () => this.refreshSettings()).open();
                })
            );

        // Layout & Grid
        new Setting(containerEl).setName("Grid & layout").setHeading();

        new Setting(containerEl)
            .setName("Row height (px)")
            .setDesc(`Unit height for grid rows (${MIN_ROW_HEIGHT}px – ${MAX_ROW_HEIGHT}px, default ${DEFAULT_ROW_HEIGHT}px)`)
            .addSlider((slider) =>
                slider
                    .setLimits(MIN_ROW_HEIGHT, MAX_ROW_HEIGHT, 2)
                    .setValue(s.rowHeight || DEFAULT_ROW_HEIGHT)
                    .onChange(async (value) => {
                        s.rowHeight = value;
                        await sm.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("Grid gap (px)")
            .setDesc(`Spacing between widget cards (${MIN_GRID_GAP}px – ${MAX_GRID_GAP}px, default ${DEFAULT_GRID_GAP}px)`)
            .addSlider((slider) =>
                slider
                    .setLimits(MIN_GRID_GAP, MAX_GRID_GAP, 2)
                    .setValue(s.gridGap || DEFAULT_GRID_GAP)
                    .onChange(async (value) => {
                        s.gridGap = value;
                        await sm.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("Max content width (px)")
            .setDesc(`Maximum dashboard width (0 fills the full window width, default ${DEFAULT_MAX_CONTENT_WIDTH}px)`)
            .addText((text) => {
                text.inputEl.type = "number";
                text
                    .setPlaceholder("1400")
                    .setValue(String(s.maxContentWidth ?? DEFAULT_MAX_CONTENT_WIDTH))
                    .onChange(async (value) => {
                        const parsed = Math.max(0, Number(value) || 0);
                        s.maxContentWidth = parsed;
                        await sm.saveSettings();
                    });
            });

        new Setting(containerEl)
            .setName("Always show page tabs")
            .setDesc("Keep the page tab bar visible even when only one page exists")
            .addToggle((toggle) =>
                toggle.setValue(s.alwaysShowPageTabs !== false).onChange(async (value) => {
                    s.alwaysShowPageTabs = value;
                    await sm.saveSettings();
                })
            );

        // Header & Appearance
        new Setting(containerEl).setName("Header & appearance").setHeading();

        new Setting(containerEl)
            .setName("Greeting name")
            .setDesc("Default name displayed in the top greeting")
            .addText((text) =>
                text
                    .setPlaceholder("User")
                    .setValue(s.greetingName)
                    .onChange(async (value) => {
                        s.greetingName = value;
                        await sm.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("Show greeting header")
            .setDesc("Display the top greeting title and Obsidian logo above the dashboard")
            .addToggle((toggle) =>
                toggle.setValue(s.showHeaderBar !== false).onChange(async (value) => {
                    s.showHeaderBar = value;
                    await sm.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName("Show date & live clock")
            .setDesc("Show current date and time under the top greeting")
            .addToggle((toggle) =>
                toggle.setValue(s.showDate).onChange(async (value) => {
                    s.showDate = value;
                    await sm.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName("Show global search bar")
            .setDesc("Display the Ctrl+K search bar at the top of the dashboard")
            .addToggle((toggle) =>
                toggle.setValue(s.showSearchBar !== false).onChange(async (value) => {
                    s.showSearchBar = value;
                    await sm.saveSettings();
                })
            );

        new Setting(containerEl)
            .setName("Glassmorphism UI")
            .setDesc("Apply translucent blurred glass styling over dashboard cards")
            .addToggle((toggle) =>
                toggle.setValue(!!s.enableGlassmorphism).onChange(async (value) => {
                    s.enableGlassmorphism = value;
                    await sm.saveSettings();
                })
            );

        // Page Management
        new Setting(containerEl).setName("Pages").setHeading();

        new Setting(containerEl)
            .setName("Create page")
            .setDesc("Add a blank page or generate a clean default dashboard layout")
            .addButton((btn) =>
                btn.setButtonText("+ New Blank Page").onClick(() => {
                    new PageModal(this.app, {
                        title: "New Dashboard Page",
                        subtitle: "Enter a name for the new page:",
                        confirmLabel: "Create",
                        onSubmit: async (name) => {
                            await sm.addPage(name, false);
                            this.refreshSettings();
                        }
                    }).open();
                })
            )
            .addButton((btn) =>
                btn
                    .setButtonText("＋ New Default Page")
                    .setCta()
                    .onClick(async () => {
                        await sm.addDefaultPage();
                        this.refreshSettings();
                        new Notice("Created a new default dashboard page.");
                    })
            );

        s.pages.forEach((page, idx) => {
            const isActive = page.id === s.activePageId;
            const row = new Setting(containerEl)
                .setName(`${page.name}${isActive ? " (Active)" : ""}`)
                .setDesc(`${page.widgets.length} widget${page.widgets.length === 1 ? "" : "s"}`);

            if (!isActive) {
                row.addButton((b) =>
                    b.setButtonText("Switch").onClick(async () => {
                        await sm.setActivePage(page.id);
                        this.refreshSettings();
                    })
                );
            }

            row.addExtraButton((b) =>
                b
                    .setIcon("pencil")
                    .setTooltip("Rename")
                    .onClick(() => {
                        new PageModal(this.app, {
                            title: "Rename Page",
                            subtitle: "Enter a new page name:",
                            initialValue: page.name,
                            confirmLabel: "Rename",
                            onSubmit: async (val) => {
                                await sm.renamePage(page.id, val);
                                this.refreshSettings();
                            }
                        }).open();
                    })
            );

            row.addExtraButton((b) =>
                b
                    .setIcon("copy")
                    .setTooltip("Duplicate")
                    .onClick(async () => {
                        await sm.duplicatePage(page.id);
                        this.refreshSettings();
                    })
            );

            if (idx > 0) {
                row.addExtraButton((b) =>
                    b
                        .setIcon("arrow-up")
                        .setTooltip("Move up")
                        .onClick(async () => {
                            await sm.movePage(page.id, -1);
                            this.refreshSettings();
                        })
                );
            }

            if (idx < s.pages.length - 1) {
                row.addExtraButton((b) =>
                    b
                        .setIcon("arrow-down")
                        .setTooltip("Move down")
                        .onClick(async () => {
                            await sm.movePage(page.id, 1);
                            this.refreshSettings();
                        })
                );
            }

            if (s.pages.length > 1) {
                row.addExtraButton((b) =>
                    b
                        .setIcon("trash")
                        .setTooltip("Delete page")
                        .onClick(async () => {
                            await sm.deletePage(page.id);
                            this.refreshSettings();
                        })
                );
            }
        });

        // JSON Import & Export
        new Setting(containerEl).setName("Import & export layout").setHeading();

        let jsonBuffer = "";

        new Setting(containerEl)
            .setName("Export dashboard layout")
            .setDesc("Copy all pages, widget sizes, and configurations as JSON")
            .addButton((btn) =>
                btn.setButtonText("Copy Layout JSON").onClick(async () => {
                    const json = sm.exportLayoutJson();
                    await navigator.clipboard.writeText(json);
                    new Notice("Dashboard layout JSON copied to clipboard.");
                })
            );

        new Setting(containerEl)
            .setName("Import dashboard layout")
            .setDesc("Paste exported JSON below and click Import to restore or migrate a layout")
            .addTextArea((ta) => {
                ta.inputEl.rows = 6;
                ta.inputEl.addClass("hometab-fullwidth-textarea");
                ta.setPlaceholder('{"version": 1, "pages": [...]}');
                ta.onChange((val) => {
                    jsonBuffer = val;
                });
            });

        new Setting(containerEl).addButton((btn) =>
            btn
                .setButtonText("Import Layout JSON")
                .setCta()
                .onClick(async () => {
                    if (!jsonBuffer.trim()) {
                        new Notice("Paste layout JSON first.");
                        return;
                    }
                    const res = await sm.importLayoutJson(jsonBuffer);
                    if (res.ok) {
                        new Notice(`Imported ${res.pagesCount} dashboard page(s).`);
                        this.refreshSettings();
                    } else {
                        new Notice(`Import failed: ${res.error}`);
                    }
                })
        );
    }

    private refreshSettings(): void {
        this.renderSettings();
    }
}
