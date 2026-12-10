// The operations numbers an admin may set: each tenant_settings key, its label and its default.

export interface NumberSettingDef {
  key: string;
  category: string;
  label: string;
  description: string;
  fallback: number;
  /** Lowest value the admin may save; defaults to 1 when omitted. */
  min?: number;
}

export const NUMBER_SETTINGS: NumberSettingDef[] = [
  {
    key: "appointment_slot_duration_mins",
    category: "operations",
    label: "Default slot duration (minutes)",
    description: "Used when a doctor schedule does not set its own slot length.",
    fallback: 15,
  },
  {
    key: "appointment_slot_capacity",
    category: "operations",
    label: "Default patients per slot",
    description: "Slot capacity when a doctor schedule does not override it.",
    fallback: 1,
  },
  {
    key: "appointment_max_patients",
    category: "operations",
    label: "Default max patients per schedule",
    description: "Daily cap applied to newly created doctor schedules.",
    fallback: 20,
  },
  {
    key: "visitor_pass_valid_hours",
    category: "operations",
    label: "Visitor pass validity (hours)",
    description: "Default validity for front-office visitor passes.",
    fallback: 2,
  },
  {
    key: "max_visitors_per_patient",
    category: "operations",
    label: "Max visitors per patient",
    description: "Default for new visiting-hours rules.",
    fallback: 2,
  },
  {
    key: "grn_min_shelf_life_days",
    category: "operations",
    label: "Minimum shelf life at receipt (days)",
    description:
      "A batch expiring sooner is refused at GRN entry and posting. A contract term, not a statute.",
    fallback: 180,
  },
  {
    key: "issue_min_shelf_life_days",
    category: "operations",
    label: "Minimum shelf life to issue (days)",
    description:
      "A pharmacy transfer or store indent takes only batches with this many days left, oldest first, and is refused if none has.",
    fallback: 90,
    min: 0,
  },
  {
    key: "grn_invoice_tolerance_inr",
    category: "operations",
    label: "Bill total tolerance (₹)",
    description: "How far a supplier bill's total may differ from its lines (round-off).",
    fallback: 1,
  },
  {
    key: "token_days",
    category: "retention",
    label: "Token retention (days)",
    description: "Expired event tokens are purged after this window.",
    fallback: 30,
  },
  {
    key: "otp_days",
    category: "retention",
    label: "OTP retention (days)",
    description: "Used password-reset/booking OTPs are purged after this window.",
    fallback: 7,
  },
  {
    key: "outbox_days",
    category: "retention",
    label: "Outbox event retention (days)",
    description: "Delivered notification events are purged after this window.",
    fallback: 90,
  },
  {
    key: "dlq_days",
    category: "retention",
    label: "Dead-letter retention (days)",
    description: "Failed outbox events kept for review, then purged.",
    fallback: 90,
  },
  {
    key: "job_days",
    category: "retention",
    label: "Job history retention (days)",
    description: "Completed and dead-lettered integration jobs are purged after this window.",
    fallback: 30,
  },
  {
    key: "camp_sync_days",
    category: "retention",
    label: "Camp sync event retention (days)",
    description: "Settled camp sync events (applied/duplicate) are purged after this window.",
    fallback: 60,
  },
];
