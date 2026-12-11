import { useAuthStore } from "@medbrains/stores";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, userEvent } from "@/test/test-utils";
import { SignRecordButton } from "./SignRecordButton";

const state = vi.hoisted(() => ({ isError: false }));

vi.mock("@/hooks/useSignableTypes", () => ({
  useSignableTypes: () => ({
    types: new Map([["prescription", { label: "Prescription" }]]),
    isError: state.isError,
    rights: { doctor: true, nurse: false },
  }),
  canSignType: () => true,
  isRecordAuthor: (a: string | null | undefined, u: string | null | undefined) =>
    Boolean(a && a === u),
}));

vi.mock("@/components/Doctor/SignWorkspace", () => ({
  SignWorkspace: ({ onSigned }: { onSigned: () => void }) => (
    <button type="button" onClick={onSigned}>
      Confirm sign
    </button>
  ),
}));

const btn = (p: Partial<Parameters<typeof SignRecordButton>[0]> = {}) => (
  <SignRecordButton recordType="prescription" recordId="rx-1" authorId="doc-1" {...p} />
);

beforeEach(() => {
  state.isError = false;
  useAuthStore.setState({ user: { id: "doc-1" } as never });
});

describe("SignRecordButton", () => {
  it("renders Signed badge immediately without a Sign button when isSigned is true", () => {
    render(btn({ isSigned: true }));
    expect(screen.getByText("Signed")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("opens SignWorkspace when unsigned, flips to Signed, and resets for a new recordId", async () => {
    const onSigned = vi.fn();
    const { rerender } = render(btn({ isSigned: false, onSigned }));
    await userEvent.click(screen.getByRole("button", { name: "Sign prescription" }));
    await userEvent.click(screen.getByRole("button", { name: "Confirm sign" }));
    expect(onSigned).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Signed")).toBeVisible();
    rerender(btn({ recordId: "rx-2", isSigned: false }));
    expect(screen.getByRole("button", { name: "Sign prescription" })).toBeVisible();
  });

  it("hides for non-authors and disables when signable types fail", () => {
    const { rerender } = render(btn({ authorId: "other", isSigned: true }));
    expect(screen.queryByText("Signed")).not.toBeInTheDocument();
    state.isError = true;
    rerender(btn({ isSigned: false }));
    expect(screen.getByRole("button", { name: "Signing unavailable" })).toBeDisabled();
  });
});
