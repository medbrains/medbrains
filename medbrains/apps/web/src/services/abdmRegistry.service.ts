import { abdmApi } from "@medbrains/api/modules/abdm";
import type {
  HfrDetailedInformation,
  HfrFacilityInformation,
  HfrFacilitySearch,
  HfrLinkedProgramIds,
  HfrMasterKind,
  HprSignInRequest,
  LinkHfrRequest,
  SetHprRequest,
} from "@medbrains/types";

export const abdmRegistryService = {
  listFacilityHfr: () => abdmApi.listFacilityHfr(),
  linkFacilityHfr: (id: string, data: LinkHfrRequest) => abdmApi.linkFacilityHfr(id, data),
  signInHpr: (data: HprSignInRequest) => abdmApi.signInHpr(data),
  getHfrMaster: (kind: HfrMasterKind, code?: string, code2?: string) =>
    abdmApi.getHfrMaster(kind, code, code2),
  searchHfrFacilities: (data: HfrFacilitySearch) => abdmApi.searchHfrFacilities(data),
  getHfrOnboarding: (id: string) => abdmApi.getHfrOnboarding(id),
  saveHfrBasic: (id: string, data: HfrFacilityInformation) => abdmApi.saveHfrBasic(id, data),
  saveHfrAdditional: (id: string, data: HfrLinkedProgramIds) => abdmApi.saveHfrAdditional(id, data),
  saveHfrDetailed: (id: string, data: HfrDetailedInformation) => abdmApi.saveHfrDetailed(id, data),
  submitHfrFacility: (id: string) => abdmApi.submitHfrFacility(id),
  getHprCoverage: () => abdmApi.getHprCoverage(),
  setDoctorHprId: (id: string, data: SetHprRequest) => abdmApi.setDoctorHprId(id, data),
  verifyDoctorHprId: (id: string) => abdmApi.verifyDoctorHprId(id),
};
