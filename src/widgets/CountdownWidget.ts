import { BaseWidget } from "./BaseWidget";
import { setIcon } from "obsidian";

interface CountdownConfig {
    eventTitle?: string;
    subtitle?: string;
    targetDate?: string;
    direction?: "future" | "past";
}

export class CountdownWidget extends BaseWidget {
    constructor() {
        super({
            id: "countdown",
            kind: "countdown",
            name: "Countdown & Anniversaries",
            description: "Track remaining days to goals or elapsed days from anniversaries",
            icon: "hourglass",
            defaultW: 4,
            defaultH: 4,
            minW: 3,
            minH: 3
        });
    }

    render(): void {
        const cfg = this.getPlacementConfig<CountdownConfig>();
        const title = cfg.eventTitle?.trim() || "Milestone";
        const subtitle = cfg.subtitle?.trim() || "";
        const direction = cfg.direction === "past" ? "past" : "future";
        const targetStr = cfg.targetDate?.trim() || "";

        const cardEl = this.bodyEl.createDiv({ cls: "hometab-countdown-card" });

        const match = targetStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) {
            const emptyEl = cardEl.createDiv({ cls: "hometab-rich-empty-state" });
            setIcon(emptyEl.createDiv({ cls: "hometab-empty-icon-badge" }), "calendar");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "Set a target date" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "Click the gear icon to pick an anniversary or goal date." });
            return;
        }

        const targetDate = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const diffDays = Math.round((targetDate.getTime() - today.getTime()) / 86400000);

        let numberText = "0";
        let unitText = "days";
        let badgeText = "";

        if (direction === "past") {
            const elapsed = Math.max(0, -diffDays);
            numberText = String(elapsed);
            unitText = elapsed === 1 ? "day elapsed" : "days elapsed";
            badgeText = elapsed === 0 ? "Starts Today" : `Since ${targetStr}`;
        } else {
            if (diffDays > 0) {
                numberText = String(diffDays);
                unitText = diffDays === 1 ? "day remaining" : "days remaining";
                badgeText = `Target: ${targetStr}`;
            } else if (diffDays === 0) {
                numberText = "Today";
                unitText = "milestone reached";
                badgeText = targetStr;
            } else {
                const past = Math.abs(diffDays);
                numberText = `+${past}`;
                unitText = past === 1 ? "day past target" : "days past target";
                badgeText = `Target was ${targetStr}`;
            }
        }

        const topEl = cardEl.createDiv({ cls: "hometab-countdown-top" });
        topEl.createDiv({ text: title, cls: "hometab-countdown-title" });
        topEl.createSpan({ text: badgeText, cls: "hometab-countdown-date-badge" });

        const numberRow = cardEl.createDiv({ cls: "hometab-countdown-metric" });
        numberRow.createSpan({ text: numberText, cls: "hometab-countdown-number" });
        numberRow.createSpan({ text: unitText, cls: "hometab-countdown-unit" });

        if (subtitle) {
            cardEl.createDiv({ text: subtitle, cls: "hometab-countdown-subtitle" });
        }
    }
}
