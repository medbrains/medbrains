import {
  IconActivityHeartbeat,
  IconBabyBottle,
  IconBabyCarriage,
  IconBed,
  IconBellRinging,
  IconBottle,
  IconBrain,
  IconCandy,
  IconClipboardList,
  IconDroplet,
  IconDropletFilled,
  IconDroplets,
  IconFlask,
  IconHeartbeat,
  IconHeartRateMonitor,
  IconLogout,
  IconLungs,
  IconLungsFilled,
  IconMedicalCross,
  IconMoodConfuzed,
  IconMoodSad,
  IconPill,
  IconReportMedical,
  IconSalad,
  IconStethoscope,
  IconUserHeart,
  IconVirus,
  IconWalk,
  IconWaveSine,
} from "@tabler/icons-react";
import type { OverflowTabItem } from "@/components/ui";

export interface CareViewTabPermissions {
  canEws: boolean;
  canMyTasks: boolean;
  canHandover: boolean;
  canDischarge: boolean;
}

const SCORE_TABS: OverflowTabItem[] = [
  {
    value: "news2",
    label: "NEWS2",
    icon: <IconActivityHeartbeat size={16} />,
    group: "Early Warning",
  },
  {
    value: "sepsis",
    label: "Sepsis (qSOFA)",
    icon: <IconVirus size={16} />,
    group: "Early Warning",
  },
  {
    value: "sepsis-bundle",
    label: "Sepsis Bundle",
    icon: <IconDroplet size={16} />,
    group: "Early Warning",
  },
  { value: "meows", label: "MEOWS", icon: <IconBabyCarriage size={16} />, group: "Early Warning" },
  { value: "pews", label: "PEWS", icon: <IconBabyBottle size={16} />, group: "Early Warning" },
  {
    value: "med-recon",
    label: "Med Reconciliation",
    icon: <IconPill size={16} />,
    group: "Safety & Care",
  },
  { value: "vte", label: "VTE Risk", icon: <IconHeartbeat size={16} />, group: "Safety & Care" },
  {
    value: "aldrete",
    label: "Aldrete (PACU)",
    icon: <IconLungs size={16} />,
    group: "Safety & Care",
  },
  {
    value: "nutrition",
    label: "Nutrition (MUST)",
    icon: <IconSalad size={16} />,
    group: "Safety & Care",
  },
  {
    value: "hypoglycemia",
    label: "Hypoglycaemia",
    icon: <IconCandy size={16} />,
    group: "Safety & Care",
  },
  {
    value: "paeds-fluid",
    label: "Paeds Fluid",
    icon: <IconDropletFilled size={16} />,
    group: "Safety & Care",
  },
  { value: "gcs", label: "GCS", icon: <IconBrain size={16} />, group: "Clinical Scores" },
  {
    value: "cam-icu",
    label: "CAM-ICU",
    icon: <IconMoodConfuzed size={16} />,
    group: "Clinical Scores",
  },
  { value: "cpot", label: "CPOT Pain", icon: <IconMoodSad size={16} />, group: "Clinical Scores" },
  {
    value: "wells-pe",
    label: "Wells PE",
    icon: <IconLungsFilled size={16} />,
    group: "Clinical Scores",
  },
  {
    value: "wells-dvt",
    label: "Wells DVT",
    icon: <IconWalk size={16} />,
    group: "Clinical Scores",
  },
  {
    value: "cha2ds2-vasc",
    label: "CHA₂DS₂-VASc",
    icon: <IconHeartRateMonitor size={16} />,
    group: "Clinical Scores",
  },
  {
    value: "has-bled",
    label: "HAS-BLED",
    icon: <IconDroplets size={16} />,
    group: "Clinical Scores",
  },
  { value: "ciwa-ar", label: "CIWA-Ar", icon: <IconBottle size={16} />, group: "Clinical Scores" },
  {
    value: "child-pugh",
    label: "Child-Pugh",
    icon: <IconFlask size={16} />,
    group: "Clinical Scores",
  },
  { value: "sofa", label: "SOFA", icon: <IconWaveSine size={16} />, group: "Clinical Scores" },
  { value: "meld", label: "MELD", icon: <IconReportMedical size={16} />, group: "Clinical Scores" },
  {
    value: "curb-65",
    label: "CURB-65",
    icon: <IconStethoscope size={16} />,
    group: "Clinical Scores",
  },
  {
    value: "glasgow-blatchford",
    label: "GI Bleed (GBS)",
    icon: <IconMedicalCross size={16} />,
    group: "Clinical Scores",
  },
];

/** Builds all 29 Care View tabs grouped cleanly so the strip stays single-line with More (N). */
export function buildCareViewTabs(perms: CareViewTabPermissions): OverflowTabItem[] {
  const flow: OverflowTabItem[] = [
    { value: "grid", label: "Patient Grid", icon: <IconBed size={16} />, group: "Ward Flow" },
    ...(perms.canEws
      ? [
          {
            value: "escalations",
            label: "Escalations",
            icon: <IconBellRinging size={16} />,
            group: "Ward Flow",
          },
        ]
      : []),
    ...(perms.canMyTasks
      ? [
          {
            value: "tasks",
            label: "My Tasks",
            icon: <IconClipboardList size={16} />,
            group: "Ward Flow",
          },
        ]
      : []),
    ...(perms.canHandover
      ? [
          {
            value: "handover",
            label: "Handover",
            icon: <IconUserHeart size={16} />,
            group: "Ward Flow",
          },
        ]
      : []),
    ...(perms.canDischarge
      ? [
          {
            value: "discharge",
            label: "Discharge Tracker",
            icon: <IconLogout size={16} />,
            group: "Ward Flow",
          },
        ]
      : []),
  ];
  return [...flow, ...SCORE_TABS];
}
