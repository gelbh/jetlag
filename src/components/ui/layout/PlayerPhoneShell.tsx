import { Box } from "@mantine/core";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useHydrated } from "@/hooks/app/useHydrated";
import { useLandscapeMapDominant } from "@/hooks/layout/useLandscapeMapDominant";
import { PHONE_SHELL_MAX_WIDTH_PX } from "@/theme/phoneShell";
import { PlayerPhoneShellPortalContext } from "./PlayerPhoneShellPortalContext";
import {
  getPlayerPhoneShellPortalHost,
  setPlayerPhoneShellPortalHost,
} from "./playerPhoneShellPortalHost";

export function PlayerPhoneShell({ children }: { children: ReactNode }) {
  const shellRef = useRef<HTMLDivElement>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const hydrated = useHydrated();
  const landscapeDominant = useLandscapeMapDominant();
  // matchMedia during prerender can disagree with hydrateRoot's getServerSnapshot(false).
  const phoneLandscape = hydrated && landscapeDominant;

  useLayoutEffect(() => {
    const el = shellRef.current;
    setPortalTarget(el);
    setPlayerPhoneShellPortalHost(el);
    return () => {
      if (getPlayerPhoneShellPortalHost() === el) {
        setPlayerPhoneShellPortalHost(null);
      }
    };
  }, []);

  return (
    <PlayerPhoneShellPortalContext.Provider value={portalTarget}>
      <Box
        ref={shellRef}
        data-testid="player-phone-shell"
        data-player-phone-shell
        mx="auto"
        w="100%"
        maw={phoneLandscape ? undefined : PHONE_SHELL_MAX_WIDTH_PX}
        h="100%"
        mih="100%"
        pos="relative"
        style={{
          display: "flex",
          flexDirection: "column",
          /* Containing block for position:fixed Mantine Drawer/Notifications. */
          transform: "translateZ(0)",
        }}
      >
        {children}
      </Box>
    </PlayerPhoneShellPortalContext.Provider>
  );
}
