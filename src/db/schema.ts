import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const createdAt = () =>
  integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`);

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const surprises = sqliteTable(
  "surprises",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    textBody: text("text_body"),
    // The surprise itself: a deck of slides as JSON (see src/lib/deck). Null on rows created before decks.
    content: text("content"),
    mediaKind: text("media_kind", { enum: ["image", "video", "none"] })
      .notNull()
      .default("none"),
    mediaKey: text("media_key"),
    mediaMime: text("media_mime"),
    mediaBytes: integer("media_bytes"),
    shareToken: text("share_token").notNull().unique(),
    // The 64x64 drawing as 4096 digits (0-7), kept so the owner can re-download the QR image.
    // Null on rows created before the drawing feature.
    drawing: text("drawing"),
    // sha256 (hex) of the drawing. Unique: one drawing belongs to one surprise at a time.
    drawingDigest: text("drawing_digest"),
    maxScans: integer("max_scans").notNull(),
    maxViewers: integer("max_viewers").notNull(),
    // Views one device may use. 1000 on pre-existing rows keeps their old behaviour (no per-device limit).
    maxScansPerDevice: integer("max_scans_per_device").notNull().default(1000),
    allowDownload: integer("allow_download", { mode: "boolean" })
      .notNull()
      .default(false),
    scansUsed: integer("scans_used").notNull().default(0),
    revoked: integer("revoked", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("surprises_owner_idx").on(t.ownerId),
    uniqueIndex("surprises_drawing_digest_uq").on(t.drawingDigest),
  ],
);

export const viewers = sqliteTable(
  "viewers",
  {
    surpriseId: text("surprise_id")
      .notNull()
      .references(() => surprises.id, { onDelete: "cascade" }),
    viewerHash: text("viewer_hash").notNull(),
    scans: integer("scans").notNull().default(0),
    firstSeen: integer("first_seen", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => [primaryKey({ columns: [t.surpriseId, t.viewerHash] })],
);

// Fixed-window attempt counters for rate limiting. `key` is "<scope>:<sha256(identifier)>",
// so raw emails and IP addresses are never stored. window_start is unix seconds.
export const rateLimits = sqliteTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [index("rate_limits_window_idx").on(t.windowStart)],
);

// Uploaded images and videos. The file itself lives in storage under storage_key; this row says whose
// it is and how big it is. surprise_id is null while a file is uploaded but not yet used by a saved
// surprise. Deleting the surprise or the owner deletes these rows.
export const media = sqliteTable(
  "media",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    surpriseId: text("surprise_id").references(() => surprises.id, {
      onDelete: "cascade",
    }),
    kind: text("kind", { enum: ["image", "video"] }).notNull(),
    mime: text("mime").notNull(),
    bytes: integer("bytes").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    index("media_owner_idx").on(t.ownerId),
    index("media_surprise_idx").on(t.surpriseId),
  ],
);

// A file the browser is sending straight to storage. The row is made BEFORE the upload starts and reserves room in
// the owner's space (counted together with media until it expires or is finished), so unfinished uploads can never
// grow past the account limit. Finishing an upload deletes this row and creates the media row. The file waits in
// storage under staging_key (never served to anyone) until the server has checked it.
export const uploadIntents = sqliteTable(
  "upload_intents",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["image", "video"] }).notNull(),
    bytes: integer("bytes").notNull(),
    stagingKey: text("staging_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index("upload_intents_owner_idx").on(t.ownerId)],
);
