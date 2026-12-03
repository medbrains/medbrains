import { brandingApi } from "@medbrains/api/modules/branding";
import { printDataApi } from "@medbrains/api/modules/print-data";

/** The hospital's marks for the header: emblem, name banner and display name. */
export const brandingService = {
  getBrandingMarks: () => brandingApi.getBrandingMarks(),
  /** The letterhead every print carries: name, address, phone (`dashboard.view`, every role). */
  getLetterhead: () => printDataApi.getHospitalBrandingPrintData(),
};
