import { describeStorage, type StorageUsage } from "../../lib/media/storage-usage.ts";
import styles from "./storage-meter.module.css";

/** "12.4 MB of 150 MB used" with a bar, a warning when it is nearly or completely full, and a note about unsaved uploads. */
export function StorageMeter({ usage }: { usage: StorageUsage }) {
  const v = describeStorage(usage);
  return (
    <div className={styles.meter} data-testid="storage-meter" data-level={v.level}>
      <label className={styles.label}>
        Storage: <span data-testid="storage-text">{v.text}</span>
        <progress className={styles.bar} value={v.percent} max={100} aria-label="Storage used" />
      </label>
      {v.warning ? (
        <p role="status" className={v.level === "full" ? styles.full : styles.near} data-testid="storage-warning">
          {v.warning}
        </p>
      ) : null}
      {v.note ? <p className={styles.note}>{v.note}</p> : null}
    </div>
  );
}
