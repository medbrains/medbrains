/**
 * Mode 2: DocTalk Inside Google Meet — compact 320px Google Meet Add-on Side Panel (/meet-addon).
 * Lets the doctor view allergies, record MedBrains AWS Voice, draft Case Sheet & Rx, and sign
 * directly inside Google Meet's right sidebar without switching tabs.
 */
import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Image,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconCheck,
  IconMicrophone,
  IconPlayerStop,
  IconSparkles,
  IconStethoscope,
} from "@tabler/icons-react";
import { useRef, useState } from "react";
import { detectAllergyClash } from "../data/clinicalHelpers";
import { submitMedBrainsVoiceDictation } from "../services/sync.service";
import { useClinicStore } from "../store/clinicStore";

/** Compact clinical side panel built to run inside Google Meet's official Add-ons sidebar. */
export function MeetAddonPanel() {
  const clinic = useClinicStore((s) => s.clinic);
  const visits = useClinicStore((s) => s.visits);
  const catalogMeds = useClinicStore((s) => s.catalogMeds);
  const signCaseSheet = useClinicStore((s) => s.signCaseSheet);

  const [visitId, setVisitId] = useState<string>(visits[0]?.id ?? "");
  const activeVisit = visits.find((v) => v.id === visitId) ?? visits[0];

  const [transcript, setTranscript] = useState("");
  const [vitals, setVitals] = useState("");
  const [assessment, setAssessment] = useState("");
  const [plan, setPlan] = useState("");
  const [pickedMed, setPickedMed] = useState<string | null>(null);
  const [stagedMeds, setStagedMeds] = useState<string[]>([]);
  const [clash, setClash] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);

  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef<number>(0);

  /** Records live consult audio inside the Meet side panel and drafts via AWS Transcribe. */
  async function toggleAwsVoice() {
    if (recording && recRef.current) {
      recRef.current.stop();
      setRecording(false);
      return;
    }
    if (!clinic.liveConnectedServer || !activeVisit) {
      notifications.show({
        title: "Sign in to DocTalk first",
        message: "Open app.docta.lk and sign in so AWS Voice syncs to your clinic.",
        color: "blue",
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const rec = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      startedRef.current = Date.now();
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        for (const t of stream.getTracks()) t.stop();
        setUploading(true);
        try {
          const draft = await submitMedBrainsVoiceDictation(
            clinic.liveConnectedServer,
            activeVisit,
            new Blob(chunksRef.current, { type: mime }),
            Date.now() - startedRef.current,
            clinic.telehealth?.defaultDictationLang || "en-IN", // world-ok: default dictation locale fallback
          );
          if (draft.transcript) setTranscript(draft.transcript);
          if (draft.assessment) setAssessment(draft.assessment);
          if (draft.plan) setPlan(draft.plan);
          if (draft.meds.length > 0) setStagedMeds(draft.meds);
          notifications.show({
            title: "AWS Voice Draft Ready",
            message: `Transcribed via ${draft.sttAdapter}.`,
            color: "green",
          });
        } catch (err) {
          notifications.show({
            title: "Voice Error",
            message: err instanceof Error ? err.message : "Upload failed",
            color: "red",
          });
        } finally {
          setUploading(false);
        }
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      notifications.show({
        title: "Mic permission needed",
        message: "Allow microphone access for Google Meet Add-on voice capture.",
        color: "orange",
      });
    }
  }

  /** Adds a medicine while enforcing real-time drug-allergy checks. */
  function handleAddMed() {
    if (!pickedMed || !activeVisit) return;
    const hit = detectAllergyClash(pickedMed, activeVisit.allergies);
    if (hit) {
      setClash(`Blocked "${pickedMed}" — allergy clash: ${hit}`);
      return;
    }
    setClash(null);
    if (!stagedMeds.includes(pickedMed)) setStagedMeds([...stagedMeds, pickedMed]);
  }

  /** Signs the case sheet directly from inside Google Meet's side panel. */
  function handleSign(e: React.FormEvent) {
    e.preventDefault();
    if (!activeVisit || !assessment.trim()) return;
    signCaseSheet({
      visitId: activeVisit.id,
      patient: `${activeVisit.patient} (${activeVisit.ageSex})`,
      allergies: activeVisit.allergies,
      vitals,
      specialtyNote: "",
      assessment: assessment.trim(),
      plan: plan.trim(),
      meds: stagedMeds,
      labs: [],
    });
    setTranscript("");
    setVitals("");
    setAssessment("");
    setPlan("");
    setStagedMeds([]);
    notifications.show({
      title: "Signed from Google Meet",
      message: `Case sheet saved to ${clinic.name} EMR.`,
      color: "green",
      icon: <IconSparkles size={14} />,
    });
  }

  return (
    <Stack gap="xs" p="xs" maw={380} mx="auto">
      <Group justify="space-between" wrap="nowrap">
        <Group gap={6} wrap="nowrap">
          <Image src="/icon.png" alt="DocTalk" w={22} h={22} radius="xs" />
          <Text fw={800} size="sm">
            DocTalk Meet Panel
          </Text>
        </Group>
        <Badge size="xs" color="blue" variant="light">
          {clinic.name}
        </Badge>
      </Group>

      <Card withBorder padding="xs">
        <form onSubmit={handleSign}>
          <Stack gap="xs">
            <Select
              size="xs"
              label="Active Patient"
              placeholder="Select patient from queue"
              value={activeVisit?.id ?? null}
              onChange={(v) => {
                if (v) setVisitId(v);
              }}
              data={visits.map((v) => ({
                value: v.id,
                label: `${v.token} · ${v.patient} (${v.ageSex})`,
              }))}
            />

            {activeVisit && (
              <Group gap={4}>
                <IconStethoscope size={13} />
                <Text size="xs" c="dimmed">
                  Allergies:
                </Text>
                {activeVisit.allergies.length > 0 ? (
                  activeVisit.allergies.map((a) => (
                    <Badge key={a} size="xs" color="red" variant="light">
                      {a}
                    </Badge>
                  ))
                ) : (
                  <Badge size="xs" color="gray" variant="light">
                    NKDA
                  </Badge>
                )}
              </Group>
            )}

            <Button
              size="xs"
              fullWidth
              color={recording ? "red" : "grape"}
              loading={uploading}
              leftSection={recording ? <IconPlayerStop size={14} /> : <IconMicrophone size={14} />}
              onClick={toggleAwsVoice}
            >
              {recording ? "Stop & Draft via AWS" : "Record MedBrains Voice (AWS)"}
            </Button>

            {clash && (
              <Alert color="red" p="xs">
                <Text size="xs">{clash}</Text>
              </Alert>
            )}

            <Textarea
              size="xs"
              label="Consult Notes / Transcript"
              placeholder="Speak via AWS Voice or type clinical notes..."
              minRows={2}
              value={transcript}
              onChange={(e) => setTranscript(e.currentTarget.value)}
            />
            <TextInput
              size="xs"
              label="Vitals"
              placeholder="BP · Pulse · SpO2 · Temp"
              value={vitals}
              onChange={(e) => setVitals(e.currentTarget.value)}
            />
            <TextInput
              size="xs"
              label="Diagnosis / Assessment"
              placeholder="Enter clinical diagnosis"
              value={assessment}
              onChange={(e) => setAssessment(e.currentTarget.value)}
              required
            />
            <TextInput
              size="xs"
              label="Plan / Advice"
              placeholder="Follow-up & home advice"
              value={plan}
              onChange={(e) => setPlan(e.currentTarget.value)}
            />

            <Group gap={4} align="flex-end">
              <Select
                size="xs"
                flex={1}
                label="Add e-Rx"
                placeholder="Choose medicine"
                value={pickedMed}
                onChange={setPickedMed}
                data={catalogMeds.map((m) => ({ value: m.name, label: m.name }))}
              />
              <Button size="xs" variant="default" onClick={handleAddMed}>
                +
              </Button>
            </Group>

            {stagedMeds.length > 0 && (
              <Group gap={4}>
                {stagedMeds.map((m) => (
                  <Badge key={m} size="xs" variant="light">
                    {m}
                  </Badge>
                ))}
              </Group>
            )}

            <Button type="submit" size="xs" fullWidth leftSection={<IconCheck size={14} />}>
              Sign &amp; Sync Case Sheet
            </Button>
          </Stack>
        </form>
      </Card>
    </Stack>
  );
}
