import type { MantineLoaderComponent } from "@mantine/core";
import { forwardRef } from "react";
import styles from "./EcgLoader.module.scss";

/** Clinical P-QRS-T path normalized with smooth P/T waves and R-wave apex at (64, 2.5). */
const ECG_PATH =
  "M0,13 L26,13 C30,13 33,9.2 38,9.2 C43,9.2 46,13 50,13 L55,13 L58.5,16.5 L64,2.5 L68.5,21 L72.5,10.5 L75.5,13 L83,13 C88,13 91.5,8.2 97,8.2 C102.5,8.2 106,13 111,13 L120,13";

/**
 * Enhanced ECG Loader — MedBrains clinical monitor heartbeat animation.
 *
 * Renders a faint bedside-monitor ghost trace beneath a smooth phosphor-style
 * P-QRS-T sweep with a synchronized pulse ripple at the R-wave apex (64, 2.5).
 * Respects `prefers-reduced-motion` and inherits `currentColor` inside Buttons.
 */
export const EcgLoader: MantineLoaderComponent = forwardRef(({ style, ...others }, ref) => {
  return (
    <svg
      ref={ref}
      className={styles.ecgLoader}
      viewBox="0 0 120 24"
      preserveAspectRatio="xMidYMid meet"
      fill="none"
      role="img"
      aria-label="Loading"
      style={{
        width: "var(--loader-size, 108px)",
        height: "calc(var(--loader-size, 108px) * 0.22)",
        ...style,
      }}
      {...others}
    >
      <line className={styles.baseline} x1="0" y1="13" x2="120" y2="13" />
      <path className={styles.ghostTrace} d={ECG_PATH} />
      <path className={styles.trace} d={ECG_PATH} />
      <circle className={styles.beaconRipple} cx="64" cy="2.5" r="2.2" />
      <circle className={styles.beacon} cx="64" cy="2.5" r="2.1" />
    </svg>
  );
});

EcgLoader.displayName = "EcgLoader";
