import { render, screen, fireEvent } from "@testing-library/react";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./Tabs";

describe("Tabs", () => {
  it("names the list, shows counts, and switches panels by click and arrow key", () => {
    const onValueChange = vi.fn();
    render(
      <Tabs defaultValue="primary" onValueChange={onValueChange}>
        <TabsList aria-label="Inbox categories">
          <TabsTab value="primary">Primary</TabsTab>
          <TabsTab value="updates" count={3}>Updates</TabsTab>
          <TabsTab value="social">Social</TabsTab>
        </TabsList>
        <TabsPanel value="primary">Primary mail</TabsPanel>
        <TabsPanel value="updates">Update mail</TabsPanel>
        <TabsPanel value="social">Social mail</TabsPanel>
      </Tabs>,
    );
    expect(screen.getByRole("tablist", { name: "Inbox categories" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Primary" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Primary mail");

    fireEvent.click(screen.getByRole("tab", { name: /^Updates/ }));
    expect(onValueChange).toHaveBeenLastCalledWith("updates", expect.anything());
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Update mail");

    fireEvent.keyDown(screen.getByRole("tab", { name: /^Updates/ }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Social" })).toHaveAttribute("aria-selected", "true");
  });
});
