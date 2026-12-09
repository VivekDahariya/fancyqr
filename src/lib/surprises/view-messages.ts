export type ViewFailure = "not_found" | "limit_reached" | "viewers_full" | "device_limit_reached";

// Missing, malformed and revoked links all share this one message on purpose.
export const UNAVAILABLE_MESSAGE = "This surprise isn't available.";

export function viewFailureMessage(status: ViewFailure): string {
  switch (status) {
    case "limit_reached":
      return "This surprise has already been opened the maximum number of times.";
    case "viewers_full":
      return "This surprise has reached the maximum number of devices.";
    case "device_limit_reached":
      return "You have reached the maximum number of views allowed on this device.";
    case "not_found":
      return UNAVAILABLE_MESSAGE;
  }
}
