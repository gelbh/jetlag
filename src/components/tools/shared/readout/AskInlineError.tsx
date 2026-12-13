import { Alert } from "@mantine/core";
import { floatToneStyles } from "@/components/ui/banners/mapFloatToneStyles";

type AskInlineErrorProps = {
  message: string;
  id?: string;
};

type ErrorCopy = {
  title: string;
  detail: string;
};

/** `FetchTimeoutError` copy; must not fall into the GPS "timed out" branch. */
function isNetworkTimeoutMessage(lower: string): boolean {
  return lower.startsWith("request timed out after");
}

function isOutsidePlayAreaMessage(lower: string): boolean {
  return lower.includes("outside the play area");
}

export function askInlineErrorCopy(message: string): ErrorCopy {
  const lower = message.toLowerCase();
  if (isNetworkTimeoutMessage(lower)) {
    return {
      title: "Connection timed out",
      detail: "Map data took too long to load. Check your connection and try again.",
    };
  }
  if (isOutsidePlayAreaMessage(lower)) {
    return {
      title: "Outside the play area",
      detail: message,
    };
  }
  if (lower.includes("timed out") || lower.includes("waiting for your location")) {
    return {
      title: "Location timed out",
      detail:
        "GPS took too long to respond. Move outdoors for a clearer signal, try again, or tap the map to place your anchor.",
    };
  }
  if (lower.includes("blocked") || lower.includes("allow location")) {
    return {
      title: "Location blocked",
      detail: message,
    };
  }
  if (
    lower.includes("location unavailable") ||
    lower.includes("could not find a fix") ||
    (lower.includes("unavailable") && lower.includes("location"))
  ) {
    return {
      title: "Location unavailable",
      detail: "Your device could not find a fix. Try again, or tap the map to place your anchor.",
    };
  }
  return {
    title: "Couldn’t finish that step",
    detail: message,
  };
}

export function isLocationInlineError(message: string): boolean {
  const lower = message.toLowerCase();
  if (isNetworkTimeoutMessage(lower)) {
    return false;
  }
  if (isOutsidePlayAreaMessage(lower)) {
    return true;
  }
  return (
    lower.includes("timed out") ||
    lower.includes("waiting for your location") ||
    lower.includes("blocked") ||
    lower.includes("allow location") ||
    lower.includes("location unavailable") ||
    (lower.includes("unavailable") && lower.includes("location"))
  );
}

export function AskInlineError({ message, id }: AskInlineErrorProps) {
  const { title, detail } = askInlineErrorCopy(message);

  return (
    <Alert
      id={id}
      role="alert"
      color="halt"
      variant="light"
      title={title}
      styles={floatToneStyles("halt")}
      data-testid="ask-inline-error"
    >
      {detail}
    </Alert>
  );
}
