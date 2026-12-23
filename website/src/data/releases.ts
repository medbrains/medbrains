// Single source of truth for MedBrains versioned downloads across every surface and OS.
// Latest standalone installers and Android APK are mirrored on MedBrains's Mumbai S3 +
// CloudFront CDN (https://www.medbrains.in/releases/...) for fast India downloads.

export const REPO = "https://github.com/medbrains/medbrains";
export const CDN_BASE = "https://www.medbrains.in/releases";
export const LATEST_VERSION = "3.36.1";
export const LATEST_RELEASE_URL = `${REPO}/releases/latest`;
export const STANDALONE_CDN = `${CDN_BASE}/v${LATEST_VERSION}-standalone`;
export const MOBILE_CDN = `${CDN_BASE}/v${LATEST_VERSION}`;

export interface DownloadAsset {
  label: string;
  file: string;
  size: string;
  href: string;
  cdn?: boolean;
}

export interface SurfaceGroup {
  surface: string;
  os: string;
  summary: string;
  assets: DownloadAsset[];
}

export interface LinkItem {
  label: string;
  href: string;
  cdn?: boolean;
}

export interface VersionReleaseRow {
  version: string;
  date: string;
  channel: "Latest · Standalone Offline" | "Latest Stable" | "Archive";
  checksumUrl: string;
  windows: LinkItem[];
  macos: LinkItem[];
  linux: LinkItem[];
  mobile: LinkItem[];
  server: LinkItem[];
  osImagesUrl?: string;
}

/** Builds a direct GitHub Release asset download URL for a specific tag. */
const ghTag = (tag: string, file: string) => `${REPO}/releases/download/${tag}/${file}`;
/** Builds the GitHub Release page URL for a specific tag. */
const ghTagPage = (tag: string) => `${REPO}/releases/tag/${tag}`;
/** Formats a versioned MedBrains OS appliance filename. */
const osFile = (ver: string, suffix: string) => `medbrains-os-v${ver}-${suffix}`;

/** Generates a standard archive row for a published GitHub Release tag. */
function archiveRow(
  ver: string,
  date: string,
  channel: VersionReleaseRow["channel"],
  hasOsImages: boolean,
): VersionReleaseRow {
  const tag = `v${ver}`;
  return {
    version: tag,
    date,
    channel,
    checksumUrl: ghTag(tag, "SHA256SUMS"),
    windows: [
      { label: "EXE", href: ghTag(tag, `MedBrains_${ver}_x64-setup-unsigned.exe`) },
      { label: "MSI", href: ghTag(tag, `MedBrains_${ver}_x64-unsigned.msi`) },
    ],
    macos: [{ label: "DMG Universal", href: ghTag(tag, `MedBrains_${ver}_universal-unsigned.dmg`) }],
    linux: [
      { label: "DEB", href: ghTag(tag, `MedBrains_${ver}_amd64.deb`) },
      { label: "AppImage", href: ghTag(tag, `MedBrains_${ver}_amd64.AppImage`) },
      { label: "RPM", href: ghTag(tag, `MedBrains-${ver}-1.x86_64.rpm`) },
    ],
    mobile: [
      { label: "Android APK", href: ghTag(tag, "medbrains-staff-android.apk") },
      { label: "iOS Archive", href: ghTag(tag, "medbrains-staff-ios-unsigned.xcarchive.zip") },
    ],
    server: [
      { label: "Linux x86-64", href: ghTag(tag, "medbrains-server-bins-linux-x86-64.tar.gz") },
      { label: "Linux arm64", href: ghTag(tag, "medbrains-server-bins-linux-arm64.tar.gz") },
    ],
    osImagesUrl: hasOsImages ? ghTagPage(tag) : undefined,
  };
}

export const DESKTOP_STANDALONE: SurfaceGroup[] = [
  {
    surface: "Desktop Standalone",
    os: "Windows (x64)",
    summary: "100% native offline clinic app with bundled PostgreSQL 17 and local server. Zero Docker.",
    assets: [
      { label: "Windows EXE installer (Recommended)", file: "MedBrains_3.36.1_x64-setup.exe", size: "123 MB", href: `${STANDALONE_CDN}/MedBrains_3.36.1_x64-setup.exe`, cdn: true },
      { label: "Windows MSI installer (IT / GPO)", file: "MedBrains_3.36.1_x64_en-US.msi", size: "194.5 MB", href: `${STANDALONE_CDN}/MedBrains_3.36.1_x64_en-US.msi`, cdn: true },
    ],
  },
  {
    surface: "Desktop Standalone",
    os: "macOS (Apple Silicon & Intel)",
    summary: "Universal macOS installer with bundled PostgreSQL 17 and local offline hospital server.",
    assets: [
      { label: "macOS DMG installer (Universal)", file: "MedBrains_3.36.1_universal.dmg", size: "180.6 MB", href: `${STANDALONE_CDN}/MedBrains_3.36.1_universal.dmg`, cdn: true },
    ],
  },
  {
    surface: "Desktop Client",
    os: "Linux (x86-64)",
    summary: "Native desktop client for hospital Linux workstations connecting to your MedBrains server.",
    assets: [
      { label: "Linux DEB (Ubuntu / Debian)", file: "MedBrains_3.36.1_amd64.deb", size: "24.6 MB", href: `${STANDALONE_CDN}/MedBrains_3.36.1_amd64.deb`, cdn: true },
      { label: "Linux AppImage (Universal)", file: "MedBrains_3.36.1_amd64.AppImage", size: "99.0 MB", href: `${STANDALONE_CDN}/MedBrains_3.36.1_amd64.AppImage`, cdn: true },
      { label: "Linux RPM (Fedora / RHEL)", file: "MedBrains-3.36.1-1.x86_64.rpm", size: "24.6 MB", href: `${STANDALONE_CDN}/MedBrains-3.36.1-1.x86_64.rpm`, cdn: true },
    ],
  },
];

export const MOBILE_SURFACES: SurfaceGroup[] = [
  {
    surface: "Mobile Staff",
    os: "Android (Phones & Tablets)",
    summary: "Native Kotlin + Jetpack Compose staff app for rounds, OPD, vitals, and ward workflows.",
    assets: [
      { label: "Android Staff APK (Direct Install)", file: "medbrains-staff-android.apk", size: "18.7 MB", href: `${MOBILE_CDN}/medbrains-staff-android.apk`, cdn: true },
      { label: "Google Play Bundle (AAB)", file: "medbrains-staff-android.aab", size: "14.0 MB", href: ghTag("v3.35.8", "medbrains-staff-android.aab") },
    ],
  },
  {
    surface: "Mobile Staff",
    os: "iOS (iPhone & iPad)",
    summary: "Native Swift 6 + SwiftUI staff app (unsigned archive for Apple Enterprise / MDM signing).",
    assets: [
      { label: "iOS Staff Archive (.xcarchive.zip)", file: "medbrains-staff-ios-unsigned.xcarchive.zip", size: "11.9 MB", href: ghTag("v3.35.8", "medbrains-staff-ios-unsigned.xcarchive.zip") },
    ],
  },
  {
    surface: "Waiting Room",
    os: "Android TV / Token Boards",
    summary: "10-foot real-time WebSocket queue and OPD token display for clinic waiting areas.",
    assets: [
      { label: "Web Token Display & TV Guide", file: "/tokens/display", size: "Built into server", href: "/patient-app-and-devices" },
    ],
  },
];

export const OS_TARGETS = [
  { where: "Bare metal", how: "Write the ISO to a USB stick and boot the machine from it.", files: [osFile("3.35.6", "x86-64.iso"), osFile("3.35.6", "arm64.iso")] },
  { where: "VMware", how: "Import the OVA, or attach the VMDK to a new virtual machine.", files: [osFile("3.35.6", "x86-64.ova"), osFile("3.35.6", "x86-64.vmdk")] },
  { where: "Hyper-V", how: "Attach the VHDX to a new Generation 2 virtual machine.", files: [osFile("3.35.6", "x86-64.vhdx")] },
  { where: "KVM and Proxmox", how: "Use the qcow2 file as the virtual machine's disk.", files: [osFile("3.35.6", "x86-64.qcow2"), osFile("3.35.6", "arm64.qcow2")] },
  { where: "Azure", how: "Decompress with zstd, then upload the VHD as a managed disk.", files: [osFile("3.35.6", "x86-64-azure.vhd.zst")] },
  { where: "AWS", how: "Decompress with zstd, then import the raw disk as a snapshot.", files: [osFile("3.35.6", "x86-64.raw.zst"), osFile("3.35.6", "arm64.raw.zst")] },
];

export const SERVER_BINARIES: DownloadAsset[] = [
  { label: "Server binaries for Linux x86-64", file: "medbrains-server-bins-linux-x86-64.tar.gz", size: "126.8 MB", href: ghTag("v3.35.8", "medbrains-server-bins-linux-x86-64.tar.gz") },
  { label: "Server binaries for Linux arm64", file: "medbrains-server-bins-linux-arm64.tar.gz", size: "117.3 MB", href: ghTag("v3.35.8", "medbrains-server-bins-linux-arm64.tar.gz") },
  { label: "Web app SPA bundle", file: "medbrains-web-dist.tar.gz", size: "20.5 MB", href: ghTag("v3.35.8", "medbrains-web-dist.tar.gz") },
];

export const VERSION_HISTORY: VersionReleaseRow[] = [
  {
    version: "v3.36.1",
    date: "23 Dec 2026",
    channel: "Latest · Standalone Offline",
    checksumUrl: `${STANDALONE_CDN}/SHA256SUMS`,
    windows: [
      { label: "EXE (123 MB)", href: `${STANDALONE_CDN}/MedBrains_3.36.1_x64-setup.exe`, cdn: true },
      { label: "MSI (194.5 MB)", href: `${STANDALONE_CDN}/MedBrains_3.36.1_x64_en-US.msi`, cdn: true },
    ],
    macos: [{ label: "DMG Universal (180.6 MB)", href: `${STANDALONE_CDN}/MedBrains_3.36.1_universal.dmg`, cdn: true }],
    linux: [
      { label: "DEB (24.6 MB)", href: `${STANDALONE_CDN}/MedBrains_3.36.1_amd64.deb`, cdn: true },
      { label: "AppImage (99 MB)", href: `${STANDALONE_CDN}/MedBrains_3.36.1_amd64.AppImage`, cdn: true },
      { label: "RPM (24.6 MB)", href: `${STANDALONE_CDN}/MedBrains-3.36.1-1.x86_64.rpm`, cdn: true },
    ],
    mobile: [{ label: "Android APK (18.7 MB)", href: `${MOBILE_CDN}/medbrains-staff-android.apk`, cdn: true }],
    server: [],
  },
  archiveRow("3.35.8", "06 Dec 2026", "Latest Stable", false),
  archiveRow("3.35.6", "22 Nov 2026", "Archive", true),
  archiveRow("3.35.5", "22 Nov 2026", "Archive", true),
  archiveRow("3.35.4", "21 Nov 2026", "Archive", true),
];
