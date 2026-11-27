import { BaseWidget } from "./BaseWidget";
import { setIcon, TFile } from "obsidian";
import { currentMoment } from "../utils/typedMoment";

interface DailyQuoteConfig {
    sourceType?: "custom" | "note";
    sourceNotePath?: string;
    rotationMode?: "daily" | "random";
    customQuotes?: string[];
}

export class DailyQuoteWidget extends BaseWidget {
    private manualOffset = 0;

    constructor() {
        super({
            id: "daily-quote",
            kind: "daily-quote",
            name: "Daily Quote",
            description: "Inspiring quotes from a vault note or custom quote pool",
            icon: "quote",
            defaultW: 4,
            defaultH: 4,
            minW: 3,
            minH: 3
        });
    }

    protected renderHeaderActions(actionsEl: HTMLElement): void {
        const nextBtn = actionsEl.createEl("button", {
            cls: "hometab-widget-icon-btn clickable-icon",
            attr: { title: "Next quote", "aria-label": "Next quote" }
        });
        setIcon(nextBtn, "refresh-cw");
        nextBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.manualOffset += 1;
            this.refresh();
        });
    }

    async render(): Promise<void> {
        const cfg = this.getPlacementConfig<DailyQuoteConfig>();
        this.showLoading("Loading quote...");
        let pool: string[] = [];

        if (cfg.sourceType === "note" && cfg.sourceNotePath) {
            const file = this.app.vault.getAbstractFileByPath(cfg.sourceNotePath);
            if (file instanceof TFile) {
                const raw = await this.app.vault.cachedRead(file);
                pool = raw
                    .split("\n")
                    .map((l) => l.replace(/^[-*>]\s+/, "").trim())
                    .filter((l) => l.length > 0 && !l.startsWith("---"));
            }
        }

        if (pool.length === 0) {
            pool = (cfg.customQuotes || []).filter((q) => q.trim().length > 0);
        }

        if (pool.length === 0) {
            const emptyEl = this.bodyEl.createDiv({ cls: "hometab-rich-empty-state" });
            setIcon(emptyEl.createDiv({ cls: "hometab-empty-icon-badge" }), "quote");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No quotes configured" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "Add custom quotes or select a vault note in widget settings." });
            return;
        }

        let idx: number;
        if (this.manualOffset > 0 || cfg.rotationMode === "random") {
            idx = (this.hashString(currentMoment().format("YYYY-MM-DD")) + this.manualOffset + (cfg.rotationMode === "random" ? Math.floor(Math.random() * pool.length) : 0)) % pool.length;
        } else {
            idx = this.hashString(currentMoment().format("YYYY-MM-DD")) % pool.length;
        }

        const chosen = pool[idx];
        const splitMatch = chosen.match(/^(.*?)\s+(?:—|--)\s+(.+)$/);
        const quoteText = splitMatch ? splitMatch[1].trim() : chosen;
        const author = splitMatch ? splitMatch[2].trim() : "";

        const card = this.bodyEl.createDiv({ cls: "hometab-quote-card" });
        const glyph = card.createDiv({ cls: "hometab-quote-glyph" });
        setIcon(glyph, "quote");
        card.createDiv({ text: quoteText, cls: "hometab-quote-text" });
        if (author) {
            card.createDiv({ text: `— ${author}`, cls: "hometab-quote-author" });
        }
    }

    private hashString(str: string): number {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    }
}
