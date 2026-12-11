import { MEDIA_LIMITS } from "./config.ts";

// Words shown to the maker when a video is refused.
export const MSG_VIDEO_TYPE = "That file is not an MP4, MOV or WebM video.";
export const MSG_BAD_VIDEO = "That video could not be read. Try exporting it again as an MP4.";
export const MSG_VIDEO_CODEC = "This video uses a format many browsers cannot play (for example HEVC / H.265). Export it as an H.264 MP4 and try again.";
export const MSG_NO_VIDEO_TRACK = "That file has no video in it.";
export const MSG_VIDEO_TOO_BIG = `Videos can be at most ${MEDIA_LIMITS.videoBytes / 1024 / 1024} MB.`;
