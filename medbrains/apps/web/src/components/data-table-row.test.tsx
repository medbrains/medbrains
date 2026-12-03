import { describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui";
import { render, screen, userEvent } from "@/test/test-utils";
import { DataTable } from "./DataTable";

interface Row {
  id: string;
  name: string;
}

/** A one-row table whose row opens, with an action button of its own in the row. */
function renderTable(onOpen: (row: Row) => void, onAction: () => void) {
  render(
    <DataTable<Row>
      data={[{ id: "p1", name: "Synthetic Patient" }]}
      rowKey={(row) => row.id}
      onRowClick={onOpen}
      columns={[
        { key: "name", label: "Name", render: (row) => row.name },
        {
          key: "act",
          label: "Actions",
          render: () => <Button onClick={onAction}>Full profile</Button>,
        },
      ]}
    />,
  );
}

describe("a clickable table row", () => {
  it("opens by mouse and by keyboard (Enter or Space on the focused row)", async () => {
    const onOpen = vi.fn();
    renderTable(onOpen, vi.fn());
    const row = screen.getByText("Synthetic Patient").closest("tr") as HTMLElement;
    await userEvent.click(screen.getByText("Synthetic Patient"));
    row.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(onOpen).toHaveBeenCalledWith({ id: "p1", name: "Synthetic Patient" });
  });

  it("leaves a control inside the row to its own click", async () => {
    const onOpen = vi.fn();
    const onAction = vi.fn();
    renderTable(onOpen, onAction);
    await userEvent.click(screen.getByRole("button", { name: "Full profile" }));
    expect(onAction).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
