import { Alert, Badge, Button, Group, Modal, Stack } from "@mantine/core";
import { useHasAnyPermission, useHasPermission } from "@medbrains/stores";
import {
  type Diagnosis,
  type LabOrder,
  type LabTestCatalog,
  type Note,
  P,
  type PrescriptionWithItems,
  type Vital,
} from "@medbrains/types";
import { IconLock, IconPrinter } from "@tabler/icons-react";
import { useRef } from "react";
import {
  PRINT_LETTERHEAD_CSS,
  PrintLetterhead,
  usePrintLetterhead,
} from "@/components/PrintLetterhead";
import { HandSignature } from "@/components/PrintSignatureBlock";
import {
  buildCopyPrintHtml,
  copyPrintStyles,
  PRINT_COPY_PACKETS,
  printCopyRouteLabel,
} from "@/utils/printCopies";
import {
  appStyleSheets,
  newestVitals,
  noteSignature,
  plainSection,
  SOAP_SECTIONS,
  signedConsultation,
  visitDay,
} from "./visit-summary-note";
import styles from "./visit-summary-print.module.scss";

interface VisitSummaryPrintProps {
  opened: boolean;
  onClose: () => void;
  patientName: string;
  uhid: string;
  /** The visit's own date (`encounters.encounter_date`), never the day it is printed. */
  visitDate: string;
  vitals: Vital[];
  /** The visit's clinical notes; the summary uses the latest signed consultation (SOAP) note. */
  notes: Note[];
  diagnoses: Diagnosis[];
  prescriptions: PrescriptionWithItems[];
  labOrders: LabOrder[];
  labCatalog: LabTestCatalog[];
}

function escapePrintText(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char] ?? char;
  });
}

const VISIT_SUMMARY_PRINT_COPIES = PRINT_COPY_PACKETS.visitSummary;

export function VisitSummaryPrint({
  opened,
  onClose,
  patientName,
  uhid,
  visitDate,
  vitals,
  notes,
  diagnoses,
  prescriptions,
  labOrders,
  labCatalog,
}: VisitSummaryPrintProps) {
  const printRef = useRef<HTMLDivElement>(null);
  const letterhead = usePrintLetterhead();
  const note = signedConsultation(notes);
  /** A SOAP section of the signed note, as words. */
  const noteText = (code: string) => plainSection(note, code);
  const canViewPatient = useHasPermission(P.PATIENTS.VIEW);
  const canPrintVisitSummary = useHasAnyPermission([
    P.OPD.QUEUE_VIEW,
    P.OPD.VISIT_UPDATE,
    P.OPD.VITALS.LIST,
    P.OPD.DIAGNOSES.LIST,
    P.PHARMACY.PRESCRIPTIONS_VIEW,
    P.LAB.ORDERS_VIEW,
    P.MRD.CASE_SHEETS_GENERATE,
  ]);
  const canPrint = canViewPatient && canPrintVisitSummary;

  const getTestName = (testId: string) => {
    const test = labCatalog.find((t) => t.id === testId);
    return test ? test.name : "—";
  };

  const handlePrint = () => {
    if (!canPrint) return;
    const content = printRef.current;
    if (!content) return;

    const printWindow = window.open("", "_blank", "width=800,height=900");
    if (!printWindow) return;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Visit Summary - ${escapePrintText(patientName)}</title>
          ${appStyleSheets()}
          <style>
            ${PRINT_LETTERHEAD_CSS}
            .header .mb-lh { justify-content: center; }
            ${copyPrintStyles()}
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          ${buildCopyPrintHtml(content.innerHTML, VISIT_SUMMARY_PRINT_COPIES)}
          <script>window.onload = function() { window.print(); window.close(); }</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const formattedDate = visitDay(visitDate).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const latestVitals = newestVitals(vitals);

  return (
    <Modal opened={opened} onClose={onClose} title="Visit Summary Preview" size="xl">
      <Stack>
        {!canPrint && (
          <Alert color="orange" variant="light" icon={<IconLock size={16} />}>
            Visit summary printing requires patient view and OPD clinical, prescription, lab, or MRD
            case-sheet permission.
          </Alert>
        )}
        <style>{PRINT_LETTERHEAD_CSS}</style>
        <div ref={printRef}>
          {canPrint && (
            <div className={styles.printContainer}>
              {/* Hospital Header */}
              <div className={styles.header}>
                <PrintLetterhead letterhead={letterhead} />
              </div>

              <div className={styles.summaryTitle}>OPD Visit Summary</div>

              {/* Patient Info */}
              <div className={styles.patientGrid}>
                <div className={styles.field}>
                  <span className={styles.fieldLabel}>Patient:</span>
                  <span className={styles.fieldValue}>{patientName}</span>
                </div>
                <div className={styles.field}>
                  <span className={styles.fieldLabel}>UHID:</span>
                  <span className={styles.fieldValue}>{uhid}</span>
                </div>
                <div className={styles.field}>
                  <span className={styles.fieldLabel}>Visit Date:</span>
                  <span className={styles.fieldValue}>{formattedDate}</span>
                </div>
                {note && (
                  <div className={styles.field}>
                    <span className={styles.fieldLabel}>Doctor:</span>
                    <span className={styles.fieldValue}>{note.author_name}</span>
                  </div>
                )}
              </div>

              {/* Vitals */}
              {latestVitals && (
                <>
                  <div className={styles.sectionTitle}>Vitals</div>
                  <div className={styles.vitalsGrid}>
                    {latestVitals.temperature != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>Temp</div>
                        <div className={styles.vitalValue}>{latestVitals.temperature}°F</div>
                      </div>
                    )}
                    {latestVitals.pulse != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>Pulse</div>
                        <div className={styles.vitalValue}>{latestVitals.pulse}/min</div>
                      </div>
                    )}
                    {latestVitals.systolic_bp != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>BP</div>
                        <div className={styles.vitalValue}>
                          {latestVitals.systolic_bp}/{latestVitals.diastolic_bp}
                        </div>
                      </div>
                    )}
                    {latestVitals.spo2 != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>SpO2</div>
                        <div className={styles.vitalValue}>{latestVitals.spo2}%</div>
                      </div>
                    )}
                    {latestVitals.respiratory_rate != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>RR</div>
                        <div className={styles.vitalValue}>{latestVitals.respiratory_rate}/min</div>
                      </div>
                    )}
                    {latestVitals.weight_kg != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>Weight</div>
                        <div className={styles.vitalValue}>{latestVitals.weight_kg} kg</div>
                      </div>
                    )}
                    {latestVitals.height_cm != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>Height</div>
                        <div className={styles.vitalValue}>{latestVitals.height_cm} cm</div>
                      </div>
                    )}
                    {latestVitals.bmi != null && (
                      <div className={styles.vitalItem}>
                        <div className={styles.vitalLabel}>BMI</div>
                        <div className={styles.vitalValue}>{latestVitals.bmi}</div>
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* Consultation: the signed SOAP note only */}
              <div className={styles.sectionTitle}>Consultation Notes</div>
              {!note && (
                <div className={styles.soapSection}>
                  No signed consultation note for this visit.
                </div>
              )}
              {SOAP_SECTIONS.map(([code, label]) => {
                const text = noteText(code);
                return text ? (
                  <div key={code} className={styles.soapSection}>
                    <div className={styles.soapLabel}>{label}:</div>
                    <div className={styles.soapContent}>{text}</div>
                  </div>
                ) : null;
              })}

              {/* Diagnoses */}
              {diagnoses.length > 0 && (
                <>
                  <div className={styles.sectionTitle}>Diagnoses</div>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Description</th>
                        <th>Type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diagnoses.map((d) => (
                        <tr key={d.id}>
                          <td>{d.icd_code ?? "—"}</td>
                          <td>{d.description}</td>
                          <td>{d.is_primary ? "Primary" : "Secondary"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}

              {/* Prescriptions */}
              {prescriptions.length > 0 && (
                <>
                  <div className={styles.sectionTitle}>Prescriptions</div>
                  {prescriptions.map((p) => (
                    <table key={p.prescription.id} className={styles.table}>
                      <thead>
                        <tr>
                          <th>Drug</th>
                          <th>Dosage</th>
                          <th>Frequency</th>
                          <th>Duration</th>
                          <th>Route</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.items.map((item) => (
                          <tr key={item.id}>
                            <td style={{ fontWeight: 600 }}>{item.drug_name}</td>
                            <td>{item.dosage}</td>
                            <td>{item.frequency}</td>
                            <td>{item.duration}</td>
                            <td>{item.route ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ))}
                </>
              )}

              {/* Lab Orders */}
              {labOrders.length > 0 && (
                <>
                  <div className={styles.sectionTitle}>Investigations Ordered</div>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Test</th>
                        <th>Priority</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {labOrders.map((order) => (
                        <tr key={order.id}>
                          <td>{getTestName(order.test_id)}</td>
                          <td>{order.priority.toUpperCase()}</td>
                          <td>{order.status.replace(/_/g, " ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}

              {/* Footer */}
              <div className={styles.footer}>
                <div style={{ fontSize: "12px", color: "#555" }}>
                  Printed: {new Date().toLocaleDateString("en-IN")}
                </div>
                <div style={{ maxWidth: 320 }}>{noteSignature(note) ?? <HandSignature />}</div>
              </div>
            </div>
          )}
        </div>

        {canPrint && (
          <Group gap={6} className={styles.noPrint}>
            {VISIT_SUMMARY_PRINT_COPIES.map((copy) => (
              <Badge key={copy.label} variant="light" color="violet">
                {printCopyRouteLabel(copy)}
              </Badge>
            ))}
          </Group>
        )}

        <Group justify="flex-end" className={styles.noPrint}>
          <Button variant="subtle" onClick={onClose}>
            Close
          </Button>
          <Button
            leftSection={<IconPrinter size={16} />}
            onClick={handlePrint}
            disabled={!canPrint}
          >
            Print Summary
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
