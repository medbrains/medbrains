// Dashboard widget builder types — split from index.ts, barrel-re-exported.

import type { EwsReadingFields, EwsScoringInputs, EwsView } from "./early-warning";
import type { Admission, CreatePoItemInput } from "./index";
import type { AppointmentStatus, AppointmentType, RxOrderMode } from "./medication-timing";

// ── Dashboard Widget Builder Types ──────────────────────

export type WidgetType =
  | "stat_card"
  | "data_table"
  | "list"
  | "chart"
  | "quick_actions"
  | "module_embed"
  | "form_embed"
  | "system_health"
  | "custom_html";

export type WidgetCategory = "metrics" | "data" | "actions" | "module" | "system" | "general";

export interface LayoutConfig {
  columns: number;
  row_height: number;
  gap: number;
}

export interface Dashboard {
  id: string;
  tenant_id: string;
  user_id: string | null;
  name: string;
  code: string;
  description: string | null;
  is_default: boolean;
  role_codes: string[];
  department_ids: string[];
  group_ids: string[];
  layout_config: LayoutConfig;
  is_active: boolean;
  created_by: string | null;
  cloned_from: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardSummary {
  id: string;
  name: string;
  code: string;
  description: string | null;
  is_default: boolean;
  role_codes: string[];
  department_ids: string[];
  user_id: string | null;
  is_active: boolean;
  widget_count: number;
  created_at: string;
}

export interface DashboardWidget {
  id: string;
  dashboard_id: string;
  widget_type: WidgetType;
  title: string;
  subtitle: string | null;
  icon: string | null;
  color: string | null;
  config: Record<string, unknown>;
  data_source: WidgetDataSource;
  data_filters: WidgetDataFilters;
  variants: WidgetVariant[];
  position_x: number;
  position_y: number;
  width: number;
  height: number;
  min_width: number;
  min_height: number;
  refresh_interval: number | null;
  is_visible: boolean;
  /** The catalogue entry this widget was placed from, if any. */
  template_code: string | null;
  permission_code: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** Per-audience widget override — the matching variant (user > group > role) is
 *  merged onto the widget server-side, so a widget can show different info per
 *  viewer. See migration 0198. */
export interface WidgetVariant {
  match: { roles?: string[]; groups?: string[]; users?: string[] };
  title?: string;
  subtitle?: string;
  config?: Record<string, unknown>;
  data_source?: WidgetDataSource;
}

export interface DashboardWithWidgets {
  dashboard: Dashboard;
  widgets: DashboardWidget[];
}

export interface WidgetTemplate {
  id: string;
  tenant_id: string | null;
  /** Stable key a placed widget names; ids change when the catalogue syncs. */
  code: string | null;
  name: string;
  description: string | null;
  widget_type: WidgetType;
  icon: string | null;
  color: string | null;
  default_config: Record<string, unknown>;
  default_source: Record<string, unknown>;
  default_width: number;
  default_height: number;
  category: string;
  is_system: boolean;
  required_permissions: string[];
  required_departments: string[];
  created_at: string;
}

export interface WidgetDataSource {
  type: "module_query" | "api" | "static" | "sql_count" | "report";
  /** For `report`: the report whose chart this widget is. */
  report_id?: string;
  /** For `report`: drawn as stacked bars. */
  stacked?: boolean;
  module?: string;
  query?: string;
  params?: Record<string, unknown>;
  static_data?: unknown;
}

export type DataFilterScope = "auto" | "all" | "custom";

/** Maps widget template UUIDs to "visible" or "hidden" for per-role/per-user overrides. */
export type WidgetAccessMap = Record<string, "visible" | "hidden">;

export interface WidgetDataFilters {
  scope?: DataFilterScope;
  department_ids?: string[];
  doctor_id?: string;
  date_range?: "today" | "week" | "month" | "custom";
  custom_start?: string;
  custom_end?: string;
}

export interface StatCardConfig {
  format?: "number" | "currency" | "percent";
  trend_period?: "day" | "week" | "month";
  suffix?: string;
}

export interface DataTableConfig {
  columns: { key: string; label: string; sortable?: boolean }[];
  page_size?: number;
  show_search?: boolean;
  row_click_path?: string;
}

export interface ListConfig {
  max_items?: number;
  show_timestamp?: boolean;
  show_icon?: boolean;
  empty_message?: string;
}

export interface QuickActionsConfig {
  actions: {
    label: string;
    path: string;
    icon?: string;
    color?: string;
    permission?: string;
    description?: string;
  }[];
}

export interface ModuleEmbedConfig {
  module_code: string;
  view_mode: "card" | "table" | "compact_list" | "stats";
  filters?: Record<string, unknown>;
}

export interface ChartConfig {
  chart_type: "bar" | "line" | "pie" | "donut";
  x_key?: string;
  y_key?: string;
  colors?: string[];
}

export interface CreateDashboardRequest {
  name: string;
  code: string;
  description?: string;
  role_codes?: string[];
  department_ids?: string[];
  group_ids?: string[];
  layout_config?: LayoutConfig;
  is_default?: boolean;
}

export interface UpdateDashboardRequest {
  name?: string;
  description?: string;
  role_codes?: string[];
  department_ids?: string[];
  group_ids?: string[];
  layout_config?: LayoutConfig;
  is_default?: boolean;
  is_active?: boolean;
}

export interface PersonalizeDashboardRequest {
  source_dashboard_id: string;
  name?: string;
}

export interface CreateWidgetRequest {
  widget_type: WidgetType;
  title: string;
  subtitle?: string;
  icon?: string;
  color?: string;
  config?: Record<string, unknown>;
  data_source?: WidgetDataSource;
  data_filters?: WidgetDataFilters;
  position_x?: number;
  position_y?: number;
  width?: number;
  height?: number;
  refresh_interval?: number;
  permission_code?: string;
  template_id?: string;
}

export interface UpdateWidgetRequest {
  title?: string;
  subtitle?: string;
  icon?: string;
  color?: string;
  config?: Record<string, unknown>;
  data_source?: WidgetDataSource;
  data_filters?: WidgetDataFilters;
  position_x?: number;
  position_y?: number;
  width?: number;
  height?: number;
  refresh_interval?: number;
  is_visible?: boolean;
  permission_code?: string;
}

export interface UpdateLayoutRequest {
  widgets: {
    id: string;
    position_x: number;
    position_y: number;
    width: number;
    height: number;
  }[];
}

export interface WidgetDataResponse {
  widget_id: string;
  data: unknown;
  fetched_at: string;
}

/** A viewer's own narrowing of one widget (only narrows; never widens). */
export interface WidgetViewFilter {
  department_id?: string;
}

export interface DashboardStatsResponse {
  total_patients: number;
  today_registrations: number;
  opd_queue_count: number;
  today_visits: number;
  lab_pending: number;
  today_revenue: string;
  today_appointments: number;
  ipd_active: number;
  recent_activity: RecentActivity[];
}

export interface RecentActivity {
  activity_type: string;
  description: string;
  occurred_at: string;
}

// ══════════════════════════════════════════════════════════
//  Indent / Store Module
// ══════════════════════════════════════════════════════════

export type IndentType = "general" | "pharmacy" | "lab" | "surgical" | "housekeeping" | "emergency";
export type IndentPriority = "normal" | "urgent" | "emergency";
export type IndentStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "partially_approved"
  | "rejected"
  | "issued"
  | "partially_issued"
  | "closed"
  | "cancelled";
export type StockMovementType = "receipt" | "issue" | "return" | "adjustment" | "transfer";

export type VedClass = "vital" | "essential" | "desirable";
export type CondemnationStatus =
  | "initiated"
  | "committee_review"
  | "approved"
  | "condemned"
  | "rejected";
export type SupplierPaymentStatus = "pending" | "partially_paid" | "paid" | "overdue" | "disputed";
export type ConsumableIssueStatus = "issued" | "returned" | "billed";

export interface StoreCatalog {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  category: string | null;
  sub_category: string | null;
  unit: string;
  base_price: string;
  current_stock: number;
  reorder_level: number;
  is_active: boolean;
  /** 'consumable' (clinical) | 'stationery' (office supplies). */
  domain: string;
  is_implant: boolean;
  is_high_value: boolean;
  ved_class: VedClass | null;
  hsn_code: string | null;
  bin_location: string | null;
  last_issue_date: string | null;
  last_receipt_date: string | null;
  min_stock: number;
  max_stock: number;
  created_at: string;
  updated_at: string;
}

export interface IndentRequisition {
  id: string;
  tenant_id: string;
  indent_number: string;
  department_id: string;
  requested_by: string;
  indent_type: IndentType;
  priority: IndentPriority;
  status: IndentStatus;
  total_amount: string;
  approved_by: string | null;
  approved_at: string | null;
  context: Record<string, unknown>;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface IndentItem {
  id: string;
  tenant_id: string;
  requisition_id: string;
  catalog_item_id: string | null;
  item_name: string;
  quantity_requested: number;
  quantity_approved: number;
  quantity_issued: number;
  unit_price: string;
  total_price: string;
  item_context: Record<string, unknown>;
  notes: string | null;
  created_at: string;
}

export interface StoreStockMovement {
  id: string;
  tenant_id: string;
  catalog_item_id: string;
  movement_type: StockMovementType;
  quantity: number;
  reference_type: string | null;
  reference_id: string | null;
  department_id: string | null;
  store_location_id: string | null;
  batch_stock_id: string | null;
  patient_id: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
}

export interface IndentRequisitionListResponse {
  requisitions: IndentRequisition[];
  total: number;
  page: number;
  per_page: number;
}

export interface IndentRequisitionDetailResponse {
  requisition: IndentRequisition;
  items: IndentItem[];
}

export interface CreateIndentItemInput {
  catalog_item_id?: string;
  item_name: string;
  quantity_requested: number;
  unit_price?: number;
  item_context?: Record<string, unknown>;
  notes?: string;
}

export interface CreateIndentRequisitionRequest {
  department_id: string;
  indent_type: IndentType;
  priority?: IndentPriority;
  context?: Record<string, unknown>;
  notes?: string;
  items: CreateIndentItemInput[];
}

/** A device/app instance's resolved identity on boot: form-factor × user/role × location. */
export interface ManifestLocation {
  department_id: string | null;
  label: string | null;
  scope: Record<string, unknown>;
}

export interface ManifestStation {
  id: string;
  code: string;
  name: string;
  station_type: string;
  department_id: string | null;
}

export interface ManifestDevice {
  id: string;
  label: string;
  paired_at: string;
}

export interface AppManifest {
  tenant_id: string;
  app_variant: string | null;
  role: string;
  user_id: string;
  device: ManifestDevice | null;
  location: ManifestLocation;
  station: ManifestStation | null;
  config: Record<string, unknown>;
}

/** A station master — the concrete place a device/app instance sits. */
export interface Station {
  id: string;
  department_id: string | null;
  /**
   * The room this service point occupies, from the `locations` tree.
   *
   * Null for a station with no fixed room — a camp counter under a tent, or a
   * trolley. Prefer this over `location_scope`, whose free-text label nothing
   * ever populated and which the TV boards were reduced to string-matching on.
   */
  location_id: string | null;
  code: string;
  name: string;
  station_type: string;
  location_scope: Record<string, unknown>;
  is_active: boolean;
  created_at: string;
}

export const STATION_TYPES = [
  "nurse_station",
  "opd_counter",
  "ward_console",
  "kiosk_point",
  "billing_counter",
  "pharmacy_counter",
  "lab_counter",
  "reception",
  "display",
  "other",
] as const;

export interface ApproveIndentItemInput {
  item_id: string;
  quantity_approved: number;
}

export interface ApproveIndentRequest {
  items: ApproveIndentItemInput[];
  notes?: string;
}

export interface IssueIndentItemInput {
  item_id: string;
  quantity_issued: number;
}

export interface IssueIndentRequest {
  items: IssueIndentItemInput[];
  notes?: string;
}

export interface CreateStoreCatalogRequest {
  code: string;
  name: string;
  category?: string;
  sub_category?: string;
  unit?: string;
  base_price?: number;
  reorder_level?: number;
  /** 'consumable' (default) | 'stationery'. */
  domain?: string;
}

export interface UpdateStoreCatalogRequest {
  name?: string;
  category?: string;
  sub_category?: string;
  unit?: string;
  base_price?: number;
  reorder_level?: number;
  is_active?: boolean;
  ved_class?: VedClass;
  is_implant?: boolean;
  is_high_value?: boolean;
  hsn_code?: string;
  bin_location?: string;
  min_stock?: number;
  max_stock?: number;
}

export interface StockMovementListResponse {
  movements: StoreStockMovement[];
  total: number;
  page: number;
  per_page: number;
}

export interface CreateStoreStockMovementRequest {
  catalog_item_id: string;
  movement_type: StockMovementType;
  quantity: number;
  reference_type?: string;
  reference_id?: string;
  notes?: string;
}

// ══════════════════════════════════════════════════════════
//  Inventory Phase 2
// ══════════════════════════════════════════════════════════

export interface PatientConsumableIssue {
  id: string;
  tenant_id: string;
  patient_id: string;
  catalog_item_id: string;
  batch_stock_id: string | null;
  department_id: string | null;
  encounter_id: string | null;
  admission_id: string | null;
  quantity: number;
  returned_qty: number;
  unit_price: string;
  status: ConsumableIssueStatus;
  is_chargeable: boolean;
  invoice_item_id: string | null;
  issued_by: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ImplantRegistryEntry {
  id: string;
  tenant_id: string;
  catalog_item_id: string;
  /** Joined by the list endpoint only; null on create/update responses. */
  catalog_item_name: string | null;
  catalog_item_code: string | null;
  batch_stock_id: string | null;
  patient_id: string;
  serial_number: string | null;
  implant_date: string;
  implant_site: string | null;
  surgeon_id: string | null;
  manufacturer: string | null;
  model_number: string | null;
  warranty_expiry: string | null;
  removal_date: string | null;
  removal_reason: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EquipmentCondemnation {
  id: string;
  tenant_id: string;
  catalog_item_id: string;
  /** Joined by the list endpoint only; null on create/update responses. */
  catalog_item_name: string | null;
  catalog_item_code: string | null;
  condemnation_number: string;
  status: CondemnationStatus;
  reason: string;
  current_value: string;
  purchase_value: string;
  committee_remarks: string | null;
  approved_by: string | null;
  approved_at: string | null;
  disposal_method: string | null;
  disposed_at: string | null;
  initiated_by: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplierPayment {
  id: string;
  tenant_id: string;
  vendor_id: string;
  po_id: string | null;
  grn_id: string | null;
  payment_number: string;
  invoice_amount: string;
  paid_amount: string;
  balance_amount: string;
  status: SupplierPaymentStatus;
  payment_date: string | null;
  due_date: string | null;
  payment_method: string | null;
  reference_number: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ReorderAlert {
  id: string;
  tenant_id: string;
  catalog_item_id: string;
  alert_type: string;
  current_stock: number;
  threshold_level: number;
  is_acknowledged: boolean;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// Analytics row types
export interface ConsumptionAnalysisRow {
  item_name: string;
  department_name: string | null;
  total_issued: number;
  total_value: string;
}

export interface AbcAnalysisRow {
  item_name: string;
  annual_value: string;
  cumulative_pct: number;
  abc_class: string;
}

export interface VedAnalysisRow {
  item_name: string;
  ved_class: string | null;
  current_stock: number;
  reorder_level: number;
}

export interface FsnAnalysisRow {
  item_name: string;
  last_issue_date: string | null;
  days_since_last_issue: number | null;
  fsn_class: string;
}

export interface DeadStockRow {
  item_name: string;
  current_stock: number;
  stock_value: string;
  last_movement_date: string | null;
  days_idle: number | null;
}

export interface InventoryValuationRow {
  item_name: string;
  category: string | null;
  current_stock: number;
  avg_unit_cost: string;
  total_value: string;
}

export interface PurchaseConsumptionTrendRow {
  period: string;
  total_purchased: number;
  total_consumed: number;
  net_change: number;
}

export interface VendorPerformanceRow {
  vendor_name: string;
  total_orders: number;
  on_time_pct: number;
  rejection_rate: number;
  avg_delivery_days: number;
}

export interface VendorComparisonRow {
  vendor_name: string;
  item_name: string;
  unit_price: string;
  delivery_days: number | null;
  rejection_rate: number | null;
}

export interface ComplianceCheckRow {
  check_name: string;
  status: string;
  detail: string;
}

// Request types
export interface IssueToPatientRequest {
  patient_id: string;
  catalog_item_id: string;
  batch_stock_id?: string;
  department_id?: string;
  encounter_id?: string;
  admission_id?: string;
  quantity: number;
  unit_price?: number;
  is_chargeable?: boolean;
  notes?: string;
}

export interface DepartmentIssueRequest {
  catalog_item_id: string;
  department_id: string;
  quantity: number;
  notes?: string;
}

export interface ReturnToStoreRequest {
  catalog_item_id: string;
  quantity: number;
  department_id?: string;
  patient_consumable_id?: string;
  notes?: string;
}

export interface CreateImplantRequest {
  catalog_item_id: string;
  batch_stock_id?: string;
  patient_id: string;
  serial_number?: string;
  implant_date: string;
  implant_site?: string;
  surgeon_id?: string;
  manufacturer?: string;
  model_number?: string;
  warranty_expiry?: string;
  notes?: string;
}

export interface UpdateImplantRequest {
  implant_site?: string;
  manufacturer?: string;
  model_number?: string;
  warranty_expiry?: string;
  removal_date?: string;
  removal_reason?: string;
  notes?: string;
}

export interface CreateCondemnationRequest {
  catalog_item_id: string;
  reason: string;
  current_value?: number;
  purchase_value?: number;
  notes?: string;
}

export interface UpdateCondemnationStatusRequest {
  status: CondemnationStatus;
  committee_remarks?: string;
  disposal_method?: string;
}

export interface CreateSupplierPaymentRequest {
  vendor_id: string;
  po_id?: string;
  grn_id?: string;
  invoice_amount: number;
  paid_amount?: number;
  due_date?: string;
  payment_method?: string;
  reference_number?: string;
  notes?: string;
}

export interface UpdateSupplierPaymentRequest {
  paid_amount: number;
  payment_method?: string;
  reference_number?: string;
  notes?: string;
}

export interface CreateEmergencyPoRequest {
  vendor_id: string;
  store_location_id?: string;
  emergency_reason: string;
  expected_delivery?: string;
  notes?: string;
  items: CreatePoItemInput[];
}

export interface ConsignmentUsageRequest {
  batch_stock_id: string;
  quantity: number;
  patient_id?: string;
  encounter_id?: string;
  admission_id?: string;
  notes?: string;
}

// ══════════════════════════════════════════════════════════
//  OPD Module
// ══════════════════════════════════════════════════════════

export type EncounterType = "opd" | "ipd" | "emergency" | "home_health";
export type EncounterStatus = "open" | "in_progress" | "completed" | "cancelled";
export type QueueStatus = "waiting" | "called" | "in_consultation" | "completed" | "no_show";

export interface Encounter {
  id: string;
  tenant_id: string;
  patient_id: string;
  encounter_type: EncounterType;
  status: EncounterStatus;
  department_id: string | null;
  doctor_id: string | null;
  encounter_date: string;
  notes: string | null;
  attributes: Record<string, unknown>;
  visit_type: string | null;
  /** The hospital OPD number for this visit, when it keeps one per visit. */
  encounter_number?: string | null;
  /** Facility where this visit took place; null for unbackfilled multi-facility history (MB-205). */
  facility_id?: string | null;
  /** Provenance of `facility_id`: explicitly recorded or backfilled for a single-facility tenant. */
  facility_source?: "recorded" | "backfill_single" | null;
  /** Recorded at reception. The doctor's clinical version lives on the consultation. */
  chief_complaint: string | null;
  created_at: string;
  updated_at: string;
}

/** Whether this tenant requires an OPD registration before medical records may be opened. */
export interface OpdRegistrationPolicy {
  require_opd_registration: boolean;
}

/** Close started OPD visits on their own this many minutes after the patient is called in. */
export interface OpdAutoCloseSetting {
  /** 15 to 1440; null is off. */
  after_minutes: number | null;
}

/** Execution autonomy mode for an individual hospital workflow module. */
export type AutonomyMode = "Off" | "DraftAndConfirm" | "HandsFree";

/** Immovable clinical/statutory checkpoint that can never run in HandsFree mode. */
export type StatutoryHardLock =
  | "ControlledSubstanceDispense"
  | "StatutoryDiagnosticForm"
  | "BloodCrossmatch"
  | "CriticalLabValue"
  | "ClinicalSignOff";

/** Per-module autonomy policy with fail-safe Off defaults. */
export interface AutonomyPolicy {
  registration_intake: AutonomyMode;
  triage_vitals: AutonomyMode;
  opd_lifecycle: AutonomyMode;
  lab_normal_dispatch: AutonomyMode;
  pharmacy_staging: AutonomyMode;
  housekeeping_turnover: AutonomyMode;
}

/** Descriptor for an immovable statutory hard lock returned alongside policy. */
export interface StatutoryLockDescriptor {
  lock: StatutoryHardLock;
  allows_hands_free: boolean;
  basis: string;
}

/** Response payload for GET and PUT /api/opd/agentic/policy. */
export interface AgenticPolicyResponse {
  policy: AutonomyPolicy;
  statutory_locks: StatutoryLockDescriptor[];
}

/** Request payload for PUT /api/opd/agentic/policy. */
export interface UpdateAgenticPolicyRequest {
  policy: AutonomyPolicy;
  reason?: string;
}

/** Encounter order snapshot for POST /api/opd/agentic/lifecycle/evaluate. */
export interface EvaluateOpdLifecycleRequest {
  clinician_signed_off: boolean;
  pending_lab_orders: number;
  pending_radiology_orders: number;
  pending_pharmacy_orders: number;
  normal_diagnostic_results_arrived: boolean;
  has_critical_lab_value: boolean;
}

/** Deterministic next transition returned by the OPD lifecycle state machine. */
export type OpdLifecycleDecision =
  | "HardBlockedCriticalAlert"
  | "AwaitingClinicianSignOff"
  | "AutoCloseEncounter"
  | "DraftAutoClosePrompt"
  | "StayOpenManual"
  | "HoldForDiagnostics"
  | "QueueZeroFeeReportReview"
  | "HoldForPharmacyDispense";

/** Response payload for POST /api/opd/agentic/lifecycle/evaluate. */
export interface EvaluateOpdLifecycleResponse {
  policy_mode: AutonomyMode;
  decision: OpdLifecycleDecision;
}

/** Recorded outcome for a single agentic evaluation or action. */
export type AgenticRunOutcome =
  | "AutoApplied"
  | "HitlDrafted"
  | "HitlApproved"
  | "HitlRejected"
  | "StatutoryBlocked"
  | "Failed";

/** Persisted trace entry returned inside GET /api/opd/agentic/observability. */
export interface AgenticTraceEntry {
  id: string;
  created_at: string;
  actor_id?: string | null;
  record: {
    module_key: string;
    action: string;
    autonomy_mode: AutonomyMode;
    outcome: AgenticRunOutcome;
    statutory_lock?: string | null;
    model_provider: string;
    latency_ms: number;
    input_tokens: number;
    output_tokens: number;
    rationale: string;
  };
}

/** Response payload for GET /api/opd/agentic/observability. */
export interface AgenticObservabilitySummary {
  total_runs: number;
  auto_applied: number;
  hitl_drafted: number;
  hitl_approved: number;
  hitl_rejected: number;
  statutory_blocked: number;
  failed: number;
  p95_latency_ms: number;
  total_tokens: number;
  by_module: Array<{ module_key: string; total_runs: number }>;
  recent_traces: AgenticTraceEntry[];
}

export interface OpdQueue {
  id: string;
  tenant_id: string;
  encounter_id: string;
  department_id: string;
  doctor_id: string | null;
  token_number: number;
  status: QueueStatus;
  queue_date: string;
  called_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type QueueRowKind = "primary" | "cross_consult" | "returned";

/**
 * Whether the caller may read a worklist row's clinical content. `withheld`:
 * the visit is outside their care, so its clinical fields arrive empty.
 * `unknown`: the access check could not be answered; also empty, and the
 * screen must say it could not check rather than show "not recorded".
 */
export type RecordAccess = "allowed" | "withheld" | "unknown";

export interface QueueEntry {
  id: string;
  encounter_id: string;
  department_id: string;
  doctor_id: string | null;
  /**
   * The legacy per-tenant integer, from a sequence that never resets by date.
   * Not what the patient is called by — prefer `token_code`.
   */
  token_number: number;
  /**
   * What the patient is actually called by, and what every board and the token
   * console show. Stable across the whole visit: registration's number follows
   * them to OPD, the lab and the pharmacy.
   *
   * Null only when no token was issued for the encounter — which is a defect,
   * not a state: such a patient is in the queue and on no board.
   */
  token_code: string | null;
  /** The room or counter the token was last called to. */
  token_counter_label: string | null;
  /** The queue this token belongs to — a department, room, or station. */
  token_room: string | null;
  token_priority: string | null;
  status: string;
  queue_date: string;
  called_at: string | null;
  completed_at: string | null;
  patient_id: string;
  patient_name: string | null;
  uhid: string | null;
  visit_type: string | null;
  /** Why this patient is waiting, carried from the encounter. */
  chief_complaint: string | null;
  /** Whether the vitals counter has recorded anything for this encounter yet. */
  has_vitals: boolean;
  camp_id: string | null;
  camp_name: string | null;
  appointment_id: string | null;
  appointment_type: AppointmentType | null;
  appointment_status: AppointmentStatus | null;
  appointment_date: string | null;
  appointment_slot_start: string | null;
  appointment_slot_end: string | null;
  appointment_reason: string | null;
  /** `primary`, `cross_consult` (a colleague's opinion) or `returned`. */
  kind: QueueRowKind;
  /** For a referral row: who asked, and why. */
  referral_from_doctor: string | null;
  referral_reason: string | null;
  /** `auto_inactivity` when OPD closed the visit on its own; null when a person did. */
  close_reason: string | null;
  /** Withheld rows carry no complaint or reasons; see `RecordAccess`. */
  access: RecordAccess;
}

export interface EncounterListResponse {
  encounters: Encounter[];
  total: number;
  page: number;
  per_page: number;
}

export interface CreateEncounterRequest {
  patient_id: string;
  department_id: string;
  /** Facility where the visit is taking place (optional; auto-resolved for single-facility tenants). */
  facility_id?: string;
  doctor_id?: string;
  appointment_id?: string | null;
  notes?: string;
  visit_type?: string;
  camp_id?: string;
  chief_complaint?: string;
  /** The hospital OPD number for this visit (or, per patient, for a patient without one). */
  opd_number?: string;
  /** Its register date (YYYY-MM-DD), for a patient numbered at this visit. */
  opd_date?: string;
}

export interface CreateEncounterResponse {
  encounter: Encounter;
  queue: OpdQueue;
  /** The number on the board and in the SMS; null when no token was issued. */
  token_number: string | null;
  /** Why the queue gave no token, e.g. "General OPD is closed — tokens from 15:00". */
  token_refused: string | null;
}

/**
 * A returning patient's last OPD visit, for the desk starting today's.
 * An id is null when that doctor or department no longer takes patients.
 */
export interface LastOpdVisit {
  encounter_date: string;
  doctor_id: string | null;
  doctor_name: string | null;
  department_id: string | null;
  department_name: string | null;
}

/** Move a waiting visit to another department. */
export interface TransferVisitRequest {
  department_id: string;
  /** The new department's doctor, if the desk knows who will see them. */
  doctor_id?: string | null;
}

export interface TransferVisitResponse {
  encounter_id: string;
  department_id: string;
  /** The number the new department's board will call. */
  token_number: string | null;
}

export interface UpdateEncounterRequest {
  department_id?: string;
  doctor_id?: string;
  notes?: string;
  status?: string;
}

export interface NutritionScreening {
  id: string;
  patient_id: string;
  admission_id: string | null;
  height_cm: number;
  weight_kg: number;
  bmi: number;
  weight_loss_percent: number;
  acute_disease_no_intake: boolean;
  bmi_score: number;
  weight_loss_score: number;
  acute_score: number;
  total_score: number;
  risk: string;
  notes: string | null;
  assessed_by: string | null;
  created_at: string;
}

export interface CreateNutritionScreeningRequest {
  patient_id: string;
  admission_id?: string | null;
  height_cm: number;
  weight_kg: number;
  weight_loss_percent?: number;
  acute_disease_no_intake?: boolean;
  notes?: string | null;
}

export interface CumulativeDoseResult {
  /** CT exams with a DLP on record. */
  ct_exam_count: number;
  cumulative_dlp: number;
  /** Sum over the CT exams that could be estimated (by region and age). */
  estimated_effective_msv: number;
  estimated_exam_count: number;
  /** CT exams whose body region has no conversion factor. */
  not_estimated_region_unknown: number;
  /** CT exams for a patient whose age is not on record. */
  not_estimated_age_unknown: number;
  /** Fluoroscopy and radiograph dose-area product (Gy·cm²), not converted. */
  dap_total_gy_cm2: number;
  dap_exam_count: number;
  review_threshold_msv: number;
  over_threshold: boolean;
  near_threshold: boolean;
  /** How the estimate is made, to show with it. */
  method: string;
}

export interface ContrastScreeningRequest {
  patient_id: string;
  prior_contrast_reaction?: string | null;
  on_metformin?: boolean;
}

export interface ContrastScreeningResult {
  egfr: number | null;
  cin_risk: string;
  reaction_risk: string;
  metformin_action: string;
  clearance: string;
  flags: string[];
}

export interface LungProtectiveRequest {
  height_cm: number;
  sex: string;
  tidal_volume_ml?: number;
}

export interface LungProtectiveResult {
  ibw_kg: number;
  target_ml: number;
  low_ml: number;
  high_ml: number;
  set_ml_per_kg: number | null;
  within_range: boolean | null;
  response: string;
}

export interface AnionGapRequest {
  sodium: number;
  chloride: number;
  bicarbonate: number;
  albumin_g_dl?: number;
}

export interface AnionGapResult {
  anion_gap: number;
  corrected_anion_gap: number | null;
  category: "high" | "normal" | "low";
  response: string;
}

export interface OsmolarGapRequest {
  sodium: number;
  glucose_mg_dl: number;
  bun_mg_dl: number;
  measured_osm: number;
  ethanol_mg_dl?: number;
}

export interface OsmolarGapResult {
  calculated_osm: number;
  osmolar_gap: number;
  category: "elevated" | "normal";
  response: string;
}

export interface PaediatricFluidRequest {
  weight_kg: number;
}

export interface PaediatricFluidResult {
  weight_kg: number;
  hourly_ml: number;
  daily_ml: number;
  response: string;
}

export interface GcsRequest {
  eye: number;
  verbal: number;
  motor: number;
}

export interface GcsResult {
  total: number;
  eye: number;
  verbal: number;
  motor: number;
  severity: string;
  airway_at_risk: boolean;
  response: string;
}

export interface AldreteRequest {
  activity: number;
  respiration: number;
  circulation: number;
  consciousness: number;
  oxygenation: number;
}

export interface AldreteResult {
  total: number;
  activity: number;
  respiration: number;
  circulation: number;
  consciousness: number;
  oxygenation: number;
  discharge_ready: boolean;
  response: string;
}

export interface HypoglycemiaEvent {
  id: string;
  patient_id: string;
  admission_id: string | null;
  glucose_value: number;
  conscious: boolean;
  severity: string;
  treatment: string | null;
  treatment_given_at: string | null;
  recheck_glucose: number | null;
  recheck_at: string | null;
  resolved: boolean;
  notes: string | null;
  recorded_by: string | null;
  created_at: string;
}

export interface HypoglycemiaView {
  event: HypoglycemiaEvent;
  treatment_advice: string;
}

export interface CreateHypoglycemiaRequest {
  patient_id: string;
  admission_id?: string | null;
  glucose_value: number;
  conscious?: boolean;
  treatment?: string | null;
  notes?: string | null;
}

export interface HypoglycemiaRecheckRequest {
  recheck_glucose: number;
}

export interface MedReconciliation {
  id: string;
  patient_id: string;
  admission_id: string | null;
  transition_type: string;
  status: string;
  notes: string | null;
  reconciled_by: string | null;
  reconciled_at: string | null;
  created_at: string;
}

export interface MedReconciliationItem {
  id: string;
  reconciliation_id: string;
  drug_name: string;
  dose: string | null;
  frequency: string | null;
  route: string | null;
  source: string;
  decision: string | null;
  decision_reason: string | null;
}

export interface MedReconciliationView {
  reconciliation: MedReconciliation;
  items: MedReconciliationItem[];
}

export interface NewMedItem {
  drug_name: string;
  dose?: string | null;
  frequency?: string | null;
  route?: string | null;
  source?: string | null;
}

export interface CreateMedReconciliationRequest {
  patient_id: string;
  admission_id?: string | null;
  transition_type: string;
  notes?: string | null;
  items: NewMedItem[];
}

export interface DecideItemRequest {
  decision: string;
  decision_reason?: string | null;
}

export interface SepsisBundle {
  id: string;
  patient_id: string;
  admission_id: string | null;
  recognised_at: string;
  fluids_indicated: boolean;
  initial_lactate: number | null;
  lactate_measured_at: string | null;
  blood_cultures_at: string | null;
  antibiotics_at: string | null;
  fluids_started_at: string | null;
  vasopressors_at: string | null;
  bundle_compliant: boolean;
  notes: string | null;
  recorded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SepsisBundleElement {
  key: string;
  label: string;
  done: boolean;
  on_time: boolean;
  required: boolean;
}

export interface SepsisBundleView {
  bundle: SepsisBundle;
  elements: SepsisBundleElement[];
}

export interface CreateSepsisBundleRequest {
  patient_id: string;
  admission_id?: string | null;
  recognised_at?: string;
  fluids_indicated?: boolean;
  initial_lactate?: number | null;
  notes?: string | null;
}

export interface UpdateSepsisBundleRequest {
  mark_lactate?: boolean;
  mark_cultures?: boolean;
  mark_antibiotics?: boolean;
  mark_fluids?: boolean;
  mark_vasopressors?: boolean;
  fluids_indicated?: boolean;
  initial_lactate?: number | null;
  notes?: string | null;
}

export interface PewsRequest {
  behaviour: number;
  cardiovascular: number;
  respiratory: number;
  quarter_hourly_nebuliser?: boolean;
  persistent_vomiting?: boolean;
}

export interface PewsResult {
  total: number;
  behaviour: number;
  cardiovascular: number;
  respiratory: number;
  extra: number;
  max_domain: number;
  triggered: boolean;
  response: string;
}

export interface CamIcuRequest {
  rass: number;
  acute_change_or_fluctuating: boolean;
  inattention: boolean;
  disorganized_thinking: boolean;
}

export interface CamIcuResult {
  rass: number;
  assessable: boolean;
  feature1_acute_or_fluctuating: boolean;
  feature2_inattention: boolean;
  feature3_altered_loc: boolean;
  feature4_disorganized_thinking: boolean;
  delirium_present: boolean;
  response: string;
}

export interface CpotRequest {
  facial_expression: number;
  body_movements: number;
  muscle_tension: number;
  ventilator_or_vocalization: number;
  intubated?: boolean;
}

export interface CpotResult {
  total: number;
  facial_expression: number;
  body_movements: number;
  muscle_tension: number;
  ventilator_or_vocalization: number;
  significant_pain: boolean;
  response: string;
}

export interface WellsPeRequest {
  clinical_signs_dvt?: boolean;
  pe_most_likely?: boolean;
  heart_rate_over_100?: boolean;
  immobilization_or_surgery?: boolean;
  previous_dvt_pe?: boolean;
  hemoptysis?: boolean;
  malignancy?: boolean;
}

export interface WellsPeResult {
  score: number;
  risk_tier: string;
  pe_likely: boolean;
  recommended_workup: string;
  response: string;
}

export interface Cha2ds2VascRequest {
  age: number;
  sex_female?: boolean;
  congestive_heart_failure?: boolean;
  hypertension?: boolean;
  diabetes?: boolean;
  stroke_tia_thromboembolism?: boolean;
  vascular_disease?: boolean;
}

export interface Cha2ds2VascResult {
  score: number;
  age_points: number;
  sex_points: number;
  non_sex_score: number;
  anticoagulation: string;
  response: string;
}

export interface HasBledRequest {
  age: number;
  uncontrolled_hypertension?: boolean;
  abnormal_renal_function?: boolean;
  abnormal_liver_function?: boolean;
  stroke?: boolean;
  bleeding_history?: boolean;
  labile_inr?: boolean;
  drugs_antiplatelet_nsaid?: boolean;
  alcohol_excess?: boolean;
}

export interface HasBledResult {
  score: number;
  elderly_point: number;
  risk: string;
  high_risk: boolean;
  response: string;
}

export interface CiwaArRequest {
  nausea_vomiting: number;
  tremor: number;
  paroxysmal_sweats: number;
  anxiety: number;
  agitation: number;
  tactile_disturbances: number;
  auditory_disturbances: number;
  visual_disturbances: number;
  headache: number;
  orientation: number;
}

export interface CiwaArResult {
  total: number;
  severity: string;
  medication_indicated: boolean;
  response: string;
}

export interface ChildPughRequest {
  bilirubin_mg_dl: number;
  albumin_g_dl: number;
  inr: number;
  ascites: string;
  encephalopathy: string;
}

export interface ChildPughResult {
  total: number;
  bilirubin_points: number;
  albumin_points: number;
  inr_points: number;
  ascites_points: number;
  encephalopathy_points: number;
  class: string;
  response: string;
}

export interface SofaRequest {
  pao2_fio2: number;
  respiratory_support?: boolean;
  platelets: number;
  bilirubin_mg_dl: number;
  cardiovascular_score: number;
  gcs: number;
  creatinine_mg_dl: number;
}

export interface SofaResult {
  total: number;
  respiration: number;
  coagulation: number;
  liver: number;
  cardiovascular: number;
  cns: number;
  renal: number;
  mortality_band: string;
  response: string;
}

export interface MeldRequest {
  bilirubin_mg_dl: number;
  inr: number;
  creatinine_mg_dl: number;
  dialysis_twice_past_week?: boolean;
}

export interface MeldResult {
  score: number;
  mortality_band: string;
  response: string;
}

export interface Curb65Request {
  confusion?: boolean;
  urea_over_7?: boolean;
  respiratory_rate_30_plus?: boolean;
  low_blood_pressure?: boolean;
  age: number;
}

export interface Curb65Result {
  score: number;
  age_point: number;
  risk: string;
  disposition: string;
  response: string;
}

export interface GlasgowBlatchfordRequest {
  urea_mmol_l: number;
  hemoglobin_g_dl: number;
  sex_male?: boolean;
  systolic_bp: number;
  pulse_100_plus?: boolean;
  melena?: boolean;
  syncope?: boolean;
  hepatic_disease?: boolean;
  cardiac_failure?: boolean;
}

export interface GlasgowBlatchfordResult {
  score: number;
  urea_points: number;
  hemoglobin_points: number;
  systolic_bp_points: number;
  risk: string;
  response: string;
}

export interface WellsDvtRequest {
  active_cancer?: boolean;
  paralysis_or_immobilisation?: boolean;
  bedridden_or_surgery?: boolean;
  localized_tenderness?: boolean;
  entire_leg_swollen?: boolean;
  calf_swelling_3cm?: boolean;
  pitting_edema?: boolean;
  collateral_veins?: boolean;
  previous_dvt?: boolean;
  alternative_diagnosis?: boolean;
}

export interface WellsDvtResult {
  score: number;
  risk_tier: string;
  dvt_likely: boolean;
  recommended_workup: string;
  response: string;
}

export interface MeowsRequest {
  respiratory_rate: number;
  spo2: number;
  temperature: number;
  systolic_bp: number;
  diastolic_bp: number;
  pulse: number;
  not_alert?: boolean;
}

export interface MeowsParam {
  name: string;
  band: string;
}

export interface MeowsResult {
  params: MeowsParam[];
  yellow_count: number;
  red_count: number;
  triggered: boolean;
  response: string;
}

export interface QsofaRequest {
  respiratory_rate: number;
  systolic_bp: number;
  altered_mentation?: boolean;
}

export interface QsofaResult {
  total: number;
  respiratory_rate: number;
  systolic_bp: number;
  mentation: number;
  high_risk: boolean;
  response: string;
}

export interface News2Request {
  respiratory_rate: number;
  spo2: number;
  on_oxygen?: boolean;
  temperature: number;
  systolic_bp: number;
  pulse: number;
  confused_or_worse?: boolean;
}

export interface News2Result {
  total: number;
  respiratory_rate: number;
  spo2: number;
  supplemental_o2: number;
  temperature: number;
  systolic_bp: number;
  pulse: number;
  consciousness: number;
  any_param_three: boolean;
  risk: string;
  response: string;
}

/** VTE (Padua) risk factors — shared by the create request and the stored assessment. */
export interface VteRiskFactors {
  active_cancer: boolean;
  previous_vte: boolean;
  reduced_mobility: boolean;
  thrombophilia: boolean;
  recent_trauma_surgery: boolean;
  age_over_70: boolean;
  cardiac_resp_failure: boolean;
  acute_mi_stroke: boolean;
  acute_infection_rheum: boolean;
  obesity: boolean;
  hormonal_treatment: boolean;
}

export interface CreateVteRequest extends Partial<VteRiskFactors> {
  patient_id: string;
  admission_id?: string;
  has_bleeding_risk?: boolean;
  prophylaxis_type?: string;
  notes?: string;
}

export interface VteRiskAssessment extends VteRiskFactors {
  id: string;
  patient_id: string;
  admission_id: string | null;
  score: number;
  high_risk: boolean;
  prophylaxis_recommended: boolean;
  has_bleeding_risk: boolean;
  prophylaxis_type: string | null;
  notes: string | null;
  assessed_by: string | null;
  created_at: string;
}

export interface Vital {
  id: string;
  tenant_id: string;
  encounter_id: string;
  temperature: string | null;
  pulse: number | null;
  systolic_bp: number | null;
  diastolic_bp: number | null;
  respiratory_rate: number | null;
  spo2: number | null;
  weight_kg: string | null;
  height_cm: string | null;
  head_circumference_cm: string | null;
  bmi: string | null;
  notes: string | null;
  recorded_by: string;
  recorded_at: string;
  created_at: string;
}

/** Vitals and red-flag payload for POST /api/opd/agentic/triage/classify. */
export interface TriageVitalsInput {
  spo2_pct?: number | null;
  systolic_bp?: number | null;
  heart_rate?: number | null;
  temp_tenths_c?: number | null;
  red_flag_symptom: boolean;
}

/** Deterministic clinical triage acuity bucket. */
export type TriageAcuity = "RedImmediate" | "YellowUrgent" | "GreenRoutine";

/** Response payload for POST /api/opd/agentic/triage/classify. */
export interface TriageAssessment {
  acuity: TriageAcuity;
  reason: string;
  escalate_immediately: boolean;
}

/** A nursing reading with the early-warning score charted with it. */
export interface ScoredVital extends Vital, EwsReadingFields {}

/** `POST /nurse/vitals`: the reading and its score. */
export interface CreatedVital extends Vital {
  ews: EwsView;
}

export interface CreateVitalRequest extends EwsScoringInputs {
  temperature?: number;
  pulse?: number;
  systolic_bp?: number;
  diastolic_bp?: number;
  respiratory_rate?: number;
  spo2?: number;
  weight_kg?: number;
  height_cm?: number;
  head_circumference_cm?: number;
  notes?: string;
}

// -- Structured History Types --

export interface PastMedicalEntry {
  condition: string;
  diagnosed_year?: number;
  status: "active" | "resolved" | "controlled";
  notes?: string;
}

export interface PastSurgicalEntry {
  procedure: string;
  year?: number;
  hospital?: string;
  notes?: string;
}

export interface FamilyHistoryEntry {
  relation: string;
  condition: string;
  age_of_onset?: number;
  is_alive?: boolean;
  notes?: string;
}

export interface SocialHistory {
  smoking?: { status: "never" | "former" | "current"; packs_per_day?: number; years?: number };
  alcohol?: { status: "never" | "occasional" | "moderate" | "heavy"; frequency?: string };
  tobacco_chewing?: { status: "never" | "former" | "current"; details?: string };
  occupation?: string;
  diet?: string;
  exercise?: string;
  notes?: string;
}

export interface ROSSystem {
  abnormal: boolean;
  details?: string;
}

/** Dynamic — keys are configurable per hospital via tenant_settings.clinical.ros_systems */
export type ReviewOfSystems = Record<string, ROSSystem | undefined>;

export interface PhysicalExamination {
  general?: string;
  heent?: string;
  neck?: string;
  cardiovascular?: string;
  respiratory?: string;
  abdomen?: string;
  musculoskeletal?: string;
  neurological?: string;
  skin?: string;
  extremities?: string;
  genitourinary?: string;
  psychiatric?: string;
  /** Findings at a place on the body, picked on the body-site model. */
  findings?: ExamFinding[];
}

/** One examination finding at a place on the body. */
export interface ExamFinding {
  site: string;
  /** FMA concept from the body-site picker; null when typed. */
  site_code: string | null;
  laterality: "left" | "right" | "bilateral" | "midline" | null;
  finding: string;
}

export interface Consultation {
  id: string;
  tenant_id: string;
  encounter_id: string;
  doctor_id: string;
  chief_complaint: string | null;
  history: string | null;
  examination: string | null;
  plan: string | null;
  notes: string | null;
  hpi: string | null;
  past_medical_history: PastMedicalEntry[] | null;
  past_surgical_history: PastSurgicalEntry[] | null;
  family_history: FamilyHistoryEntry[] | null;
  social_history: SocialHistory | null;
  review_of_systems: ReviewOfSystems | null;
  physical_examination: PhysicalExamination | null;
  general_appearance: string | null;
  snomed_codes: Array<{ code: string; display: string }> | null;
  created_at: string;
  updated_at: string;
}

export type DiagnosisSeverity = "mild" | "moderate" | "severe" | "critical";
export type DiagnosisCertainty = "suspected" | "probable" | "confirmed" | "ruled_out";
export type DiagnosisCodingSystem = "icd10" | "icd11" | "snomed";

export interface Diagnosis {
  id: string;
  tenant_id: string;
  encounter_id: string;
  icd_code: string | null;
  icd_system: DiagnosisCodingSystem;
  icd_display: string | null;
  icd_source_url: string | null;
  icd_source_version: string | null;
  icd_provider_mode: string | null;
  description: string;
  is_primary: boolean;
  notes: string | null;
  severity: string | null;
  certainty: string | null;
  onset_date: string | null;
  resolved_date: string | null;
  snomed_code: string | null;
  snomed_display: string | null;
  created_at: string;
  /** Who made the diagnosis; null for diagnoses from before it was kept. */
  recorded_by_name?: string | null;
  updated_by_name?: string | null;
  updated_at?: string | null;
}

export interface CreateDiagnosisRequest {
  icd_code?: string;
  icd_system?: DiagnosisCodingSystem;
  icd_display?: string;
  icd_source_url?: string;
  icd_source_version?: string;
  icd_provider_mode?: string;
  description: string;
  is_primary?: boolean;
  notes?: string;
  severity?: DiagnosisSeverity;
  certainty?: DiagnosisCertainty;
  onset_date?: string;
  resolved_date?: string;
  snomed_code?: string;
  snomed_display?: string;
}

export interface UpdateDiagnosisRequest {
  icd_code?: string;
  icd_system?: DiagnosisCodingSystem;
  icd_display?: string;
  icd_source_url?: string;
  icd_source_version?: string;
  icd_provider_mode?: string;
  description?: string;
  is_primary?: boolean;
  notes?: string;
  severity?: DiagnosisSeverity;
  certainty?: DiagnosisCertainty;
  onset_date?: string | null;
  resolved_date?: string | null;
  snomed_code?: string | null;
  snomed_display?: string | null;
}

// -- SNOMED CT Reference --

export interface SnomedCode {
  id: string;
  code: string;
  display_name: string;
  semantic_tag: string | null;
  is_active: boolean;
  created_at: string;
}

// -- Clinical Corpus / Note Completion --

export type ClinicalCorpusType =
  | "soap_phrase"
  | "medical_term"
  | "lay_term"
  | "icd10"
  | "icd11"
  | "snomed"
  | "loinc"
  | "rxnorm";

export type ClinicalCorpusLicenseStatus =
  | "owned"
  | "open"
  | "licensed"
  | "restricted"
  | "reference_only";

export interface ClinicalCorpusEntry {
  id: string;
  tenant_id: string | null;
  entry_key: string;
  corpus_type: ClinicalCorpusType;
  section: string | null;
  term: string;
  aliases: string[];
  short_text: string | null;
  insert_text: string | null;
  source_name: string;
  source_url: string | null;
  license_name: string | null;
  license_status: ClinicalCorpusLicenseStatus;
  source_version: string | null;
  language: string;
  priority: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SearchClinicalCorpusParams {
  q: string;
  section?: string;
  corpus_type?: ClinicalCorpusType;
  limit?: number;
}

export interface CreateClinicalCorpusEntryRequest {
  corpus_type: ClinicalCorpusType;
  section?: string;
  term: string;
  aliases?: string[];
  short_text?: string;
  insert_text?: string;
  source_name?: string;
  source_url?: string;
  license_name?: string;
  license_status?: ClinicalCorpusLicenseStatus;
  source_version?: string;
  language?: string;
  priority?: number;
}

export interface UpdateClinicalCorpusEntryRequest {
  section?: string;
  term?: string;
  aliases?: string[];
  short_text?: string;
  insert_text?: string;
  source_name?: string;
  source_url?: string;
  license_name?: string;
  license_status?: ClinicalCorpusLicenseStatus;
  source_version?: string;
  language?: string;
  priority?: number;
  is_active?: boolean;
}

// -- Terminology Service --

export type TerminologySystem = "icd11" | "icd10" | "snomed";

export type TerminologyProviderMode =
  | "official_api_cache"
  | "official_api_cloud"
  | "official_api_local"
  | "official_release_cache"
  | "local_cache"
  /** The hospital's own licensed ICD-10 catalogue. */
  | "hospital_catalogue";

export interface TerminologySearchResult {
  system: TerminologySystem;
  code: string;
  display: string;
  semantic_tag: string | null;
  source: string;
  source_url: string | null;
  source_version: string | null;
  active: boolean;
  provider_mode: TerminologyProviderMode;
  corpus_entry_id: string | null;
}

export interface TerminologySearchResponse {
  results: TerminologySearchResult[];
  suggestions: string[];
}

export interface SearchTerminologyParams {
  system: TerminologySystem;
  q: string;
  limit?: number;
  semantic_tag?: string;
}

export interface LookupTerminologyParams {
  system: TerminologySystem;
  code: string;
}

// -- Wait Time Estimation --

export interface WaitEstimate {
  /**
   * Minutes, or `null` when this queue has not been measured yet.
   *
   * It was previously always `queue_position * 10`: the server averaged
   * `completed_at - called_at`, no row had ever carried both, and the fallback
   * turned "never measured" into a figure shown to desks and to patients'
   * phones as fact. Render the position alone when this is null.
   */
  estimated_minutes: number | null;
  queue_position: number;
  /** Median, not mean — consultation times are right-skewed. */
  median_consultation_minutes: number | null;
  /** How many completed consultations back this, so a guess reads as one. */
  sample_count: number;
}

// -- Multi-Doctor Appointment Group --

export interface SlotRequest {
  doctor_id: string;
  department_id: string;
  appointment_date: string;
  slot_start: string;
  slot_end: string;
  appointment_type?: AppointmentType;
  notes?: string;
}

export interface BookAppointmentGroupRequest {
  patient_id: string;
  slot_requests: SlotRequest[];
}

// -- OPD → IPD Admission --

export interface AdmitFromOpdRequest {
  department_id: string;
  ward_id?: string;
  bed_id?: string;
  doctor_id?: string;
  notes?: string;
}

export interface AdmitFromOpdResponse {
  ipd_encounter: Encounter;
  admission: Admission;
  vitals_copied: number;
  diagnoses_copied: number;
  prescriptions_copied: number;
}

// -- Available Beds --

export interface AvailableBed {
  bed_id: string;
  bed_number: string;
  ward_id: string | null;
  ward_name: string | null;
  room_number: string | null;
  bed_type: string | null;
  is_isolation: boolean;
}

// -- Chief Complaint Masters --

export interface ChiefComplaintMaster {
  id: string;
  tenant_id: string;
  name: string;
  category: string | null;
  synonyms: string[];
  suggested_icd: string[];
  is_active: boolean;
  created_at: string;
}

export interface Prescription {
  id: string;
  tenant_id: string;
  encounter_id: string;
  doctor_id: string;
  notes: string | null;
  order_mode: RxOrderMode;
  transcribed_by: string | null;
  read_back_confirmed: boolean;
  countersign_due_at: string | null;
  is_signed: boolean;
  repeats_allowed: number;
  repeat_interval_days: number | null;
  repeats_used: number;
  valid_until: string | null;
  created_at: string;
  updated_at: string;
}
