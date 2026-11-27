import { App, Component, Notice } from "obsidian";
import { SettingsManager } from "./SettingsManager";
import { PomodoroPersistedState, PomodoroPhase } from "../types/settings";
import { currentMoment } from "../utils/typedMoment";

export type PomodoroListener = (state: PomodoroPersistedState, remainingMs: number) => void;

export class PomodoroManager extends Component {
    private app: App;
    private settingsManager: SettingsManager;
    private tickInterval: number | null = null;
    private listeners = new Set<PomodoroListener>();
    private audioCtx: AudioContext | null = null;

    constructor(app: App, settingsManager: SettingsManager) {
        super();
        this.app = app;
        this.settingsManager = settingsManager;
    }

    onload(): void {
        void this.settingsManager.loadPromise.then(() => {
            this.reconcileOnLoad();
        });
    }

    onunload(): void {
        this.stopInterval();
        this.listeners.clear();
        if (this.audioCtx) {
            void this.audioCtx.close().catch(() => {});
            this.audioCtx = null;
        }
    }

    public subscribe(listener: PomodoroListener): () => void {
        this.listeners.add(listener);
        const state = this.getState();
        listener(state, this.getRemainingMs());
        return () => {
            this.listeners.delete(listener);
        };
    }

    public getState(): PomodoroPersistedState {
        return this.settingsManager.settings.pomodoroState;
    }

    public getRemainingMs(): number {
        const s = this.getState();
        if (s.status === "running" && s.startedAt !== null) {
            return Math.max(0, s.durationMs - (Date.now() - s.startedAt));
        }
        return Math.max(0, s.remainingMs);
    }

    public getPhaseDurationMs(phase: PomodoroPhase): number {
        const s = this.getState();
        if (phase === "focus") return Math.max(1, s.focusMinutes) * 60 * 1000;
        if (phase === "short-break") return Math.max(1, s.shortBreakMinutes) * 60 * 1000;
        return Math.max(1, s.longBreakMinutes) * 60 * 1000;
    }

    private reconcileOnLoad() {
        const s = this.getState();
        if (s.status === "running" && s.startedAt !== null) {
            const elapsed = Date.now() - s.startedAt;
            if (elapsed >= s.durationMs) {
                void this.completeCurrentPhase(false);
            } else {
                this.startInterval();
            }
        }
        this.notifyListeners();
    }

    public async start() {
        const s = this.getState();
        if (s.status === "running") return;

        const baseRemaining = s.status === "paused" && s.remainingMs > 0
            ? s.remainingMs
            : this.getPhaseDurationMs(s.phase);

        s.durationMs = baseRemaining;
        s.remainingMs = baseRemaining;
        s.startedAt = Date.now();
        s.status = "running";

        this.startInterval();
        this.notifyListeners();
        await this.settingsManager.saveSettings(true);
    }

    public async pause() {
        const s = this.getState();
        if (s.status !== "running") return;
        s.remainingMs = this.getRemainingMs();
        s.startedAt = null;
        s.status = "paused";

        this.stopInterval();
        this.notifyListeners();
        await this.settingsManager.saveSettings(true);
    }

    public async reset() {
        const s = this.getState();
        this.stopInterval();
        const dur = this.getPhaseDurationMs(s.phase);
        s.status = "idle";
        s.startedAt = null;
        s.durationMs = dur;
        s.remainingMs = dur;

        this.notifyListeners();
        await this.settingsManager.saveSettings(true);
    }

    public async setPhase(phase: PomodoroPhase) {
        const s = this.getState();
        this.stopInterval();
        const dur = this.getPhaseDurationMs(phase);
        s.phase = phase;
        s.status = "idle";
        s.startedAt = null;
        s.durationMs = dur;
        s.remainingMs = dur;

        this.notifyListeners();
        await this.settingsManager.saveSettings(true);
    }

    public async skip() {
        await this.completeCurrentPhase(false);
    }

    public async updateConfig(patch: Partial<PomodoroPersistedState>) {
        const s = this.getState();
        Object.assign(s, patch);

        // If idle, update remainingMs to match newly edited stage duration
        if (s.status === "idle") {
            const dur = this.getPhaseDurationMs(s.phase);
            s.durationMs = dur;
            s.remainingMs = dur;
        }
        this.notifyListeners();
        await this.settingsManager.saveSettings(true);
    }

    public getTodayStats(): { focusCount: number; focusMinutes: number } {
        const key = currentMoment().format("YYYY-MM-DD");
        return this.getState().dailyStats[key] || { focusCount: 0, focusMinutes: 0 };
    }

    public getWeekStats(): { focusCount: number; focusMinutes: number } {
        const stats = this.getState().dailyStats;
        let focusCount = 0;
        let focusMinutes = 0;
        const start = currentMoment().startOf("week");
        for (let i = 0; i < 7; i++) {
            const k = start.clone().add(i, "days").format("YYYY-MM-DD");
            if (stats[k]) {
                focusCount += stats[k].focusCount;
                focusMinutes += stats[k].focusMinutes;
            }
        }
        return { focusCount, focusMinutes };
    }

    private startInterval() {
        this.stopInterval();
        this.tickInterval = window.setInterval(() => {
            const rem = this.getRemainingMs();
            if (rem <= 0) {
                void this.completeCurrentPhase(true);
            } else {
                this.notifyListeners();
            }
        }, 500);
    }

    private stopInterval() {
        if (this.tickInterval !== null) {
            window.clearInterval(this.tickInterval);
            this.tickInterval = null;
        }
    }

    private async completeCurrentPhase(triggerAlerts: boolean) {
        this.stopInterval();
        const s = this.getState();
        const finishedPhase = s.phase;

        if (finishedPhase === "focus" && triggerAlerts) {
            const key = currentMoment().format("YYYY-MM-DD");
            if (!s.dailyStats[key]) {
                s.dailyStats[key] = { focusCount: 0, focusMinutes: 0 };
            }
            s.dailyStats[key].focusCount += 1;
            s.dailyStats[key].focusMinutes += Math.max(1, s.focusMinutes);
            s.completedCycles += 1;
        }

        let nextPhase: PomodoroPhase = "focus";
        if (finishedPhase === "focus") {
            const interval = Math.max(1, s.longBreakInterval || 4);
            nextPhase = s.completedCycles > 0 && s.completedCycles % interval === 0
                ? "long-break"
                : "short-break";
        }

        s.phase = nextPhase;
        const nextDur = this.getPhaseDurationMs(nextPhase);
        s.durationMs = nextDur;
        s.remainingMs = nextDur;
        s.startedAt = null;
        s.status = "idle";

        if (triggerAlerts) {
            if (s.soundEnabled) this.playAlertChime(finishedPhase === "focus");
            if (s.notificationsEnabled) {
                const msg = finishedPhase === "focus"
                    ? "Focus session complete! Time for a break."
                    : "Break finished! Ready to focus?";
                new Notice(`Pomodoro: ${msg}`, 6000);
                this.sendSystemNotification("Pomodoro Timer", msg);
            }
        }

        const shouldAutoStart =
            triggerAlerts &&
            ((finishedPhase === "focus" && s.autoStartBreaks) ||
                (finishedPhase !== "focus" && s.autoStartFocus));

        if (shouldAutoStart) {
            s.startedAt = Date.now();
            s.status = "running";
            this.startInterval();
        }

        this.notifyListeners();
        await this.settingsManager.saveSettings(true);
    }

    private playAlertChime(isFocusDone: boolean) {
        try {
            const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (!Ctx) return;
            if (!this.audioCtx) {
                this.audioCtx = new Ctx();
            }
            if (this.audioCtx.state === "suspended") {
                void this.audioCtx.resume();
            }
            const now = this.audioCtx.currentTime;
            const freqs = isFocusDone ? [523.25, 659.25, 783.99] : [659.25, 523.25];
            freqs.forEach((freq, idx) => {
                if (!this.audioCtx) return;
                const osc = this.audioCtx.createOscillator();
                const gain = this.audioCtx.createGain();
                osc.type = "sine";
                osc.frequency.setValueAtTime(freq, now + idx * 0.14);
                gain.gain.setValueAtTime(0.001, now + idx * 0.14);
                gain.gain.exponentialRampToValueAtTime(0.16, now + idx * 0.14 + 0.03);
                gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.45);
                osc.connect(gain);
                gain.connect(this.audioCtx.destination);
                osc.start(now + idx * 0.14);
                osc.stop(now + idx * 0.14 + 0.48);
            });
        } catch {
            // Audio playback blocked or unsupported
        }
    }

    private sendSystemNotification(title: string, body: string) {
        try {
            if (typeof Notification === "undefined") return;
            if (Notification.permission === "granted") {
                new Notification(title, { body });
            } else if (Notification.permission === "default") {
                void Notification.requestPermission().then((perm) => {
                    if (perm === "granted") {
                        new Notification(title, { body });
                    }
                });
            }
        } catch {
            // Ignore environments without Notification API
        }
    }

    private notifyListeners() {
        const state = this.getState();
        const rem = this.getRemainingMs();
        for (const listener of this.listeners) {
            try {
                listener(state, rem);
            } catch {
                // Keep ticking other listeners
            }
        }
    }
}
