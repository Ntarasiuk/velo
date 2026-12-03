import { act, fireEvent, render, screen } from "@testing-library/react";
import { AiTaskExtractDialog } from "./AiTaskExtractDialog";

const extractTask = vi.fn();
const insertTask = vi.fn();

vi.mock("@/services/ai/taskExtraction", () => ({
  extractTask: (...args: unknown[]) => extractTask(...args),
}));
vi.mock("@/services/db/tasks", () => ({
  insertTask: (...args: unknown[]) => insertTask(...args),
  getIncompleteTaskCount: vi.fn().mockResolvedValue(3),
}));

// jsdom has no CSS.supports; ui-sdk's scroll lock calls it on a timer after a dialog opens.
beforeAll(() => {
  if (typeof CSS.supports !== "function") {
    Object.defineProperty(CSS, "supports", { value: () => false, configurable: true });
  }
});

describe("AiTaskExtractDialog", () => {
  beforeEach(() => {
    extractTask.mockReset();
    insertTask.mockReset();
  });

  it("fills the form from the extraction and creates the task", async () => {
    extractTask.mockResolvedValue({ title: "Send report", description: "Q3", priority: "high", dueDate: null });
    insertTask.mockResolvedValue("task-9");
    const onClose = vi.fn();
    const onCreated = vi.fn();
    render(
      <AiTaskExtractDialog threadId="th" accountId="acc" messages={[]} onClose={onClose} onCreated={onCreated} />,
    );
    await act(async () => {});

    expect(screen.getByRole("dialog", { name: "Create Task from Email" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Send report");
    expect(screen.getByRole("combobox", { name: "Priority" })).toHaveTextContent("High");

    fireEvent.click(screen.getByRole("button", { name: "Create Task" }));
    await act(async () => {});

    expect(insertTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Send report", description: "Q3", priority: "high", threadId: "th" }),
    );
    expect(onCreated).toHaveBeenCalledWith("task-9");
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the extraction error and closes from the header", async () => {
    extractTask.mockRejectedValue(new Error("No AI provider"));
    const onClose = vi.fn();
    render(<AiTaskExtractDialog threadId="th" accountId="acc" messages={[]} onClose={onClose} />);
    await act(async () => {});

    expect(screen.getByText("No AI provider")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
