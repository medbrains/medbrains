// Pharmacy phase-3 types — split from index.ts, barrel-re-exported.
import type { PharmacyPaymentMode } from "./index";

// ── Pharmacy Phase 3 ──────────────────────────────────────

export type PharmacyRxStatus =
  | "pending_review"
  | "approved"
  | "rejected"
  | "on_hold"
  | "dispensing"
  | "dispensed"
  | "partially_dispensed"
  | "cancelled";
export interface PharmacyPrescriptionRx {
  id: string;
  tenant_id: string;
  prescription_id: string;
  patient_id: string;
  encounter_id: string;
  doctor_id: string;
  source: string;
  status: PharmacyRxStatus;
  priority: string;
  pharmacy_order_id?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  review_notes?: string;
  rejection_reason?: string;
  allergy_check_done: boolean;
  interaction_check_done: boolean;
  interaction_check_result?: unknown;
  store_location_id?: string;
  /** Which refill this entry is; null for the prescription itself. */
  repeat_index: number | null;
  received_at: string;
  created_at: string;
  updated_at: string;
}

export interface RxQueueRow {
  id: string;
  prescription_id: string;
  patient_id: string;
  patient_name: string;
  /** The second identifier; a pharmacist confirms name and UHID before dispensing. */
  patient_uhid: string;
  doctor_name: string;
  source: string;
  status: PharmacyRxStatus;
  priority: string;
  received_at: string;
  /** Which refill this entry is; null for the prescription itself. */
  repeat_index: number | null;
  allergy_count: number;
}

export interface PharmacyRxDetailItem {
  id: string;
  drug_name: string;
  dosage: string;
  frequency: string;
  duration: string;
  route: string | null;
  instructions: string | null;
  quantity: number;
  catalog_item_id: string | null;
  unit_price: number;
  tax_percent: number;
  taxable_amount: number;
  tax_amount: number;
  line_total: number;
  /** `buy_outside`: the prescriber marked it bought outside; never billed. */
  price_source: "catalog" | "unmatched" | "buy_outside";
  buy_outside: boolean;
}

export interface PharmacyRxDetailResponse {
  prescription: PharmacyPrescriptionRx;
  items: PharmacyRxDetailItem[];
  allergies: unknown[];
  /** What the doctor wrote about refills and expiry. */
  terms: PrescriptionRefillTerms | null;
  /** The medication safety checks the review enforces, run for this screen. */
  safety: { findings: MedicationSafetyFinding[] };
}

/** One medication safety finding from the pharmacy gate (`rx_safety`). */
export interface MedicationSafetyFinding {
  code:
    | "DRUG_ALLERGY_CONFLICT"
    | "DRUG_INTERACTION"
    | "RESERVE_ANTIBIOTIC_APPROVAL_REQUIRED"
    | "NON_FORMULARY_APPROVAL_REQUIRED"
    | "LASA_LOOK_ALIKE"
    | (string & {});
  severity: "warn" | "block";
  message: string;
  catalog_item_id: string | null;
  drug_name: string;
  /** Includes `override_permission`: the code that may override a block. */
  detail: Record<string, unknown>;
}

export interface PrescriptionRefillTerms {
  valid_until: string | null;
  repeats_allowed: number;
  repeat_interval_days: number | null;
  repeats_used: number;
}

export interface PharmacyRxReviewItemInput {
  prescription_item_id: string;
  catalog_item_id?: string | null;
  quantity: number;
  unit_price: number;
  /** The pharmacist confirms an unmapped line is bought outside. */
  buy_outside?: boolean;
}

export interface ReviewPharmacyPrescriptionRequest {
  action: string;
  notes?: string;
  rejection_reason?: string;
  items?: PharmacyRxReviewItemInput[];
  /** Clinical reason for approving past a blocking safety finding. */
  safety_override_reason?: string;
}

export interface PharmacyPosSale {
  id: string;
  tenant_id: string;
  sale_number: string;
  pharmacy_order_id?: string;
  patient_id?: string;
  patient_name?: string;
  patient_phone?: string;
  subtotal: number;
  discount_amount: number;
  discount_percent?: number;
  gst_amount: number;
  total_amount: number;
  payment_mode: PharmacyPaymentMode;
  payment_reference?: string;
  amount_received: number;
  change_due: number;
  receipt_number?: string;
  receipt_printed: boolean;
  pricing_tier: string;
  sold_by: string;
  store_location_id?: string;
  billing_invoice_id?: string;
  billing_posted_at?: string;
  status?: string;
  cancelled_at?: string;
  cancelled_by?: string;
  cancel_reason?: string;
  refund_amount?: number;
  created_at: string;
  updated_at: string;
}

/** What a catalogue line sells for at the counter: FEFO batch MRP, catalogue GST. */
export interface PosLinePrice {
  catalog_item_id: string;
  mrp: string | number | null;
  gst_rate: string | number;
  hsn_code: string | null;
  expiry_date?: string | null;
}

export interface PosPricesResponse {
  lines: PosLinePrice[];
  /** Discount off MRP the counter may give without an approver. */
  discount_limit_percent: string | number;
}

/** One way part of a counter bill was paid. */
export interface PosTenderInput {
  mode: "cash" | "card" | "upi" | "credit";
  amount: number;
  reference?: string;
  /** The approved card-machine payment this tender is. */
  gateway_transaction_id?: string;
}

/** A patient as the pharmacy counter sees them — never more. */
export interface CounterPatient {
  id: string;
  uhid: string;
  full_name: string;
  age_years: number | null;
  gender: string | null;
}

export interface PharmacyPosSaleItem {
  id: string;
  tenant_id: string;
  pos_sale_id: string;
  order_item_id?: string;
  catalog_item_id?: string;
  drug_name: string;
  batch_id?: string;
  batch_number?: string;
  hsn_code?: string;
  quantity: number;
  mrp: number | string;
  selling_price: number | string;
  gst_rate: number | string;
  cgst_amount: number | string;
  sgst_amount: number | string;
  igst_amount: number | string;
  line_total: number | string;
  created_at: string;
  is_cancelled?: boolean;
  cancelled_qty?: number;
  cancel_reason?: string;
}

export interface PharmacyPricingTier {
  id: string;
  tenant_id: string;
  catalog_item_id: string;
  tier_name: string;
  price: number;
  effective_from: string;
  effective_to?: string;
  created_by: string;
  created_at: string;
}

export interface PosDaySummary {
  total_sales: number;
  total_revenue: number;
  cash_total: number;
  card_total: number;
  upi_total: number;
  gst_collected: number;
}

// ══════════════════════════════════════════════════════════
//  Payment Gateway
// ══════════════════════════════════════════════════════════

export interface PaymentGatewayTransaction {
  id: string;
  tenant_id: string;
  invoice_id: string | null;
  pharmacy_pos_sale_id: string | null;
  gateway: string;
  gateway_order_id: string;
  gateway_payment_id: string | null;
  gateway_signature: string | null;
  amount: number;
  currency: string;
  status: string;
  payment_method: string | null;
  upi_vpa: string | null;
  card_last4: string | null;
  card_network: string | null;
  bank_name: string | null;
  wallet: string | null;
  error_code: string | null;
  error_description: string | null;
  refund_id: string | null;
  refund_amount: number | null;
  notes: Record<string, unknown>;
  webhook_payload: Record<string, unknown> | null;
  verified_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** The card machine a counter card sale ran on. */
  terminal_id?: string | null;
  card_auth_code?: string | null;
}

export interface CreatePaymentOrderRequest {
  invoice_id?: string;
  pos_sale_id?: string;
  amount: number;
  currency?: string;
  receipt?: string;
  phone?: string;
  /** The page the patient returns to after a hosted checkout. */
  callback_url?: string;
  /** The counter collecting; its provider may differ from the hospital's. */
  station_id?: string;
  /** The hospital's fallback provider, chosen after the first did not answer. */
  provider?: string;
}

/** How the browser pays an order, in its provider's own way. */
export type OnlineCheckout =
  | { kind: "razorpay_js"; key_id: string; order_id: string }
  | { kind: "cashfree_js"; session_id: string; mode: string }
  | { kind: "redirect"; url: string }
  | { kind: "form_post"; action: string; fields: Record<string, string> };

export interface CreatePaymentOrderResponse {
  transaction_id: string;
  order_id: string;
  amount: number;
  currency: string;
  key_id: string;
  status: string;
  /** The provider that made the order. */
  provider: string;
  checkout: OnlineCheckout | null;
}

/** Razorpay's signed handler result, or just the row for an unsigned checkout. */
export interface VerifyPaymentRequest {
  transaction_id?: string;
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
}

export interface PaymentStatusResponse {
  transaction: PaymentGatewayTransaction;
}

export interface GenerateUpiQrRequest {
  amount: number;
  invoice_id?: string;
  pos_sale_id?: string;
  description?: string;
  /** A QR paid now at the counter: made and confirmed by the counter's provider. */
  live?: boolean;
  station_id?: string;
}

export interface UpiQrResponse {
  /** A provider's code (it confirms the payment), or `upi_id`: the hospital's UPI ID, confirmed by UTR. */
  source: string;
  upi_uri: string | null;
  vpa: string | null;
  amount: number;
  transaction_ref: string;
  transaction_id: string | null;
  image_url: string | null;
  /** When a provider's QR closes (Unix seconds). */
  close_by: number | null;
  /** Why a live QR was asked for but the UPI ID QR is shown. */
  fallback_reason: string | null;
}

export interface UpiDeepLinkRequest {
  amount: number;
  invoice_id?: string;
  description?: string;
}

export interface UpiDeepLinkResponse {
  deep_link: string;
  qr_uri: string;
  vpa: string;
  amount: number;
  transaction_ref: string;
}

export interface InitiateRefundRequest {
  /** The gateway row, or… */
  transaction_id?: string;
  /** …the bill's payment row it posted as. */
  payment_id?: string;
  amount?: number;
  reason?: string;
}

export interface RefundGatewayResponse {
  transaction: PaymentGatewayTransaction;
  refund_id: string;
}

export interface RazorpayStatusResponse {
  configured: boolean;
  mode: string;
  source: string;
  key_id_prefix?: string;
  webhook_configured: boolean;
}

export interface PaymentProviderInfo {
  provider: string;
  label: string;
  configured: boolean;
  active: boolean;
  has_adapter: boolean;
  mode?: string;
  webhook_configured: boolean;
  methods: string[];
}

export interface PaymentProvidersResponse {
  active_provider: string;
  providers: PaymentProviderInfo[];
}

export interface OAuthProviderInfo {
  provider: string;
  label: string;
  scopes: string;
  connected: boolean;
  external_account_id?: string | null;
  status?: string | null;
}

export interface OAuthAuthorizeResponse {
  authorize_url: string;
  state: string;
}

export interface OAuthConnection {
  id: string;
  tenant_id: string;
  provider: string;
  grant_type: string;
  token_type: string;
  scope?: string | null;
  expires_at?: string | null;
  external_account_id?: string | null;
  status: string;
  last_error?: string | null;
  connected_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OAuthExchangeRequest {
  code: string;
  redirect_uri: string;
}

export interface TeleConsultation {
  id: string;
  tenant_id: string;
  appointment_id?: string | null;
  encounter_id?: string | null;
  patient_id: string;
  doctor_id: string;
  room_id: string;
  provider: string;
  meeting_url?: string | null;
  status: string;
  scheduled_at?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  doctor_notes?: string | null;
  cancel_reason?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

/** Worklist row — omits `doctor_notes` (shown only in the detail view). */
export interface TeleConsultationListItem {
  id: string;
  tenant_id: string;
  appointment_id?: string | null;
  encounter_id?: string | null;
  patient_id: string;
  doctor_id: string;
  room_id: string;
  provider: string;
  meeting_url?: string | null;
  status: string;
  scheduled_at?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  cancel_reason?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TeleJoinInfo {
  consultation_id: string;
  room_id: string;
  join_url: string;
  display_name: string;
  status: string;
}

export interface CreateTeleConsultationRequest {
  patient_id: string;
  doctor_id?: string;
  appointment_id?: string;
  encounter_id?: string;
  scheduled_at?: string;
  provider?: string;
  meeting_url?: string;
}

export interface UpdateTeleStatusRequest {
  status: string;
  doctor_notes?: string;
  cancel_reason?: string;
}

/** What the patient may pay with at the machine, as the cashier chose. */
export type PosTender = "card" | "upi" | "either";

export interface PosSaleRequest {
  terminal_id: string;
  /** The bill; absent for a pharmacy counter sale not yet posted. */
  invoice_id?: string;
  amount: number;
  /** Card, UPI on the machine, or either (the default). */
  tender?: PosTender;
}

/** Where a card sale stands at the machine, as the counter shows it. */
export type PosSaleStage =
  | "sent"
  | "waiting"
  | "cancelling"
  /** The machine refused the cancel (the PIN is in); the sale is still live. */
  | "cancel_refused"
  /** No definite answer in time; a supervisor checks the machine's slip. */
  | "unknown"
  | "approved"
  | "declined"
  | "timed_out"
  | "cancelled"
  | "failed"
  | "refunded";

export interface PosSaleView {
  transaction_id: string;
  terminal_id: string;
  terminal_label: string;
  invoice_id: string | null;
  amount: string | number;
  /** What the card covered, once approved — less than `amount` when partial. */
  approved_amount: string | number | null;
  stage: PosSaleStage;
  message: string;
  is_final: boolean;
  reference: string | null;
  card_last4: string | null;
  auth_code: string | null;
  /** The bank's retrieval reference number, once approved. */
  rrn: string | null;
  /** The mode it posted as (card / upi), once approved. */
  method: string | null;
  held_for_finance: boolean;
  created_at: string;
}

/** A supervisor's word on a card sale with no definite outcome. */
export interface ResolveSale {
  /** paid — the slip shows it approved; not_paid — it does not. */
  outcome: "paid" | "not_paid";
  rrn?: string;
  approval_code?: string;
  method?: "card" | "upi";
  reason?: string;
}

export interface TerminalProviderChoice {
  code: string;
  label: string;
}

export interface TerminalProviders {
  cloud: TerminalProviderChoice[];
  bridge_adapters: TerminalProviderChoice[];
  simulator_enabled: boolean;
}

/** A sale waiting at a simulated card machine (dev and test only). */
export interface SimulatedSale {
  transaction_id: string;
  terminal_id: string;
  terminal_label: string;
  amount: string | number;
  created_at: string;
}

export type SimulatedOutcome =
  | "approve"
  | "decline"
  | "timeout"
  | "offline"
  | "partial"
  | "upi"
  | "refuse_cancel"
  | "unknown";

/** A card sale or cancel a site bridge takes for a machine on its PC. */
export interface TerminalJob {
  job_id: string;
  action: "sale" | "cancel";
  terminal_id: string;
  adapter: string | null;
  device_address: string | null;
  amount_paise: number;
}

export interface TerminalJobResult {
  outcome: "waiting" | "approved" | "declined" | "timed_out" | "cancelled";
  reference?: string;
  approved_paise?: number;
  card_last4?: string;
  auth_code?: string;
  rrn?: string;
  /** How it was paid (card / upi), when the machine says. */
  method?: string;
  message?: string;
}

export interface CreateVirtualAccountRequest {
  invoice_id: string;
  amount?: number;
}

export interface CreateVirtualAccountResponse {
  transaction_id: string;
  status: string;
}

export interface PaymentWebhookException {
  id: string;
  tenant_id?: string | null;
  provider: string;
  order_ref?: string | null;
  reason: string;
  amount?: number | null;
  raw_payload: unknown;
  status: string;
  notes?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
}

export interface ResolveExceptionRequest {
  status: string;
  notes?: string;
}

export interface ReconStatusRow {
  status: string;
  txn_count: number;
  total_amount: number;
}

export interface ReconSummary {
  by_status: ReconStatusRow[];
  open_exceptions: number;
}

export interface PaymentTerminal {
  id: string;
  tenant_id: string;
  provider: string;
  kind: string;
  terminal_code?: string | null;
  acquiring_bank?: string | null;
  /** The counter (station) the machine sits at. */
  station_id?: string | null;
  station_name?: string | null;
  location_id?: string | null;
  label: string;
  mode: string;
  /** `cloud` (provider API) or `bridge` (wired to a counter PC). */
  connection: "cloud" | "bridge";
  adapter?: string | null;
  device_address?: string | null;
  last_seen_at?: string | null;
  status: "online" | "offline" | "unknown";
  last_error?: string | null;
  is_active: boolean;
  retired_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreatePaymentTerminalRequest {
  provider?: string;
  kind?: string;
  terminal_code?: string;
  acquiring_bank?: string;
  station_id?: string;
  label: string;
  mode?: string;
  connection?: "cloud" | "bridge";
  adapter?: string;
  device_address?: string;
}

export interface UpdatePaymentTerminalRequest extends Partial<CreatePaymentTerminalRequest> {
  is_active?: boolean;
}

// ══════════════════════════════════════════════════════════════
//  Orchestration Engine
// ══════════════════════════════════════════════════════════════

export interface EventRegistryRow {
  id: string;
  module: string;
  entity: string;
  action: string;
  event_code: string;
  description: string | null;
  payload_schema: Record<string, unknown>;
  is_system: boolean;
  phase: string;
  is_blocking: boolean;
  category: string;
  created_at: string;
}

export interface EventListResponse {
  events: EventRegistryRow[];
  total: number;
}

export interface ConnectorRow {
  id: string;
  tenant_id: string | null;
  connector_type: string;
  name: string;
  description: string | null;
  config: Record<string, unknown>;
  status: string;
  health_check_url: string | null;
  last_health_check: string | null;
  is_healthy: boolean | null;
  retry_config: Record<string, unknown>;
  rate_limit: Record<string, unknown>;
  stats: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateConnectorRequest {
  connector_type: string;
  name: string;
  description?: string;
  config?: Record<string, unknown>;
  health_check_url?: string;
  retry_config?: Record<string, unknown>;
  rate_limit?: Record<string, unknown>;
}

export interface UpdateConnectorRequest {
  name?: string;
  description?: string;
  config?: Record<string, unknown>;
  status?: string;
  health_check_url?: string;
  retry_config?: Record<string, unknown>;
  rate_limit?: Record<string, unknown>;
}

export interface ConnectorHealthCheckResponse {
  connector_id: string;
  is_healthy: boolean;
}

export interface JobQueueRow {
  id: string;
  tenant_id: string;
  job_type: string;
  pipeline_id: string | null;
  execution_id: string | null;
  connector_id: string | null;
  payload: Record<string, unknown>;
  status: string;
  priority: number;
  max_retries: number;
  retry_count: number;
  next_retry_at: string | null;
  locked_by: string | null;
  locked_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  error: string | null;
  correlation_id: string | null;
  created_at: string;
}

export interface JobListResponse {
  jobs: JobQueueRow[];
  total: number;
  page: number;
  per_page: number;
}

export interface JobStats {
  pending: number;
  running: number;
  completed: number;
  failed: number;
  dead_letter: number;
  total: number;
}

/** One finding filed against a pharmacy order: refused, overridden or warned. */
export interface PharmacySafetyRecordRow {
  id: string;
  warning_code: string;
  severity: "warn" | "block";
  action_taken: "blocked" | "warned" | "overridden";
  message: string;
  override_reason: string | null;
  checked_by_name: string | null;
  checked_at: string;
}

/** A colleague who may witness a controlled (Schedule X / NDPS) dispense. */
export interface DispenseWitness {
  id: string;
  full_name: string;
}

/** The patient as the dispensing pharmacist sees them: identity and drug allergies only. */
export interface PharmacyDispenseContext {
  patient_id: string;
  uhid: string;
  full_name: string;
  /** null when nobody has asked; true only when recorded as none. */
  no_known_allergies: boolean | null;
  drug_allergies: { allergen_name: string; severity: string | null; reaction: string | null }[];
}
