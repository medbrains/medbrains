/**
 * Doctor & Clinic Profile editor with HTML5 digital signature pad (draw or upload PNG).
 * Signature, qualifications, registration number, and clinic address automatically appear
 * on every printed Case Sheet, e-Rx, Referral Letter, Medical Certificate, and Public Page.
 */
import {
  Alert,
  Box,
  Button,
  FileButton,
  Group,
  Image,
  Modal,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconCheck,
  IconCurrentLocation,
  IconEraser,
  IconPencil,
  IconUpload,
  IconUserCircle,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { auditNmcCompliance } from "../data/geoCompliance";
import { useClinicStore } from "../store/clinicStore";

export interface DoctorProfileModalProps {
  opened: boolean;
  onClose: () => void;
}

/** Modal for managing doctor credentials, clinic contact details, and digital signature. */
export function DoctorProfileModal({ opened, onClose }: DoctorProfileModalProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const updateClinic = useClinicStore((s) => s.updateClinic);

  const [doctor, setDoctor] = useState(clinic.doctor);
  const [qualification, setQualification] = useState(clinic.qualification ?? "");
  const [regNumber, setRegNumber] = useState(clinic.regNumber ?? "");
  const [phone, setPhone] = useState(clinic.phone ?? "");
  const [locality, setLocality] = useState(clinic.locality ?? "");
  const [city, setCity] = useState(clinic.city ?? "");
  const [postalCode, setPostalCode] = useState(clinic.postalCode ?? "");
  const [languages, setLanguages] = useState(clinic.languages ?? "");
  const [lat, setLat] = useState<number | undefined>(clinic.lat);
  const [lng, setLng] = useState<number | undefined>(clinic.lng);
  const [locating, setLocating] = useState(false);
  const [address, setAddress] = useState(clinic.address ?? "");
  const [bio, setBio] = useState(clinic.bio ?? "");
  const [googleReviewUrl, setGoogleReviewUrl] = useState(clinic.googleReviewUrl ?? "");
  const [publicEnabled, setPublicEnabled] = useState(clinic.publicEnabled ?? true);
  const [sigDataUrl, setSigDataUrl] = useState(clinic.signatureDataUrl ?? "");
  const nmcIssues = auditNmcCompliance(bio);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  /** Starts a signature stroke on the HTML5 canvas. */
  function startDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.strokeStyle = "#0b1220";
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
    drawingRef.current = true;
  }

  /** Continues drawing the signature stroke. */
  function moveDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;
    const rect = canvasRef.current.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  }

  /** Finalizes the drawn stroke and stores the crisp PNG data URL. */
  function endDraw() {
    if (!drawingRef.current || !canvasRef.current) return;
    drawingRef.current = false;
    setSigDataUrl(canvasRef.current.toDataURL("image/png"));
  }

  /** Clears both the canvas and stored signature image. */
  function clearSignature() {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setSigDataUrl("");
  }

  /** Reads an uploaded PNG/JPEG signature stamp into a data URL. */
  function handleSignatureUpload(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setSigDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  }

  /** Captures exact clinic GPS coordinates via browser geolocation for nearby patient search. */
  function handleDetectGps() {
    if (!navigator.geolocation) {
      notifications.show({
        title: "Geolocation unavailable",
        message: "Browser geolocation is not supported on this device.",
        color: "orange",
      });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Math.round(pos.coords.latitude * 10000) / 10000);
        setLng(Math.round(pos.coords.longitude * 10000) / 10000);
        setLocating(false);
        notifications.show({
          title: "Clinic GPS Pin Saved",
          message: `Pinned at ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)} for nearby patient search.`,
          color: "green",
        });
      },
      () => {
        setLocating(false);
        notifications.show({
          title: "Location permission denied",
          message: "Allow location access in Chrome to pin your clinic on docta.lk/find.",
          color: "orange",
        });
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  /** Saves all doctor profile details and digital signature into the clinic store. */
  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    updateClinic({
      doctor: doctor.trim() || clinic.doctor,
      qualification: qualification.trim(),
      regNumber: regNumber.trim(),
      phone: phone.trim(),
      locality: locality.trim(),
      city: city.trim(),
      postalCode: postalCode.trim(),
      languages: languages.trim(),
      lat,
      lng,
      address: address.trim(),
      bio: bio.trim(),
      googleReviewUrl: googleReviewUrl.trim(),
      signatureDataUrl: sigDataUrl,
      publicEnabled,
    });
    notifications.show({
      title: "Doctor Profile & Signature Saved",
      message: "Updated across printables, e-Rx, certificates, and your public docta.lk page.",
      color: "green",
      icon: <IconCheck size={16} />,
    });
    onClose();
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size="lg"
      title={
        <Group gap="xs">
          <IconUserCircle size={18} />
          <Text fw={700}>Doctor Profile, Registration &amp; Digital Signature</Text>
        </Group>
      }
    >
      <form onSubmit={handleSave}>
        <Stack gap="sm">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
            <TextInput
              label="Lead Doctor Name"
              value={doctor}
              onChange={(e) => setDoctor(e.currentTarget.value)}
              withAsterisk
            />
            <TextInput
              label="Qualifications (e.g. BDS, MDS / MBBS, MD)"
              placeholder="BDS, MDS (Prosthodontics)"
              value={qualification}
              onChange={(e) => setQualification(e.currentTarget.value)}
            />
            <TextInput
              label="Medical / Dental Council Reg #"
              placeholder="e.g. DCI-24109 / NMC-84211 / SLMC-1102"
              value={regNumber}
              onChange={(e) => setRegNumber(e.currentTarget.value)}
            />
            <TextInput
              label="Clinic WhatsApp / Booking Phone"
              placeholder="+91 98765 43210" // world-ok: example placeholder
              value={phone}
              onChange={(e) => setPhone(e.currentTarget.value)}
            />
            <TextInput
              label="Locality / Neighborhood"
              placeholder="e.g. Anna Nagar / Colombo 03"
              value={locality}
              onChange={(e) => setLocality(e.currentTarget.value)}
            />
            <TextInput
              label="City"
              placeholder="e.g. Chennai / Colombo"
              value={city}
              onChange={(e) => setCity(e.currentTarget.value)}
            />
            <TextInput
              label="PIN / Postal Code"
              placeholder="e.g. 600040"
              value={postalCode}
              onChange={(e) => setPostalCode(e.currentTarget.value)}
            />
            <TextInput
              label="Languages Spoken"
              placeholder="e.g. English, Tamil, Hindi"
              value={languages}
              onChange={(e) => setLanguages(e.currentTarget.value)}
            />
            <TextInput
              label="Google Maps / Review Link (optional)"
              placeholder="https://g.page/r/.../review"
              value={googleReviewUrl}
              onChange={(e) => setGoogleReviewUrl(e.currentTarget.value)}
            />
          </SimpleGrid>

          <Group justify="space-between" wrap="wrap">
            <Text size="xs" c="dimmed">
              {typeof lat === "number" && typeof lng === "number"
                ? `GPS Pin active: ${lat}, ${lng} (used for distance-only nearby search)`
                : "No GPS pin set yet — pin your clinic so nearby patients find you by distance."}
            </Text>
            <Button
              size="xs"
              variant="light"
              loading={locating}
              leftSection={<IconCurrentLocation size={14} />}
              onClick={handleDetectGps}
            >
              Detect My Clinic GPS Pin
            </Button>
          </Group>

          <TextInput
            label="Full Clinic Address"
            placeholder="Street, landmark, postal code"
            value={address}
            onChange={(e) => setAddress(e.currentTarget.value)}
          />

          <Textarea
            label="Factual Doctor Bio (NMC/DCI/SLMC compliant — avoid 'best' or 'guaranteed')"
            minRows={2}
            value={bio}
            onChange={(e) => setBio(e.currentTarget.value)}
          />

          {nmcIssues.length > 0 && (
            <Alert
              color="orange"
              variant="light"
              icon={<IconAlertTriangle size={16} />}
              title="NMC / DCI / SLMC Compliance Notice"
            >
              {nmcIssues.map((iss) => (
                <Text key={iss.matched} size="xs">
                  Flagged "{iss.matched}": {iss.reason} {iss.fix}
                </Text>
              ))}
            </Alert>
          )}

          <Switch
            label="Publish Public Doctor Profile & Booking Page on docta.lk"
            checked={publicEnabled}
            onChange={(e) => setPublicEnabled(e.currentTarget.checked)}
          />

          <Box>
            <Group justify="space-between" mb={6}>
              <Group gap="xs">
                <IconPencil size={14} />
                <Text size="sm" fw={600}>
                  Doctor Digital Signature (appears on e-Rx, Case Sheets &amp; Certificates)
                </Text>
              </Group>
              <Group gap="xs">
                <FileButton onChange={handleSignatureUpload} accept="image/png,image/jpeg">
                  {(props) => (
                    <Button
                      size="xs"
                      variant="default"
                      leftSection={<IconUpload size={14} />}
                      {...props}
                    >
                      Upload Stamp/Sign
                    </Button>
                  )}
                </FileButton>
                <Button
                  size="xs"
                  variant="subtle"
                  color="red"
                  leftSection={<IconEraser size={14} />}
                  onClick={clearSignature}
                >
                  Clear
                </Button>
              </Group>
            </Group>

            <Box
              style={{
                border: "1px dashed var(--mantine-color-default-border)",
                borderRadius: 8,
                background: "#ffffff",
                overflow: "hidden",
              }}
            >
              <canvas
                ref={canvasRef}
                width={520}
                height={110}
                style={{ width: "100%", height: 110, touchAction: "none", cursor: "crosshair" }}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                onPointerLeave={endDraw}
              />
            </Box>
            {sigDataUrl && (
              <Group gap="xs" mt={6}>
                <Text size="xs" c="dimmed">
                  Saved signature preview:
                </Text>
                <Image
                  src={sigDataUrl}
                  alt="Saved signature"
                  h={34}
                  w="auto"
                  fit="contain"
                  bg="white"
                  p={2}
                  radius="xs"
                />
              </Group>
            )}
          </Box>

          <Group justify="flex-end" mt="xs">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" leftSection={<IconCheck size={16} />}>
              Save Profile &amp; Signature
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
