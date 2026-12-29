import { useState, useEffect, useCallback, useMemo } from 'react';
import { useUIStore } from '../store';

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  mozFullScreenEnabled?: boolean;
  msFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
}

function getNativeFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as FullscreenDocument;
  return (
    doc.fullscreenElement ||
    doc.webkitFullscreenElement ||
    doc.mozFullScreenElement ||
    doc.msFullscreenElement ||
    null
  );
}

function detectIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isAppleMobile = /iPhone|iPad|iPod/i.test(ua);
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return isAppleMobile || isIPadOS;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone);
  return mediaStandalone || iosStandalone;
}

function detectNativeSupport(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  const el = document.documentElement as FullscreenElement;
  const hasMethod = Boolean(
    el.requestFullscreen ||
      el.webkitRequestFullscreen ||
      el.mozRequestFullScreen ||
      el.msRequestFullscreen
  );
  if (!hasMethod) return false;

  // Explicit false means browser or iframe policy disallows fullscreen
  if (doc.fullscreenEnabled === false) return false;
  if (doc.fullscreenEnabled === true) return true;
  if (doc.webkitFullscreenEnabled === false) return false;
  return true;
}

let toastTimer: number | null = null;

function showTransientToast(setToast: (msg: string | null) => void, msg: string) {
  setToast(msg);
  if (toastTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(toastTimer);
  }
  if (typeof window !== 'undefined') {
    toastTimer = window.setTimeout(() => {
      setToast(null);
      toastTimer = null;
    }, 3200);
  }
}

export function useFullscreen() {
  const focusMode = useUIStore((s) => s.focusMode);
  const setFocusMode = useUIStore((s) => s.setFocusMode);
  const setFullscreenGuideOpen = useUIStore((s) => s.setFullscreenGuideOpen);
  const setFullscreenToast = useUIStore((s) => s.setFullscreenToast);

  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(() =>
    Boolean(getNativeFullscreenElement())
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());

  const isIOS = useMemo(() => detectIOS(), []);
  const isNativeSupported = useMemo(() => detectNativeSupport(), []);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsNativeFullscreen(Boolean(getNativeFullscreenElement()));
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    document.addEventListener('mozfullscreenchange', onFullscreenChange);
    document.addEventListener('MSFullscreenChange', onFullscreenChange);

    let mql: MediaQueryList | null = null;
    const onDisplayModeChange = () => setIsStandalone(detectStandalone());
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      mql = window.matchMedia('(display-mode: standalone)');
      mql.addEventListener?.('change', onDisplayModeChange);
    }

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      document.removeEventListener('mozfullscreenchange', onFullscreenChange);
      document.removeEventListener('MSFullscreenChange', onFullscreenChange);
      mql?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  const enterNativeFullscreen = useCallback(async (): Promise<boolean> => {
    const el = document.documentElement as FullscreenElement;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
        return true;
      }
      if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        return true;
      }
      if (el.mozRequestFullScreen) {
        await el.mozRequestFullScreen();
        return true;
      }
      if (el.msRequestFullscreen) {
        await el.msRequestFullscreen();
        return true;
      }
    } catch {
      // Blocked by iframe sandbox, permissions policy, or browser restriction
      return false;
    }
    return false;
  }, []);

  const exitNativeFullscreen = useCallback(async (): Promise<void> => {
    const doc = document as FullscreenDocument;
    if (!getNativeFullscreenElement()) return;
    try {
      if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      } else if (doc.mozCancelFullScreen) {
        await doc.mozCancelFullScreen();
      } else if (doc.msExitFullscreen) {
        await doc.msExitFullscreen();
      }
    } catch {
      // Ignore exit errors
    }
  }, []);

  const exitAllFullscreen = useCallback(async () => {
    setFocusMode(false);
    await exitNativeFullscreen();
  }, [exitNativeFullscreen, setFocusMode]);

  const toggleFullscreen = useCallback(async () => {
    // If currently in native fullscreen or focus mode, exit cleanly
    if (isNativeFullscreen || focusMode) {
      await exitAllFullscreen();
      return;
    }

    // Already running as installed Home Screen PWA -> maximize workspace directly
    if (isStandalone) {
      setFocusMode(true);
      showTransientToast(setFullscreenToast, 'Focus mode active — tap Exit anytime');
      return;
    }

    // Try native browser fullscreen first on supported platforms
    if (isNativeSupported && !isIOS) {
      const entered = await enterNativeFullscreen();
      if (entered) {
        setIsNativeFullscreen(true);
        return;
      }
      // Fallback gracefully when embedded inside an iframe or restricted preview
      setFocusMode(true);
      showTransientToast(
        setFullscreenToast,
        'Browser full screen restricted here — Focus mode enabled'
      );
      return;
    }

    // iOS Safari (no native Fullscreen API) -> open guide with Add-to-Home-Screen + Focus Mode
    if (isIOS) {
      setFullscreenGuideOpen(true);
      return;
    }

    // Any other unsupported browser -> immediate edge-to-edge focus mode
    setFocusMode(true);
    showTransientToast(setFullscreenToast, 'Focus mode active — bars hidden for max screen space');
  }, [
    isNativeFullscreen,
    focusMode,
    isStandalone,
    isNativeSupported,
    isIOS,
    exitAllFullscreen,
    enterNativeFullscreen,
    setFocusMode,
    setFullscreenGuideOpen,
    setFullscreenToast,
  ]);

  return {
    isFullscreen: isNativeFullscreen,
    isFocusMode: focusMode,
    isAnyFullscreen: isNativeFullscreen || focusMode,
    isStandalone,
    isIOS,
    isNativeSupported,
    enterNativeFullscreen,
    exitNativeFullscreen,
    exitAllFullscreen,
    toggleFullscreen,
    setFocusMode,
    openGuide: () => setFullscreenGuideOpen(true),
  };
}
