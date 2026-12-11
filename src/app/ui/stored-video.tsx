"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import styles from "./slide-view.module.css";

/** The one video that is playing now: starting another stops it, so two never play over each other. */
let playingNow: HTMLVideoElement | null = null;

/** A tap on the play button must not also turn the slide (the stage reads taps and swipes). */
const keepHere = (e: PointerEvent<HTMLElement>) => e.stopPropagation();

/**
 * A video the maker uploaded, filling its box (cropped, never stretched). It shows its first frame and does
 * nothing until the viewer presses play (`playable`); in the editor it is only a picture of the video.
 * It stops when its slide is not showing. If it cannot be loaded or played the box shows a quiet placeholder.
 */
export function StoredVideo({ src, active = true, playable = false }: { src: string; active?: boolean; playable?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);

  // All slides stay mounted, so a video on a slide that is no longer showing has to be stopped here.
  useEffect(() => {
    if (!active) video.current?.pause();
  }, [active]);

  useEffect(() => {
    const el = video.current;
    return () => {
      if (el && playingNow === el) playingNow = null;
    };
  }, []);

  if (failed) return <div className={styles.missing}>Video unavailable</div>;

  function toggle() {
    const el = video.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    el.play().catch((e: unknown) => {
      // A press that interrupts itself (AbortError) is harmless; a file this browser cannot decode is not.
      if (e instanceof DOMException && e.name === "NotSupportedError") setFailed(true);
    });
  }

  return (
    <>
      <video
        ref={video}
        className={styles.video}
        // #t=0.001 makes every browser, including phones, show the first frame instead of a black box
        src={`${src}#t=0.001`}
        preload="metadata"
        playsInline
        disablePictureInPicture
        disableRemotePlayback
        onError={() => setFailed(true)}
        onPlay={(e) => {
          if (playingNow && playingNow !== e.currentTarget) playingNow.pause();
          playingNow = e.currentTarget;
          setPlaying(true);
        }}
        onPause={(e) => {
          if (playingNow === e.currentTarget) playingNow = null;
          setPlaying(false);
        }}
        onEnded={() => setPlaying(false)}
      />
      {playable ? (
        <button
          type="button"
          className={playing ? `${styles.playButton} ${styles.playing}` : styles.playButton}
          aria-label={playing ? "Pause video" : "Play video"}
          onPointerDown={keepHere}
          onPointerUp={keepHere}
          onClick={toggle}
        >
          {playing ? "❚❚" : "▶"}
        </button>
      ) : null}
    </>
  );
}
