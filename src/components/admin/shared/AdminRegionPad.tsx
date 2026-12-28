import { Box } from "@mantine/core";
import type { CSSProperties, ReactNode } from "react";

export function AdminRegionPad({
  children,
  fill = false,
}: {
  children: ReactNode;
  fill?: boolean;
}) {
  const fillStyle: CSSProperties | undefined = fill
    ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }
    : undefined;

  return (
    <Box px={16} pb={16} pt={4} style={fillStyle}>
      {children}
    </Box>
  );
}
