import { MEDIA_LIMITS } from "./config.ts";

// Words shown to the maker when a file is refused.
export const MSG_IMAGE_TYPE = "That file is not a JPEG, PNG or WebP picture.";
export const MSG_BAD_IMAGE = "That picture could not be read. Try saving it again as a JPEG or PNG.";
export const MSG_EMPTY_FILE = "That file is empty.";
export const MSG_IMAGE_TOO_BIG = `Pictures can be at most ${MEDIA_LIMITS.imageBytes / 1024 / 1024} MB.`;
export const MSG_STORE_FAILED = "The file could not be saved. Please try again.";
export const MSG_MEDIA_MISSING = "A picture or video in this surprise is no longer available. Add it again.";
