import { App, Modal } from "obsidian";

export interface PagePromptOptions {
    title: string;
    subtitle: string;
    initialValue?: string;
    confirmLabel: string;
    onSubmit: (value: string) => void | Promise<void>;
}

export class PageModal extends Modal {
    private options: PagePromptOptions;

    constructor(app: App, options: PagePromptOptions) {
        super(app);
        this.options = options;
    }

    onOpen(): void {
        const { contentEl, containerEl } = this;
        containerEl.addClass("hometab-prompt-modal-wrapper");
        contentEl.empty();
        contentEl.addClass("hometab-prompt-modal-container");

        contentEl.createEl("h3", { text: this.options.title, cls: "hometab-prompt-title" });
        contentEl.createEl("p", { text: this.options.subtitle, cls: "hometab-prompt-subtitle" });

        const inputEl = contentEl.createEl("input", {
            type: "text",
            value: this.options.initialValue ?? "",
            placeholder: "e.g. Work Dashboard, Life Log...",
            cls: "hometab-prompt-input"
        });

        window.setTimeout(() => {
            inputEl.focus();
            inputEl.select();
        }, 40);

        const btnRow = contentEl.createDiv({ cls: "hometab-prompt-btn-container" });
        const cancelBtn = btnRow.createEl("button", { text: "Cancel", cls: "hometab-prompt-btn-secondary" });
        cancelBtn.addEventListener("click", () => this.close());

        const okBtn = btnRow.createEl("button", { text: this.options.confirmLabel, cls: "hometab-prompt-btn-primary" });

        const submit = async () => {
            const val = inputEl.value.trim();
            if (!val) return;
            this.close();
            await this.options.onSubmit(val);
        };

        okBtn.addEventListener("click", () => void submit());
        inputEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                void submit();
            }
        });
    }

    onClose(): void {
        this.contentEl.empty();
    }
}
