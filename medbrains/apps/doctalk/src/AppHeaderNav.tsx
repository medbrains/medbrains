/**
 * Top application bar and collapsible sidebar navigation for DocTalk Mini-HIMS.
 */
import {
  Anchor,
  AppShell,
  Avatar,
  Badge,
  Burger,
  Button,
  Group,
  Image,
  Menu,
  NavLink,
  ScrollArea,
  Stack,
  Text,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconBuildingHospital,
  IconBulb,
  IconChevronDown,
  IconCloudUpload,
  IconExternalLink,
  IconLogin,
  IconLogout,
  IconMoon,
  IconSearch,
  IconSpeakerphone,
  IconSun,
  IconTrash,
  IconUserCircle,
} from "@tabler/icons-react";
import type { ComponentType } from "react";
import type { TabKey } from "./appViews";
import type { ClinicProfile } from "./store/clinicTypes";

export interface NavItemConfig {
  key: TabKey;
  label: string;
  icon: ComponentType<{ size?: number }>;
  count?: number;
}

export interface AppHeaderProps {
  clinic: ClinicProfile;
  doctorInitials: string;
  navOpened: boolean;
  onToggleNav: () => void;
  onOpenLanding: () => void;
  onOpenCmd: () => void;
  onOpenGrowth: () => void;
  onOpenProfile: () => void;
  onOpenSignup: () => void;
  onOpenFeat: () => void;
  onClearDemoData: () => void;
  onManualSync: () => void;
  onSignOut: () => void;
  syncing: boolean;
  sessionState: "checking" | "verified" | "expired" | "offline";
  isCloudVerified: boolean;
  colorScheme: string;
  onToggleColorScheme: () => void;
}

/** Top header bar with clinic switcher, cloud sync status, and doctor profile menu. */
export function AppHeader({
  clinic,
  doctorInitials,
  navOpened,
  onToggleNav,
  onOpenLanding,
  onOpenCmd,
  onOpenGrowth,
  onOpenProfile,
  onOpenSignup,
  onOpenFeat,
  onClearDemoData,
  onManualSync,
  onSignOut,
  syncing,
  sessionState,
  isCloudVerified,
  colorScheme,
  onToggleColorScheme,
}: AppHeaderProps) {
  return (
    <AppShell.Header>
      <Group h="100%" px="md" justify="space-between" wrap="nowrap">
        <Group gap="xs" wrap="nowrap">
          <Burger
            opened={navOpened}
            onClick={onToggleNav}
            hiddenFrom="md"
            size="sm"
            aria-label="Toggle navigation"
          />
          <Anchor
            component="button"
            type="button"
            underline="never"
            c="inherit"
            onClick={onOpenLanding}
          >
            <Group gap="xs" wrap="nowrap">
              <Image src="/icon.png" alt="DocTalk icon" w={28} h={28} radius="xs" />
              <Text fw={800} size="lg">
                DocTalk
              </Text>
              <Badge variant="light" size="sm" visibleFrom="sm">
                {clinic.name}
              </Badge>
            </Group>
          </Anchor>
        </Group>

        <Group gap="xs" wrap="nowrap">
          <Button
            size="xs"
            variant="default"
            visibleFrom="lg"
            leftSection={<IconSearch size={14} />}
            onClick={onOpenCmd}
          >
            Quick Jump (⌘K)
          </Button>
          <Button
            size="xs"
            variant="light"
            color="grape"
            visibleFrom="sm"
            leftSection={<IconSpeakerphone size={14} />}
            onClick={onOpenGrowth}
          >
            Promote Clinic
          </Button>
          <Button
            size="xs"
            variant={isCloudVerified ? "light" : sessionState === "expired" ? "filled" : "default"}
            color={isCloudVerified ? "green" : sessionState === "expired" ? "orange" : undefined}
            loading={syncing || sessionState === "checking"}
            leftSection={isCloudVerified ? <IconCloudUpload size={14} /> : <IconLogin size={14} />}
            onClick={onManualSync}
          >
            {isCloudVerified
              ? "Cloud Synced"
              : sessionState === "expired"
                ? "Reconnect Session"
                : "Sign In"}
          </Button>

          <Menu shadow="md" width={250} position="bottom-end">
            <Menu.Target>
              <Button
                size="xs"
                variant="default"
                leftSection={
                  <Avatar size={18} radius="xl" color="blue">
                    {doctorInitials}
                  </Avatar>
                }
                rightSection={<IconChevronDown size={14} />}
              >
                {clinic.doctor.split(",")[0]}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>
                {clinic.name} ({clinic.code})
              </Menu.Label>
              <Menu.Item leftSection={<IconUserCircle size={15} />} onClick={onOpenProfile}>
                Doctor Profile &amp; Digital Signature
              </Menu.Item>
              <Menu.Item leftSection={<IconSpeakerphone size={15} />} onClick={onOpenGrowth}>
                Public Doctor Page &amp; QR Poster
              </Menu.Item>
              <Menu.Item
                leftSection={<IconTrash size={15} />}
                onClick={() => {
                  onClearDemoData();
                  notifications.show({
                    title: "Sample demo records cleared",
                    message: "Your clinic workspace now shows only your real records.",
                    color: "blue",
                  });
                }}
              >
                Clear Sample Demo Data
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item leftSection={<IconBuildingHospital size={15} />} onClick={onOpenSignup}>
                Register Another Clinic
              </Menu.Item>
              <Menu.Item leftSection={<IconBulb size={15} />} onClick={onOpenFeat}>
                Request a Feature
              </Menu.Item>
              {clinic.liveConnectedServer && (
                <Menu.Item color="red" leftSection={<IconLogout size={15} />} onClick={onSignOut}>
                  Sign Out &amp; Lock Browser
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>

          <Button
            size="xs"
            variant="default"
            aria-label="Toggle color scheme"
            onClick={onToggleColorScheme}
          >
            {colorScheme === "dark" ? <IconSun size={15} /> : <IconMoon size={15} />}
          </Button>
          <Button
            size="xs"
            variant="subtle"
            visibleFrom="xl"
            rightSection={<IconExternalLink size={14} />}
            onClick={onOpenLanding}
          >
            docta.lk
          </Button>
        </Group>
      </Group>
    </AppShell.Header>
  );
}

export interface AppSidebarProps {
  navItems: NavItemConfig[];
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  onOpenFindDoctors: () => void;
  onOpenFeat: () => void;
}

/** Collapsible sidebar listing all DocTalk clinical and operational workspaces. */
export function AppSidebar({
  navItems,
  activeTab,
  onSelectTab,
  onOpenFindDoctors,
  onOpenFeat,
}: AppSidebarProps) {
  return (
    <AppShell.Navbar p="xs">
      <AppShell.Section grow component={ScrollArea}>
        <Stack gap={2}>
          <Text size="xs" ff="monospace" fw={700} c="dimmed" px="xs" py={6}>
            DOCTALK MINI-HIMS
          </Text>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.key}
                label={item.label}
                active={activeTab === item.key}
                leftSection={<Icon size={16} />}
                rightSection={
                  item.count && item.count > 0 ? (
                    <Badge
                      size="xs"
                      variant="light"
                      color={activeTab === item.key ? "blue" : "gray"}
                    >
                      {item.count}
                    </Badge>
                  ) : undefined
                }
                onClick={() => onSelectTab(item.key)}
              />
            );
          })}
          <NavLink
            label="Find Doctors Directory"
            leftSection={<IconExternalLink size={16} />}
            onClick={onOpenFindDoctors}
          />
        </Stack>
      </AppShell.Section>
      <AppShell.Section pt="xs" pb="xs">
        <Button
          fullWidth
          size="xs"
          variant="light"
          leftSection={<IconBulb size={14} />}
          onClick={onOpenFeat}
        >
          Request a Feature
        </Button>
      </AppShell.Section>
    </AppShell.Navbar>
  );
}
