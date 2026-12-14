import { Box } from "@mantine/core";
import { memo, useEffect, useState } from "react";
import { useLocation } from "react-router";
import styles from "./TopProgressBar.module.scss";

const BAR_DURATION_MS = 240;

/**
 * GPU-composited route progress hairline (`transform: scaleX()` only).
 * Replaces the 3.5 s SVG `<mask>` + `drop-shadow` animation that stalled
 * macOS WKWebView and WebView2 frames during every route transition.
 */
function TopProgressBarInner() {
  const { key } = useLocation();
  const [activeKey, setActiveKey] = useState<string | null>(null);

  useEffect(() => {
    setActiveKey(key);
    const timer = window.setTimeout(() => setActiveKey(null), BAR_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [key]);

  if (activeKey === null) return null;

  return (
    <Box className={styles.track} aria-hidden="true">
      <Box key={activeKey} className={styles.bar} />
    </Box>
  );
}

export const TopProgressBar = memo(TopProgressBarInner);
