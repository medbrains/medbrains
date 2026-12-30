// Billing BillingPageInner — split from billing.tsx (pure move).

import { Group, Progress, Select, Stack, Tabs, Text, Tooltip } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useHasAnyPermission, useHasPermission } from "@medbrains/stores";
import type { Invoice } from "@medbrains/types";
import { billingInvoiceBalanceSignal, billingInvoiceStatusSignal, P } from "@medbrains/types";
import {
  IconCash,
  IconCopy,
  IconEye,
  IconListCheck,
  IconPlus,
  IconReceipt,
  IconShieldHalf,
  IconX,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import type { Column, SortState } from "@/components";
import { DataTable, OperationalSignal, PageHeader } from "@/components";
import { PatientContextBanner } from "@/components/Patient/PatientContextBanner";
import { PatientFlowNavigator } from "@/components/Patient/PatientFlowNavigator";
import { PatientNameCell } from "@/components/PatientNameCell";
import { PrintDocumentIconMenu } from "@/components/Print/PrintDocumentIconMenu";
import { Alert, Button, IconButton, OverflowTabBar, toast } from "@/components/ui";
import { billingService } from "@/services/billing.service";
import { PaymentExceptionsSettings } from "../admin/settings/PaymentExceptionsSettings";
import {
  billingAdmissionFilterFromSearchParams,
  billingEncounterFilterFromSearchParams,
  billingHandoffActionFromSearchParams,
} from "../billing-workspace";
import {
  BankReconTab,
  ConcessionsTab,
  ErpExportTab,
  FinancialMisTab,
  GstTdsTab,
  JournalEntriesTab,
} from "./accounting-tabs";
import { AdvancesTab } from "./advances";
import { AuditLogTab } from "./audit-log";
import { useBillingTabs } from "./billing-tabs";
import { ChargeAttentionTab } from "./charge-attention/ChargeAttentionTab";
import { ChargeMasterTab } from "./charge-master";
import { CorporateTab } from "./corporate";
import { CreateInvoiceDrawer } from "./create-invoice-drawer";
import { CreditPatientsTab } from "./credit-patients";
import { DayCloseTab } from "./day-close";
import { InstallmentsTab } from "./installments";
import { InsuranceClaimsTab } from "./insurance-claims";
import { PackagesTab } from "./packages";
import { RatePlansTab } from "./rate-plans";
import { RefundsCreditsTab } from "./refunds-credits";
import { ReportsTab } from "./reports";
import { BillingSettingsTab } from "./settings";
import { InsuranceSettlementsTab } from "./settlements/InsuranceSettlementsTab";
import {
  BILLING_INVOICE_STATUS_OPTIONS,
  invoiceBalance,
  invoiceBalanceLabel,
  invoiceDisplayStatus,
  invoiceIsPayable,
  invoiceStatusLabel,
  isBillingTab,
  isInvoiceStatus,
  money,
} from "./shared";

export function BillingPageInner() {
  const { t } = useTranslation("billing");
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreate = useHasPermission(P.BILLING.INVOICES_CREATE);
  const canPay = useHasPermission(P.BILLING.PAYMENTS_CREATE);
  const canManageCatalog = useHasPermission(P.BILLING.CATALOG_MANAGE);
  const canCorporate = useHasPermission(P.BILLING.CORPORATE_LIST);
  const canCorporateManage = useHasPermission(P.BILLING.CORPORATE_CREATE);
  const canAdvances = useHasAnyPermission([
    P.BILLING.ADVANCES_LIST,
    P.BILLING.ADVANCES_ADJUST,
    P.BILLING.ADVANCES_REFUND,
  ]);
  const canReports = useHasPermission(P.BILLING.REPORTS_VIEW);
  const canDayClose = useHasAnyPermission([P.BILLING.DAY_CLOSE_CREATE, P.BILLING.DAY_CLOSE_VERIFY]);
  const canWriteOff = useHasPermission(P.BILLING.WRITE_OFF_CREATE);
  const canAudit = useHasPermission(P.BILLING.AUDIT_VIEW);
  const canCredit = useHasPermission(P.BILLING.CREDIT_LIST);
  const canJournal = useHasPermission(P.BILLING.JOURNAL_LIST);
  const canBankRecon = useHasPermission(P.BILLING.BANK_RECON_LIST);
  const canTds = useHasPermission(P.BILLING.TDS_LIST);
  const canGst = useHasPermission(P.BILLING.GST_RETURNS_LIST);
  const canErp = useHasPermission(P.BILLING.ERP_EXPORT);
  const canConcessions = useHasPermission(P.BILLING.CONCESSIONS_LIST);
  const canApproveConcessions = useHasPermission(P.BILLING.CONCESSIONS_APPROVE);
  const canReconcile = useHasPermission(P.BILLING.PAYMENTS_RECONCILE);
  const canChargeAttention = useHasAnyPermission([
    P.BILLING.CHARGE_ATTENTION.VIEW,
    P.BILLING.LEAKAGE.VIEW,
  ]);
  const canSettlements = useHasAnyPermission([
    P.BILLING.CLAIMS.SETTLEMENT.RECORD,
    P.BILLING.CLAIMS.SETTLEMENT.APPROVE,
  ]);
  const [page, setPage] = useState(1);
  const [invoiceSort, setInvoiceSort] = useState<SortState | null>(null);
  const [createOpened, { open: openCreate, close: closeCreate }] = useDisclosure(false);
  const { tabs: billingTabs, visible: visibleBillingTabs } = useBillingTabs(t, {
    canDayClose,
    canAudit,
    canCredit,
    canGst,
    canJournal,
    canBankRecon,
    canErp,
    canConcessions,
    canChargeAttention,
    canSettlements,
    canReconcile,
    canAdvances,
    canCorporate,
    canReports,
  });
  const requestedTab = searchParams.get("tab");
  const selectedTab =
    isBillingTab(requestedTab) && visibleBillingTabs.has(requestedTab) ? requestedTab : "invoices";
  const patientFilterId = searchParams.get("patient_id")?.trim() || null;
  const admissionFilterId = billingAdmissionFilterFromSearchParams(searchParams);
  const encounterFilterId = billingEncounterFilterFromSearchParams(searchParams);
  const requestedStatus = searchParams.get("status");
  const filterStatus = isInvoiceStatus(requestedStatus) ? requestedStatus : null;
  const activeHandoff = billingHandoffActionFromSearchParams(searchParams);

  const setBillingParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  };
  const clearBillingHandoff = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("action");
    next.delete("source");
    setSearchParams(next, { replace: true });
  };
  const clearPatientBillingFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("patient_id");
    next.delete("admission_id");
    next.delete("encounter_id");
    next.delete("action");
    next.delete("source");
    setSearchParams(next, { replace: true });
  };

  const setSelectedTab = (value: string | null) => {
    setBillingParam("tab", value && visibleBillingTabs.has(value) ? value : "invoices");
  };

  const params: Record<string, string> = { page: String(page), per_page: "20" };
  if (filterStatus) params.status = filterStatus;
  if (patientFilterId) params.patient_id = patientFilterId;
  if (encounterFilterId) params.encounter_id = encounterFilterId;
  if (admissionFilterId) params.admission_id = admissionFilterId;
  if (invoiceSort) {
    params.sort = invoiceSort.key;
    params.order = invoiceSort.dir;
  }

  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["invoices", params],
    queryFn: () => billingService.listInvoices(params),
  });
  const invoices = data?.invoices ?? [];
  const firstPayableInvoice = invoices.find(invoiceIsPayable);

  const cloneMutation = useMutation({
    mutationFn: (id: string) => billingService.cloneInvoice(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["invoices"] });
      toast.success("Invoice duplicated as draft", { title: "Cloned" });
    },
    onError: () => toast.error("Failed to clone invoice", { title: "Error" }),
  });

  const columns = [
    {
      key: "invoice_number",
      label: "Invoice #",
      sortable: true,
      render: (row: Invoice) => <Text fw={600}>{row.invoice_number}</Text>,
    },
    {
      key: "patient_id",
      label: "Patient",
      render: (row: Invoice) => <PatientNameCell patientId={row.patient_id} />,
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (row: Invoice) => {
        const displayStatus = invoiceDisplayStatus(row);
        const statusSignal = billingInvoiceStatusSignal(displayStatus);
        return (
          <Group gap={6}>
            <OperationalSignal
              label={invoiceStatusLabel(t, displayStatus)}
              shape={statusSignal.shape}
              size="xs"
              tone={statusSignal.tone}
            />
            {row.notes === "Auto-generated" && (
              <OperationalSignal label={t("auto")} shape="token" size="xs" tone="active" />
            )}
            {row.is_interim && (
              <OperationalSignal label={t("interim")} shape="token" size="xs" tone="blocked" />
            )}
            {row.corporate_id && (
              <OperationalSignal label={t("corporate")} shape="token" size="xs" tone="active" />
            )}
            {row.is_er_deferred && (
              <OperationalSignal label={t("erDeferred")} shape="diamond" size="xs" tone="risk" />
            )}
            {row.cloned_from_id && (
              <OperationalSignal label={t("cloned")} shape="token" size="xs" tone="neutral" />
            )}
          </Group>
        );
      },
    },
    {
      key: "total_amount",
      label: "Total",
      sortable: true,
      fieldAccessKey: "billing.amount",
      accessor: (row: Invoice) => row.total_amount,
      fieldKind: "money",
      render: (row: Invoice) => <Text size="sm">₹{money(row.total_amount)}</Text>,
    },
    {
      key: "paid_amount",
      label: "Paid",
      fieldAccessKey: "billing.amount",
      accessor: (row: Invoice) => row.paid_amount,
      fieldKind: "money",
      render: (row: Invoice) => {
        const paid = Number(row.paid_amount);
        const total = Number(row.total_amount);
        const percent = total > 0 ? Math.min(100, Math.max(0, (paid / total) * 100)) : 0;
        return (
          <Stack gap={2}>
            <Text size="sm" fw={paid > 0 ? 600 : 400}>
              ₹{money(row.paid_amount)}
            </Text>
            {paid > 0 && paid < total && (
              <Progress
                value={percent}
                size={4}
                color="warning"
                aria-label={t("billingSignals.paymentProgress")}
              />
            )}
          </Stack>
        );
      },
    },
    {
      key: "balance",
      label: "Balance",
      fieldAccessKey: "billing.amount",
      accessor: invoiceBalance,
      fieldKind: "money",
      render: (row: Invoice) => {
        const balance = invoiceBalance(row);
        const balanceSignal = billingInvoiceBalanceSignal(balance, true);
        return (
          <OperationalSignal
            label={invoiceBalanceLabel(t, balanceSignal)}
            shape={balanceSignal.shape}
            size="xs"
            tone={balanceSignal.tone}
            value={`₹${money(balance)}`}
          />
        );
      },
    },
    {
      key: "created_at",
      label: "Date",
      render: (row: Invoice) => (
        <Text size="sm">{new Date(row.created_at).toLocaleDateString()}</Text>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      requiredPermissions: [P.BILLING.INVOICES_VIEW],
      render: (row: Invoice) => (
        <Group gap={4}>
          <Tooltip label="View">
            <IconButton
              tone="default"
              onClick={() => navigate(`/billing/invoices/${row.id}`)}
              aria-label={`Open invoice ${row.invoice_number}`}
            >
              <IconEye size={16} />
            </IconButton>
          </Tooltip>
          <PrintDocumentIconMenu
            idKind="invoice"
            recordId={row.id}
            recordLabel={row.invoice_number}
          />
          {canCreate && (
            <Tooltip label="Clone">
              <IconButton
                tone="default"
                aria-label="Clone"
                onClick={() => cloneMutation.mutate(row.id)}
                loading={cloneMutation.isPending}
              >
                <IconCopy size={16} />
              </IconButton>
            </Tooltip>
          )}
          {activeHandoff === "payment" && canPay && invoiceIsPayable(row) && (
            <Tooltip label="Collect payment">
              <IconButton
                tone="default"
                onClick={() => navigate(`/billing/invoices/${row.id}?action=payment`)}
                aria-label={`Collect payment for invoice ${row.invoice_number}`}
              >
                <IconCash size={16} />
              </IconButton>
            </Tooltip>
          )}
        </Group>
      ),
    },
  ] satisfies Column<Invoice>[];

  return (
    <div>
      <PageHeader
        title={t("title.billing")}
        subtitle={t("subtitle.invoicesAndPayments")}
        icon={<IconReceipt size={20} stroke={1.5} />}
        color="orange"
        actions={
          <Group gap="xs">
            <Button
              tone="ghost"
              leftSection={<IconListCheck size={16} />}
              onClick={() => navigate("/billing/worklist")}
            >
              Worklist
            </Button>
            {canCorporate && (
              <Button
                tone="ghost"
                leftSection={<IconShieldHalf size={16} />}
                onClick={() => navigate("/billing/tpa-pipeline")}
              >
                TPA pipeline
              </Button>
            )}
            {canPay && (
              <Button
                tone="secondary"
                leftSection={<IconCash size={16} />}
                onClick={() => navigate("/billing/counter")}
              >
                Cashier counter
              </Button>
            )}
            {canCreate && (
              <Button tone="primary" leftSection={<IconPlus size={16} />} onClick={openCreate}>
                {t("button.newInvoice")}
              </Button>
            )}
          </Group>
        }
      />

      {patientFilterId && (
        <Stack gap="xs" mb="md">
          <PatientContextBanner patientId={patientFilterId} hideLoadingState variant="financial" />
          <Group justify="space-between" align="center">
            <PatientFlowNavigator
              patientId={patientFilterId}
              active="billing"
              activeEncounterId={encounterFilterId}
              activeAdmissionId={admissionFilterId}
              activeAdmissionStatus={admissionFilterId ? "admitted" : null}
              activeOrderContext={admissionFilterId ? "ipd" : encounterFilterId ? "opd" : null}
              compact
            />
            <Button
              tone="ghost"
              size="xs"
              leftSection={<IconX size={14} />}
              onClick={clearPatientBillingFilter}
            >
              {t("button.allBilling")}
            </Button>
          </Group>
          {activeHandoff && (
            <Alert
              tone={activeHandoff === "payment" ? "warning" : "success"}
              title={
                activeHandoff === "payment"
                  ? t("handoff.payment.title")
                  : t("handoff.dischargeBill.title")
              }
            >
              <Group justify="space-between" align="center" gap="sm">
                <Stack gap={6}>
                  <Text size="sm">
                    {activeHandoff === "payment"
                      ? t("handoff.payment.message")
                      : t("handoff.dischargeBill.message")}
                  </Text>
                  <Group gap={6}>
                    <OperationalSignal
                      label={t("billingSignals.filteredInvoices", { count: invoices.length })}
                      shape="token"
                      size="xs"
                      tone="active"
                    />
                    <OperationalSignal
                      label={
                        firstPayableInvoice
                          ? t("billingSignals.payableReady")
                          : t("billingSignals.noPayableInvoice")
                      }
                      shape={firstPayableInvoice ? "pill" : "diamond"}
                      size="xs"
                      tone={firstPayableInvoice ? "ready" : "blocked"}
                    />
                  </Group>
                </Stack>
                <Group gap="xs">
                  {activeHandoff === "payment" && firstPayableInvoice && canPay && (
                    <Button
                      tone="primary"
                      size="xs"
                      leftSection={<IconCash size={14} />}
                      onClick={() =>
                        navigate(`/billing/invoices/${firstPayableInvoice.id}?action=payment`)
                      }
                    >
                      {t("button.openPayableInvoice")}
                    </Button>
                  )}
                  {activeHandoff === "discharge_bill" && canCreate && (
                    <Button tone="primary" size="xs" onClick={openCreate}>
                      {t("button.newInvoice")}
                    </Button>
                  )}
                  <Button tone="ghost" size="xs" onClick={clearBillingHandoff}>
                    {t("button.dismiss")}
                  </Button>
                </Group>
              </Group>
            </Alert>
          )}
        </Stack>
      )}

      <Tabs value={selectedTab} onChange={setSelectedTab} keepMounted={false}>
        <OverflowTabBar items={billingTabs} activeTab={selectedTab} onSelectTab={setSelectedTab} />

        <Tabs.Panel value="invoices">
          <Group mb="md">
            <Select
              placeholder="Status"
              data={BILLING_INVOICE_STATUS_OPTIONS}
              value={filterStatus}
              onChange={(value) => {
                setPage(1);
                setBillingParam("status", value);
              }}
              clearable
              w={180}
            />
          </Group>
          <DataTable
            columns={columns}
            data={invoices}
            loading={isLoading}
            page={page}
            totalPages={data ? Math.ceil(data.total / data.per_page) : 1}
            onPageChange={setPage}
            sort={invoiceSort}
            onSortChange={(next) => {
              setInvoiceSort(next);
              setPage(1);
            }}
            rowKey={(row) => row.id}
            virtualized="auto"
            virtualizeAt={40}
            virtualRowHeight={58}
            tableMaxHeight="calc(100vh - 360px)"
          />
        </Tabs.Panel>

        <Tabs.Panel value="charge-master">
          <ChargeMasterTab canCreate={canManageCatalog} />
        </Tabs.Panel>
        <Tabs.Panel value="packages">
          <PackagesTab canCreate={canManageCatalog} />
        </Tabs.Panel>
        <Tabs.Panel value="rate-plans">
          <RatePlansTab canCreate={canManageCatalog} />
        </Tabs.Panel>
        <Tabs.Panel value="refunds">
          <RefundsCreditsTab canCreate={canCreate} canWriteOff={canWriteOff} />
        </Tabs.Panel>
        {canCorporate && (
          <Tabs.Panel value="insurance">
            <InsuranceClaimsTab canCreate={canCorporateManage} canWriteOff={canWriteOff} />
          </Tabs.Panel>
        )}
        {canAdvances && (
          <Tabs.Panel value="advances">
            <AdvancesTab />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="installments">
          <InstallmentsTab />
        </Tabs.Panel>
        {canCorporate && (
          <Tabs.Panel value="corporate">
            <CorporateTab />
          </Tabs.Panel>
        )}
        {canReports && (
          <Tabs.Panel value="reports">
            <ReportsTab />
          </Tabs.Panel>
        )}

        {canDayClose && (
          <Tabs.Panel value="day-close">
            <DayCloseTab />
          </Tabs.Panel>
        )}

        {canAudit && (
          <Tabs.Panel value="audit-log">
            <AuditLogTab />
          </Tabs.Panel>
        )}

        {canCredit && (
          <Tabs.Panel value="credit-patients">
            <CreditPatientsTab />
          </Tabs.Panel>
        )}

        {canGst && (
          <Tabs.Panel value="gst-tds">
            <GstTdsTab canTds={canTds} />
          </Tabs.Panel>
        )}

        {canJournal && (
          <Tabs.Panel value="journal">
            <JournalEntriesTab />
          </Tabs.Panel>
        )}

        {canBankRecon && (
          <Tabs.Panel value="bank-recon">
            <BankReconTab />
          </Tabs.Panel>
        )}

        <Tabs.Panel value="financial-mis">
          <FinancialMisTab />
        </Tabs.Panel>

        {canErp && (
          <Tabs.Panel value="erp-export">
            <ErpExportTab />
          </Tabs.Panel>
        )}

        {canConcessions && (
          <Tabs.Panel value="concessions">
            <ConcessionsTab canApprove={canApproveConcessions} />
          </Tabs.Panel>
        )}

        {canChargeAttention && (
          <Tabs.Panel value="charge-attention">
            <ChargeAttentionTab />
          </Tabs.Panel>
        )}

        {canSettlements && (
          <Tabs.Panel value="insurance-settlements">
            <InsuranceSettlementsTab />
          </Tabs.Panel>
        )}

        {canReconcile && (
          <Tabs.Panel value="payment-exceptions">
            <PaymentExceptionsSettings />
          </Tabs.Panel>
        )}

        <Tabs.Panel value="settings">
          <BillingSettingsTab />
        </Tabs.Panel>
      </Tabs>

      <CreateInvoiceDrawer
        key={`${patientFilterId ?? "all-billing"}:${encounterFilterId ?? "all-encounters"}:${admissionFilterId ?? "all-admissions"}`}
        opened={createOpened}
        onClose={closeCreate}
        initialPatientId={patientFilterId ?? ""}
        initialEncounterId={encounterFilterId ?? ""}
        initialAdmissionId={admissionFilterId ?? ""}
      />
    </div>
  );
}
