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
