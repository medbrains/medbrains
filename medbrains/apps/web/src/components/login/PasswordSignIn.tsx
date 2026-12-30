import { zodResolver } from "@hookform/resolvers/zod";
import { Anchor, Box, Checkbox, PasswordInput, Stack, TextInput } from "@mantine/core";
import { userSchema } from "@medbrains/schemas";
import { useAuthStore, usePermissionStore } from "@medbrains/stores";
import { IconLock, IconUser } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { useTurnstile } from "@/components/TurnstileWidget";
import { Alert, Button } from "@/components/ui";
import {
  DEFAULT_LOGIN_FORM_VALUES,
  type LoginFormInput,
  loginFormSchema,
} from "@/forms/login.form";
import { rememberHospitalCode } from "@/lib/hospital-code";
import classes from "@/pages/login.module.scss";
import { sessionService } from "@/services/session.service";

interface PasswordSignInProps {
  /** The hospital chosen in step 1; every attempt is scoped to it. */
  hospitalCode: string;
  /** Starting username and password, e.g. a demo login the visitor chose. */
  initialCredentials?: { username: string; password: string } | null;
}

/** Submits username/password login with Turnstile verification and MFA state handling. */
function usePasswordLogin(
  hospitalCode: string,
  mfaStep: boolean,
  mfaCode: string,
  captcha: ReturnType<typeof useTurnstile>,
  onMfaRequired: () => void,
) {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const setPermissions = usePermissionStore((s) => s.setPermissions);
  return useMutation({
    mutationFn: (values: LoginFormInput) =>
      sessionService.login(
        {
          username: values.username,
          password: values.password,
          hospital_code: hospitalCode,
          ...(mfaStep ? { mfa_code: mfaCode } : {}),
        },
        captcha.token,
      ),
    onSettled: captcha.reset,
    onError: () => undefined,
    onSuccess: (data) => {
      if (data.mfa_required) {
        onMfaRequired();
        return;
      }
      rememberHospitalCode(hospitalCode);
      setAuth(
        userSchema.parse({
          ...data.user,
          access_matrix: {},
          is_active: true,
          created_at: "",
          updated_at: "",
        }),
      );
      setPermissions(data.user.role, data.permissions, data.field_access);
      void navigate("/home");
    },
  });
}

/** Username and password for one hospital, with the two-factor step. */
export function PasswordSignIn({ hospitalCode, initialCredentials }: PasswordSignInProps) {
  const form = useForm<LoginFormInput>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { ...DEFAULT_LOGIN_FORM_VALUES, ...initialCredentials },
  });
  const [mfaStep, setMfaStep] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const captcha = useTurnstile("his_login");
  const login = usePasswordLogin(hospitalCode, mfaStep, mfaCode, captcha, () => setMfaStep(true));

  return (
    <form onSubmit={form.handleSubmit((values) => login.mutate(values))}>
      <Stack gap="md">
        <TextInput
          label="Username"
          placeholder="Enter your username"
          leftSection={<IconUser size={16} />}
          error={form.formState.errors.username?.message}
          {...form.register("username")}
          required
          size="md"
          autoComplete="username"
        />
        <PasswordInput
          label="Password"
          placeholder="Enter your password"
          leftSection={<IconLock size={16} />}
          error={form.formState.errors.password?.message}
          {...form.register("password")}
          required
          size="md"
          autoComplete="current-password"
          visibilityToggleButtonProps={{ "aria-label": "Show or hide password" }}
        />
        <Box className={classes.formFooter}>
          <Controller
            control={form.control}
            name="remember_me"
            render={({ field }) => (
              <Checkbox
                label="Remember me"
                size="xs"
                checked={field.value}
                onChange={(event) => field.onChange(event.currentTarget.checked)}
              />
            )}
          />
          <Anchor component={Link} to="/forgot-password" size="xs" c="primary">
            Forgot password?
          </Anchor>
        </Box>
        {login.isError && (
          <Alert tone="danger" data-testid="login-error">
            {login.error.message}
          </Alert>
        )}
        {mfaStep && (
          <TextInput
            label="Two-factor code"
            placeholder="6-digit code or recovery code"
            value={mfaCode}
            onChange={(event) => setMfaCode(event.currentTarget.value)}
            inputMode="numeric"
            autoFocus
            size="md"
          />
        )}
        {captcha.widget}
        <Button
          tone="primary"
          type="submit"
          fullWidth
          loading={login.isPending}
          disabled={!captcha.ready}
          size="md"
        >
          {mfaStep ? "Verify & Sign In" : "Sign In"}
        </Button>
      </Stack>
    </form>
  );
}
