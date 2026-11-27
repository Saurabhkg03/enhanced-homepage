import { BaseWidget } from "./BaseWidget";
import { setIcon, TFile } from "obsidian";
import { PomodoroManager } from "../managers/PomodoroManager";
import { PomodoroPersistedState, PomodoroPhase } from "../types/settings";

const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export class PomodoroWidget extends BaseWidget {
    private pomodoroManager: PomodoroManager;
    private unsubscribe: (() => void) | null = null;

    private timeEl: HTMLElement | null = null;
    private phaseLabelEl: HTMLElement | null = null;
    private ringCircleEl: SVGCircleElement | null = null;
    private playBtnEl: HTMLButtonElement | null = null;
    private statsEl: HTMLElement | null = null;
    private phaseBtns = new Map<PomodoroPhase, HTMLButtonElement>();
    private taskLinkEl: HTMLElement | null = null;

    constructor(pomodoroManager: PomodoroManager) {
        super({
            id: "pomodoro",
            kind: "pomodoro",
            name: "Pomodoro Clock",
            description: "Focus and break cycle timer with stats and persistent runtime",
            icon: "timer",
            defaultW: 4,
            defaultH: 7,
            minW: 3,
            minH: 5
        });
        this.pomodoroManager = pomodoroManager;
    }

    onunload(): void {
        this.unsubscribe?.();
        this.unsubscribe = null;
        super.onunload();
    }

    render(): void {
        this.unsubscribe?.();
        this.phaseBtns.clear();

        const root = this.bodyEl.createDiv({ cls: "hometab-pomo-container" });

        // Phase switcher pills
        const tabs = root.createDiv({ cls: "hometab-pomo-phases" });
        const phaseDefs: Array<{ id: PomodoroPhase; label: string }> = [
            { id: "focus", label: "Focus" },
            { id: "short-break", label: "Short Break" },
            { id: "long-break", label: "Long Break" }
        ];
        for (const p of phaseDefs) {
            const btn = tabs.createEl("button", {
                text: p.label,
                cls: "hometab-pomo-phase-btn"
            });
            btn.addEventListener("click", () => void this.pomodoroManager.setPhase(p.id));
            this.phaseBtns.set(p.id, btn);
        }

        // SVG Progress Ring
        const ringWrap = root.createDiv({ cls: "hometab-pomo-ring-wrap" });
        const svgNS = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(svgNS, "svg");
        svg.setAttribute("viewBox", "0 0 124 124");
        svg.setAttribute("class", "hometab-pomo-svg");

        const trackCircle = document.createElementNS(svgNS, "circle");
        trackCircle.setAttribute("cx", "62");
        trackCircle.setAttribute("cy", "62");
        trackCircle.setAttribute("r", String(RING_RADIUS));
        trackCircle.setAttribute("class", "hometab-pomo-ring-track");

        const progCircle = document.createElementNS(svgNS, "circle");
        progCircle.setAttribute("cx", "62");
        progCircle.setAttribute("cy", "62");
        progCircle.setAttribute("r", String(RING_RADIUS));
        progCircle.setAttribute("class", "hometab-pomo-ring-progress");
        progCircle.setAttribute("stroke-dasharray", String(RING_CIRCUMFERENCE));
        progCircle.setAttribute("stroke-dashoffset", "0");

        svg.appendChild(trackCircle);
        svg.appendChild(progCircle);
        ringWrap.appendChild(svg);
        this.ringCircleEl = progCircle;

        const centerText = ringWrap.createDiv({ cls: "hometab-pomo-center" });
        this.timeEl = centerText.createDiv({ cls: "hometab-pomo-time", text: "25:00" });
        this.phaseLabelEl = centerText.createDiv({ cls: "hometab-pomo-status", text: "Ready" });

        // Controls
        const ctrls = root.createDiv({ cls: "hometab-pomo-controls" });

        const resetBtn = ctrls.createEl("button", {
            cls: "hometab-pomo-sec-btn clickable-icon",
            attr: { title: "Reset timer", "aria-label": "Reset timer" }
        });
        setIcon(resetBtn, "rotate-ccw");
        resetBtn.addEventListener("click", () => void this.pomodoroManager.reset());

        this.playBtnEl = ctrls.createEl("button", { cls: "hometab-pomo-play-btn" });
        this.playBtnEl.addEventListener("click", () => {
            const st = this.pomodoroManager.getState();
            if (st.status === "running") {
                void this.pomodoroManager.pause();
            } else {
                void this.pomodoroManager.start();
            }
        });

        const skipBtn = ctrls.createEl("button", {
            cls: "hometab-pomo-sec-btn clickable-icon",
            attr: { title: "Skip phase", "aria-label": "Skip phase" }
        });
        setIcon(skipBtn, "skip-forward");
        skipBtn.addEventListener("click", () => void this.pomodoroManager.skip());

        this.taskLinkEl = root.createDiv({ cls: "hometab-pomo-task-chip" });
        this.statsEl = root.createDiv({ cls: "hometab-pomo-stats" });

        this.unsubscribe = this.pomodoroManager.subscribe((state, remainingMs) => {
            this.updateView(state, remainingMs);
        });
    }

    private updateView(state: PomodoroPersistedState, remainingMs: number) {
        const totalSeconds = Math.ceil(remainingMs / 1000);
        const mins = Math.floor(totalSeconds / 60);
        const secs = totalSeconds % 60;
        const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

        this.timeEl?.setText(formatted);
        const statusText =
            state.status === "running"
                ? state.phase === "focus"
                    ? "Focusing"
                    : "Resting"
                : state.status === "paused"
                    ? "Paused"
                    : "Ready";
        this.phaseLabelEl?.setText(statusText);

        for (const [id, btn] of this.phaseBtns.entries()) {
            btn.toggleClass("is-active", state.phase === id);
        }

        if (this.ringCircleEl) {
            const totalPhaseMs = Math.max(1000, this.pomodoroManager.getPhaseDurationMs(state.phase));
            const fraction = Math.max(0, Math.min(1, remainingMs / totalPhaseMs));
            this.ringCircleEl.setAttribute("stroke-dashoffset", String(RING_CIRCUMFERENCE * (1 - fraction)));
        }

        if (this.playBtnEl) {
            this.playBtnEl.empty();
            setIcon(this.playBtnEl, state.status === "running" ? "pause" : "play");
            this.playBtnEl.createSpan({ text: state.status === "running" ? "Pause" : "Start" });
        }

        if (this.taskLinkEl) {
            this.taskLinkEl.empty();
            if (state.taskNotePath) {
                this.taskLinkEl.removeClass("hometab-hidden");
                const iconEl = this.taskLinkEl.createSpan({ cls: "hometab-pomo-task-icon" });
                setIcon(iconEl, "file-text");
                const name = state.taskNotePath.split("/").pop()?.replace(/\.md$/, "") || state.taskNotePath;
                this.taskLinkEl.createSpan({ text: name });
                this.taskLinkEl.onclick = () => {
                    const f = this.app.vault.getAbstractFileByPath(state.taskNotePath);
                    if (f instanceof TFile) void this.app.workspace.getLeaf(false).openFile(f);
                };
            } else {
                this.taskLinkEl.addClass("hometab-hidden");
            }
        }

        if (this.statsEl) {
            const today = this.pomodoroManager.getTodayStats();
            const week = this.pomodoroManager.getWeekStats();
            this.statsEl.empty();
            this.statsEl.createSpan({ text: `Today: ${today.focusCount} (${today.focusMinutes}m)` });
            this.statsEl.createSpan({ text: "·" });
            this.statsEl.createSpan({ text: `Week: ${week.focusCount} (${week.focusMinutes}m)` });
        }
    }
}
