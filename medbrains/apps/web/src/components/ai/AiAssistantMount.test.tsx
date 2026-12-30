import { usePermissionStore } from "@medbrains/stores";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { AiAssistantMount } from "./AiAssistantMount";
import { useAiAssistantStore } from "./assistant-store";

vi.mock("@/hooks/useAiEnabled", () => ({
  useAiEnabled: () => ({
    enabled: usePermissionStore.getState().hasPermission("ai.assistant.use"),
    isLoading: false,
  }),
}));

const { panelLoaded } = vi.hoisted(() => ({ panelLoaded: vi.fn() }));
vi.mock("./AiChatPanel", () => {
  panelLoaded();
  return { AiChatPanel: () => <p>assistant panel</p> };
});

// The history menu reads the conversation list once the drawer is open.
vi.mock("@medbrains/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medbrains/api")>();
  return { ...actual, api: { ...actual.api, listAiConversations: async () => [] } };
});

beforeEach(() => {
  usePermissionStore.getState().setPermissions("doctor", ["ai.assistant.use"]);
});

afterEach(() => {
  act(() => useAiAssistantStore.getState().close());
  usePermissionStore.getState().clearPermissions();
});

describe("the launcher matches the permission the assistant needs", () => {
  it("shows no launcher and opens nothing without ai.assistant.use", () => {
    usePermissionStore.getState().setPermissions("receptionist", ["patients.list"]);
    render(<AiAssistantMount />);
    expect(screen.queryByLabelText(/open medbrains assistant/i)).not.toBeInTheDocument();

    act(() => useAiAssistantStore.getState().toggle());
    expect(screen.queryByText("assistant panel")).not.toBeInTheDocument();
  });

  it("shows the launcher to a user who holds it", () => {
    render(<AiAssistantMount />);
    expect(screen.getByLabelText(/open medbrains assistant/i)).toBeInTheDocument();
  });
});

describe("the shell assistant keeps its heavy panel out of the first load", () => {
  it("does not fetch the panel until the assistant is opened, then shows it", async () => {
    render(<AiAssistantMount />);
    expect(panelLoaded).not.toHaveBeenCalled();
    expect(screen.queryByText("assistant panel")).not.toBeInTheDocument();

    act(() => useAiAssistantStore.getState().toggle());

    expect(await screen.findByText("assistant panel")).toBeInTheDocument();
    expect(panelLoaded).toHaveBeenCalledTimes(1);
  });
});
