/**
 * The hospital letterhead at the top of a browser print: the emblem from
 * Settings → Branding, the hospital's name, address and phone.
 *
 * Read for every staff role, not only administrators: the name, address and
 * phone come from `GET /print-data/hospital-branding` (`dashboard.view`), the
 * emblem from `GET /branding/marks` (`branding.view`); every built-in role holds
 * both. A doctor's print used to say "Hospital" because the screen read the
 * admin-only general settings.
 *
 * Prints are copied into a popup that has none of the app's CSS, so the layout
 * comes from `PRINT_LETTERHEAD_CSS`, which each print adds to its popup styles.
 */
import { Box } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { Image } from "@/components/ui";
import { useBrandingMarks } from "@/layouts/HospitalMarks";
import { brandingService } from "@/services/branding.service";

/** Popup-safe layout for the letterhead; print paper is light whatever the app theme. */
export const PRINT_LETTERHEAD_CSS = `
.mb-lh { display: flex; align-items: center; gap: 12px; }
.mb-lh-logo { width: 56px; height: 56px; object-fit: contain; }
.mb-lh-name { font-size: 18px; font-weight: 700; }
.mb-lh-sub { font-size: 11px; color: #525252; margin-top: 2px; }
`;

/** What a letterhead prints. */
export interface Letterhead {
  name: string;
  address: string | null;
  phone: string | null;
  logoUrl: string | null;
}

/**
 * The caller's hospital letterhead, or `undefined` while it loads or when it
 * cannot be read. The Branding emblem wins over the older `tenants.logo_url`.
 */
export function usePrintLetterhead(): Letterhead | undefined {
  const canRead = useHasPermission(P.DASHBOARD.VIEW);
  const marks = useBrandingMarks();
  const { data } = useQuery({
    queryKey: ["print-letterhead"],
    queryFn: () => brandingService.getLetterhead(),
    enabled: canRead,
    staleTime: 5 * 60_000,
  });
  if (!data) return undefined;
  const address = [data.address_line_1, data.address_line_2, data.city, data.state, data.pincode]
    .filter(Boolean)
    .join(", ");
  return {
    name: data.hospital_name,
    address: address || null,
    phone: data.phone,
    logoUrl: marks?.emblem ?? data.logo_url,
  };
}

/** The letterhead block: emblem (when set), name, then address and phone on one line. */
export function PrintLetterhead({ letterhead }: { letterhead: Letterhead | undefined }) {
  const name = letterhead?.name ?? "Hospital";
  const sub = [letterhead?.address, letterhead?.phone ? `Tel: ${letterhead.phone}` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <Box className="mb-lh">
      {letterhead?.logoUrl && (
        <Image src={letterhead.logoUrl} alt={`${name} logo`} className="mb-lh-logo" />
      )}
      <Box>
        <Box className="mb-lh-name">{name}</Box>
        {sub && <Box className="mb-lh-sub">{sub}</Box>}
      </Box>
    </Box>
  );
}
