import type { AbhaCardQr } from "@medbrains/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { abhaService } from "@/services/abha.service";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";
import { AbhaQrScanModal } from "./AbhaQrScanModal";

vi.mock("@/services/abha.service", () => ({
  abhaService: {
    readQr: vi.fn(),
  },
}));

const SAMPLE_QR = '{"hidn":"12-3456-7890-1234","name":"Asha"}';
const SAMPLE_CARD: AbhaCardQr = {
  abha_number: "12-3456-7890-1234",
  abha_address: "asha@abdm",
  name: "Asha",
  gender: "F",
  date_of_birth: "1990-05-10",
  mobile: null,
};

describe("AbhaQrScanModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(abhaService.readQr).mockResolvedValue(SAMPLE_CARD);
  });

  it("autofocuses the desk scanner box and submits immediately on Enter", async () => {
    const onRead = vi.fn();
    render(<AbhaQrScanModal opened onClose={vi.fn()} onRead={onRead} />);

    const input = screen.getByRole("textbox", { name: /Or scan with the desk's QR scanner/ });
    await waitFor(() => expect(input).toHaveFocus());

    await userEvent.click(input);
    await userEvent.paste(SAMPLE_QR);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(abhaService.readQr).not.toHaveBeenCalled();

    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(abhaService.readQr).toHaveBeenCalledWith(SAMPLE_QR, expect.anything()),
    );
    expect(onRead).toHaveBeenCalledWith(
      SAMPLE_CARD,
      expect.anything(),
      undefined,
      expect.anything(),
    );
  });

  it("submits via global USB scanner burst when focus is outside the textarea", async () => {
    const onRead = vi.fn();
    render(<AbhaQrScanModal opened onClose={vi.fn()} onRead={onRead} />);

    document.body.focus();
    for (const ch of SAMPLE_QR) {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: ch, bubbles: true, cancelable: true }),
      );
    }
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );

    await waitFor(() =>
      expect(abhaService.readQr).toHaveBeenCalledWith(SAMPLE_QR, expect.anything()),
    );
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it("keeps the manual Read the card button working for pasted payloads", async () => {
    const onRead = vi.fn();
    render(<AbhaQrScanModal opened onClose={vi.fn()} onRead={onRead} />);

    const button = screen.getByRole("button", { name: "Read the card" });
    expect(button).toBeDisabled();

    const input = screen.getByRole("textbox", { name: /Or scan with the desk's QR scanner/ });
    await userEvent.click(input);
    await userEvent.paste(SAMPLE_QR);
    expect(button).toBeEnabled();

    await userEvent.click(button);
    await waitFor(() =>
      expect(abhaService.readQr).toHaveBeenCalledWith(SAMPLE_QR, expect.anything()),
    );
    expect(onRead).toHaveBeenCalledTimes(1);
  });
});
