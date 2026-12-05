import {
  Anchor,
  Box,
  Center,
  CopyButton,
  Divider,
  Group,
  Loader,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { nullOn404 } from "@medbrains/api";
import { authApi } from "@medbrains/api/modules/auth";
import { onboardingApi } from "@medbrains/api/modules/onboarding";
import { useAuthStore } from "@medbrains/stores";
import type { DemoLogin, SignInOptions } from "@medbrains/types";
import { IconCheck, IconCopy, IconFlask } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useSearchParams } from "react-router";
import { Brand } from "@/components/Brand";
import { DesktopConnection } from "@/components/login/DesktopConnection";
import { HospitalCodeStep } from "@/components/login/HospitalCodeStep";
import { PasswordSignIn } from "@/components/login/PasswordSignIn";
import { SignInStage } from "@/components/login/SignInStage";
import { SsoLoginButtons } from "@/components/SsoLoginButtons";
import { Alert, Button, IconButton } from "@/components/ui";
import { isTauriDesktopRuntime } from "@/lib/desktop-runtime";
import { getRememberedHospitalCode, rememberHospitalCode } from "@/lib/hospital-code";
import classes from "./login.module.scss";

/** `/login?hospital=CITYHOSP` — the hospital step 1 chose. */
const HOSPITAL_PARAM = "hospital";
/** `/login?sso_error=…` — the server sent the person back from the identity provider. */
const SSO_ERROR_PARAM = "sso_error";
/** What each of the server's sign-in failures means, in plain words with a next step. */
const SSO_ERRORS: Record<string, string> = {
  unavailable:
    "The sign-in service is not answering, so you can't sign in with it right now. Anyone already signed in can carry on. Try again in a minute; if it keeps happening, call IT.",
  "1": "Sign-in was cancelled or refused. Try again.",
  link: "Your sign-in matches a MedBrains account that is not linked to it yet. Ask IT to link it in Users, then sign in again.",
  admin_group:
    "This is an administrator's account, so its sign-in must be in the IT administrators group, which uses a second step. Ask IT to add you to it, then sign in again.",
  admin_group_unchecked:
    "This is an administrator's account, and the sign-in service could not confirm its IT administrators group, so sign-in stopped. Try again in a minute; if it keeps happening, call IT.",
};

/**
 * Sign-in starts with the hospital. Its code (remembered on this device), or
 * the hospital's own domain the page is on, names it; the server answers with
 * that hospital's name and how it signs in — its own identity providers
 * and/or username and password — and only those are offered.
 */
export function LoginPage() {
  const user = useAuthStore((s) => s.user);
  // The hospital being signed in to lives in the URL, not in component
  // state: a remount of this page (a dev-server reload, a Suspense or
  // error-boundary reset) used to drop a refused attempt back to step 1.
  // null: no code yet — the server tries the hospital's own domain.
  const [params, setParams] = useSearchParams();
  const code = params.get(HOSPITAL_PARAM) || getRememberedHospitalCode() || null;
  const setCode = (next: string | null) =>
    setParams(next ? { [HOSPITAL_PARAM]: next } : {}, { replace: true });
  const [choosing, setChoosing] = useState(false);
  const ssoError = SSO_ERRORS[params.get(SSO_ERROR_PARAM) ?? ""];
  const options = useQuery({
    queryKey: ["sign-in-options", code ?? "@domain"],
    queryFn: () => authApi.getSignInOptions(code ?? undefined).catch(nullOn404),
    staleTime: 300_000,
    retry: false,
  });
  // Only an empty server takes a registration (see onboarding/init).
  const { data: onboarding } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => onboardingApi.onboardingStatus(),
    staleTime: 300_000,
    retry: false,
  });

  if (user) return <Navigate to="/home" replace />;

  const hospital = choosing ? null : options.data;
  return (
    <Box className={classes.wrapper}>
      <SignInStage />

      <main className={classes.formSide}>
        <Box className={classes.container}>
          <Stack align="center" gap="xs" mb="xl">
            <Brand surface="signin" />
            <Text
              component="h1"
              size="sm"
              fw={600}
              c="var(--mb-text-secondary)"
              className={classes.title}
            >
              Sign in
            </Text>
            <Text
              size="sm"
              c="var(--mb-text-secondary)"
              ta="center"
              data-testid="login-hospital-name"
            >
              {hospital ? hospital.name : "Start with your hospital"}
            </Text>
          </Stack>

          {ssoError && (
            <Alert tone="danger" mb="md" data-testid="login-sso-error">
              {ssoError}
            </Alert>
          )}
          {options.isPending && !choosing ? (
            <Center py="md">
              <Loader size="sm" aria-label="Checking how your hospital signs in" />
            </Center>
          ) : hospital ? (
            <HospitalSignIn
              hospital={hospital}
              onChangeHospital={() => {
                rememberHospitalCode("");
                setCode(null);
                setChoosing(true);
              }}
            />
          ) : (
            <HospitalCodeStep
              initialCode={code ?? ""}
              unknownCode={!choosing && code && options.data === null ? code : null}
              lookupError={!choosing && options.error}
              checking={options.isFetching}
              onSubmit={(next) => {
                setChoosing(false);
                setCode(next);
              }}
            />
          )}

          {isTauriDesktopRuntime() && <DesktopConnection />}
          <LoginFooter
            needsSetup={onboarding?.needs_setup === true}
            trialOpen={onboarding?.trial_open === true}
          />
        </Box>
      </main>
    </Box>
  );
}

/** Step 2: the methods this hospital uses, and a way back to step 1. */
function HospitalSignIn({
  hospital,
  onChangeHospital,
}: {
  hospital: SignInOptions;
  onChangeHospital: () => void;
}) {
  // Passwords off: the hospital's break-glass admin can still use one.
  const [breakGlass, setBreakGlass] = useState(false);
  // A demo login the visitor picked; each pick remounts the form with it.
  const [demoPick, setDemoPick] = useState<{
    count: number;
    credentials: { username: string; password: string } | null;
  }>({ count: 0, credentials: null });
  const hasSso = hospital.providers.length > 0;
  const showPassword = hospital.password || breakGlass;
  return (
    <Stack gap="md">
      {hospital.demo_login && (
        <DemoLogins
          demo={hospital.demo_login}
          onUse={(credentials) => setDemoPick((p) => ({ count: p.count + 1, credentials }))}
        />
      )}
      {hasSso && (
        <SsoLoginButtons
          providers={hospital.providers}
          hideDivider
          onStart={() => rememberHospitalCode(hospital.code)}
        />
      )}
      {hasSso && showPassword && <Divider label="or" labelPosition="center" />}
      {showPassword && (
        <PasswordSignIn
          key={demoPick.count}
          hospitalCode={hospital.code}
          initialCredentials={demoPick.credentials}
        />
      )}
      {!hasSso && !showPassword && (
        <Alert tone="warning" data-testid="login-no-methods">
          {hospital.name} hasn't set up sign-in yet. Ask your IT desk.
        </Alert>
      )}
      <Center>
        <Stack gap={4} align="center">
          {!hospital.password && !breakGlass && (
            <Anchor
              component="button"
              type="button"
              size="sm"
              c="dimmed"
              onClick={() => setBreakGlass(true)}
            >
              Administrator? Use a password
            </Anchor>
          )}
          {!hospital.single_hospital && (
            <Anchor
              component="button"
              type="button"
              size="sm"
              onClick={onChangeHospital}
              data-testid="login-change-hospital"
            >
              Not {hospital.name}? Change hospital
            </Anchor>
          )}
        </Stack>
      </Center>
    </Stack>
  );
}

interface DemoLoginsProps {
  /** The demo server's logins, as the sign-in options answer gave them. */
  demo: DemoLogin;
  /** Puts the chosen username and the shared password into the form. */
  onUse: (credentials: { username: string; password: string }) => void;
}

/**
 * The public demo's logins, printed above the form so a visitor can try a
 * role. Only the demo server sends them; a hospital install never does.
 */
export function DemoLogins({ demo, onUse }: DemoLoginsProps) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <Box
      component="section"
      aria-labelledby={titleId}
      p="md"
      bg="var(--mb-accent-tint)"
      bd="1px solid var(--mb-accent-emphasis)"
      bdrs={0}
      data-testid="login-demo"
    >
      <Stack gap="sm">
        <Group gap="xs" wrap="nowrap">
          <IconFlask size={20} aria-hidden color="var(--mb-accent-fg)" />
          <Text id={titleId} component="h2" fw={700} size="md" c="var(--mb-accent-fg)">
            {t("demoLogin.title", "Demo credentials")}
          </Text>
        </Group>
        <Text size="sm" c="var(--mb-text-secondary)">
          {t("demoLogin.notice", "Demo hospital · made-up patients · resets every night")}
        </Text>
        <CredentialRow
          label={t("demoLogin.password", "Password, every role")}
          value={demo.password}
        />
        {demo.users.map((user) => (
          <CredentialRow key={user.username} label={user.label} value={user.username}>
            <Button
              tone="accent"
              size="xs"
              onClick={() => onUse({ username: user.username, password: demo.password })}
              aria-label={t("demoLogin.useRole", {
                defaultValue: "Use the {{role}} demo login",
                role: user.label,
              })}
            >
              {t("demoLogin.use", "Use")}
            </Button>
          </CredentialRow>
        ))}
      </Stack>
    </Box>
  );
}

interface CredentialRowProps {
  label: string;
  /** Printed large in monospace, with a copy button. */
  value: string;
  children?: ReactNode;
}

/** One labelled value the visitor can read, copy, or (with `children`) use. */
function CredentialRow({ label, value, children }: CredentialRowProps) {
  const { t } = useTranslation();
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs">
      <Box miw={0}>
        <Text size="xs" c="var(--mb-text-secondary)">
          {label}
        </Text>
        <Text size="lg" fw={600} ff="monospace" style={{ overflowWrap: "anywhere" }}>
          {value}
        </Text>
      </Box>
      <Group gap="xs" wrap="nowrap">
        <CopyButton value={value}>
          {({ copied, copy }) => (
            <IconButton
              tone="accent"
              size="lg"
              onClick={copy}
              aria-label={t("demoLogin.copy", { defaultValue: "Copy {{label}}", label })}
            >
              {copied ? <IconCheck size={20} /> : <IconCopy size={20} />}
            </IconButton>
          )}
        </CopyButton>
        {children}
      </Group>
    </Group>
  );
}

function LoginFooter({ needsSetup, trialOpen }: { needsSetup: boolean; trialOpen: boolean }) {
  const [devOpened, dev] = useDisclosure(false);
  return (
    <Box className={classes.footer}>
      {needsSetup && (
        <Box className={classes.onboardingLink}>
          New installation? <Link to="/onboarding">Set up now &rarr;</Link>
        </Box>
      )}
      {trialOpen && (
        <Box className={classes.onboardingLink}>
          New to MedBrains? <Link to="/trial">Start a free trial &rarr;</Link>
        </Box>
      )}
      {/* The seeded admin's password, for local development only. */}
      {import.meta.env.DEV && (
        <Box className={classes.devHelper}>
          <UnstyledButton
            className={classes.devToggle}
            onClick={dev.toggle}
            aria-expanded={devOpened}
            aria-controls="dev-creds-panel"
          >
            {devOpened ? "Hide dev credentials" : "Dev credentials"}
          </UnstyledButton>
          {devOpened && (
            <Box id="dev-creds-panel" className={classes.devCreds}>
              <Text size="xs" c="var(--mb-text-secondary)" ff="var(--font-mono, monospace)">
                default / admin / admin123
              </Text>
            </Box>
          )}
        </Box>
      )}
      <Box className={classes.version}>MedBrains v{__APP_VERSION__}</Box>
      <Text size="xs" c="var(--mb-text-secondary)" ta="center" mt={4}>
        <Anchor component={Link} to="/terms" c="inherit">
          Terms
        </Anchor>
        {" · "}
        <Anchor component={Link} to="/privacy" c="inherit">
          Privacy
        </Anchor>
      </Text>
      <Brand surface="footer" />
    </Box>
  );
}
