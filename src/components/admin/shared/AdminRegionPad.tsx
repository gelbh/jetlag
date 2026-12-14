import { Box } from "@mantine/core";
import type { ReactNode } from "react";

export function AdminRegionPad({ children }: { children: ReactNode }) {
  return (
    <Box px={16} pb={16} pt={4}>
      {children}
    </Box>
  );
}
