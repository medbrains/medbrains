import { z } from "zod";

/** Zod 4 schema for Stalwart mailbox provisioning matching backend 12-char password rules. */
export const mailboxSchema = z
  .object({
    email: z.string().email("Enter a valid email address"),
    password: z
      .string()
      .min(12, "At least 12 characters")
      .max(128, "At most 128 characters")
      .regex(/[A-Z]/, "Include an uppercase letter")
      .regex(/[a-z]/, "Include a lowercase letter")
      .regex(/[0-9]/, "Include a digit")
      .regex(/[^A-Za-z0-9]/, "Include a special character"),
  })
  .refine(
    (v) => {
      const local = v.email.split("@")[0]?.trim().toLowerCase() ?? "";
      return !local || !v.password.toLowerCase().includes(local);
    },
    { path: ["password"], message: "Password cannot contain the mailbox name" },
  );

export type MailboxFormInput = z.infer<typeof mailboxSchema>;
