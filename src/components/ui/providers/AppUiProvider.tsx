import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { type ReactNode, useEffect, useState } from "react";
import {
  getPlayerPhoneShellPortalHost,
  subscribePlayerPhoneShellPortalHost,
} from "@/components/ui/layout/playerPhoneShellPortalHost";
import { useHydrated } from "@/hooks/app/useHydrated";
import { PHONE_SHELL_MAX_WIDTH_PX } from "@/theme/phoneShell";
import { JETLAG_TOAST_Z_INDEX, jetlagCssVariablesResolver, jetlagTheme } from "@/theme/theme";

function ShellAwareNotifications() {
  const hydrated = useHydrated();
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(
    getPlayerPhoneShellPortalHost,
  );

  useEffect(() => subscribePlayerPhoneShellPortalHost(setPortalTarget), []);

  // ponytail: Mantine 9.8.3 Portal is effect-gated; keep toasts off prerender/hydrate first paint.
  if (!hydrated) return null;

  return (
    <Notifications
      zIndex={JETLAG_TOAST_Z_INDEX}
      position="top-center"
      autoClose={4200}
      limit={3}
      containerWidth={PHONE_SHELL_MAX_WIDTH_PX}
      withinPortal
      portalProps={portalTarget ? { target: portalTarget } : undefined}
    />
  );
}

export function AppUiProvider({ children }: { children: ReactNode }) {
  return (
    <MantineProvider
      theme={jetlagTheme}
      defaultColorScheme="dark"
      forceColorScheme="dark"
      cssVariablesResolver={jetlagCssVariablesResolver}
    >
      <ShellAwareNotifications />
      {children}
    </MantineProvider>
  );
}
