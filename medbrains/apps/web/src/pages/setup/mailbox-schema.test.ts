import { describe, expect, it } from "vitest";
import { mailboxSchema } from "./mailbox-schema";

describe("mailboxSchema", () => {
  it("enforces the 12-char strong password policy and rejects mailbox name reuse", () => {
    expect(
      mailboxSchema.safeParse({ email: "noreply@care.org", password: "short123" }).success,
    ).toBe(false);
    expect(
      mailboxSchema.safeParse({ email: "noreply@care.org", password: "NoreplyStrong!2026" })
        .success,
    ).toBe(false);
    expect(
      mailboxSchema.safeParse({ email: "noreply@care.org", password: "CareMail#2026!Ok" }).success,
    ).toBe(true);
  });
});
