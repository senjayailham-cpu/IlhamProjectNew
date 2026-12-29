import React from 'react';
import { createPortal } from 'react-dom';
import {
  Maximize2,
  Minimize2,
  Expand,
  Share,
  PlusSquare,
  Smartphone,
  X,
  CheckCircle2,
  PanelTopClose,
} from 'lucide-react';
import { useUIStore } from '../../store';
import { useFullscreen } from '../../hooks/useFullscreen';

export interface FullscreenToggleProps {
  variant?: 'topbar' | 'mobile' | 'drawer';
  onAction?: () => void;
  className?: string;
}

export function FullscreenToggle({
  variant = 'topbar',
  onAction,
  className = '',
}: FullscreenToggleProps) {
  const { isAnyFullscreen, isFullscreen, isFocusMode, toggleFullscreen } = useFullscreen();

  const handleClick = () => {
    void toggleFullscreen();
    onAction?.();
  };

  if (variant === 'mobile') {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={isAnyFullscreen}
        aria-label={isAnyFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
        title={isAnyFullscreen ? 'Exit Full Screen' : 'Full Screen'}
        className={`p-1.5 rounded-lg transition-colors cursor-pointer touch-manipulation flex items-center justify-center min-w-[34px] min-h-[34px] ${
          isAnyFullscreen
            ? 'bg-base-accent-dim text-base-accent border border-base-accent/30'
            : 'hover:bg-base-surface2 text-base-muted hover:text-base-text'
        } ${className}`}
      >
        {isAnyFullscreen ? (
          <Minimize2 className="h-4.5 w-4.5" />
        ) : (
          <Maximize2 className="h-4.5 w-4.5" />
        )}
      </button>
    );
  }

  if (variant === 'drawer') {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={isAnyFullscreen}
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer touch-manipulation min-h-[44px] ${
          isAnyFullscreen
            ? 'bg-base-accent-dim text-base-accent border-base-accent/30'
            : 'bg-base-surface border-base-border text-base-text hover:bg-base-surface3'
        } ${className}`}
      >
        <span className="flex items-center gap-2">
          {isAnyFullscreen ? (
            <Minimize2 className="h-4 w-4 text-base-accent shrink-0" />
          ) : (
            <Maximize2 className="h-4 w-4 text-base-accent shrink-0" />
          )}
          <span>{isAnyFullscreen ? 'Exit Full Screen' : 'Full Screen Mode'}</span>
        </span>
        <span
          className={`text-[10px] font-mono font-bold uppercase ${
            isAnyFullscreen ? 'text-base-accent' : 'text-base-muted'
          }`}
        >
          {isFullscreen ? 'ON' : isFocusMode ? 'FOCUS' : 'OFF'}
        </span>
      </button>
    );
  }

  // Default: Desktop / Tablet Top Bar button
  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={isAnyFullscreen}
      aria-label={isAnyFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
      title={
        isAnyFullscreen
          ? 'Exit Full Screen (or press Esc)'
          : 'Enter Full Screen (hide browser bars)'
      }
      className={`group flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all duration-200 cursor-pointer shadow-xs select-none ${
        isAnyFullscreen
          ? 'bg-base-accent-dim border-base-accent/40 text-base-accent hover:bg-base-accent hover:text-base-accent-fg'
          : 'bg-base-surface2 hover:bg-base-surface3 border-base-border text-base-text hover:border-base-border2'
      } ${className}`}
    >
      {isAnyFullscreen ? (
        <Minimize2 className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:scale-95" />
      ) : (
        <Maximize2 className="h-3.5 w-3.5 text-base-accent shrink-0 transition-transform duration-200 group-hover:scale-110" />
      )}
      <span className="hidden xl:inline font-condensed font-bold uppercase tracking-wider">
        {isAnyFullscreen ? 'Exit Full' : 'Full Screen'}
      </span>
    </button>
  );
}

/**
 * Global floating controls + iOS PWA guide sheet + transient status toast.
 * Mount once at the root of App.tsx.
 */
export function FullscreenChrome() {
  const isFullscreenGuideOpen = useUIStore((s) => s.isFullscreenGuideOpen);
  const setFullscreenGuideOpen = useUIStore((s) => s.setFullscreenGuideOpen);
  const fullscreenToast = useUIStore((s) => s.fullscreenToast);
  const setFullscreenToast = useUIStore((s) => s.setFullscreenToast);

  const {
    isFullscreen,
    isFocusMode,
    isIOS,
    isNativeSupported,
    setFocusMode,
    enterNativeFullscreen,
    exitAllFullscreen,
  } = useFullscreen();

  const handleEnableFocusNow = () => {
    setFullscreenGuideOpen(false);
    setFocusMode(true);
  };

  const handleUpgradeToNative = async () => {
    await enterNativeFullscreen();
  };

  return (
    <>
      {/* Floating Exit Control Bar when Focus Mode hides app header & sidebar */}
      {isFocusMode && (
        <div
          className="fixed right-3 sm:right-5 z-[120] flex items-center gap-1.5 rounded-full bg-base-surface/95 backdrop-blur-md border border-base-border2 shadow-2xl p-1.5 animate-in fade-in slide-in-from-bottom-2 duration-200"
          style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          role="toolbar"
          aria-label="Full screen workspace controls"
        >
          {isNativeSupported && !isIOS && !isFullscreen && (
            <button
              type="button"
              onClick={handleUpgradeToNative}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-base-surface2 hover:bg-base-surface3 border border-base-border text-base-text text-xs font-condensed font-bold uppercase tracking-wider transition-colors cursor-pointer min-h-[36px]"
              title="Also hide browser address bar & tabs"
            >
              <Expand className="h-3.5 w-3.5 text-base-accent shrink-0" />
              <span className="hidden sm:inline">Browser Full</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void exitAllFullscreen()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-base-accent hover:bg-base-accent2 text-base-accent-fg text-xs font-condensed font-extrabold uppercase tracking-wider transition-colors cursor-pointer min-h-[36px] shadow-sm"
            title="Show navigation & exit full screen"
          >
            <Minimize2 className="h-3.5 w-3.5 shrink-0" />
            <span>{isFullscreen ? 'Exit Full Screen' : 'Exit Focus'}</span>
          </button>
        </div>
      )}

      {/* Subtle auto-dismiss toast for fallback / standalone status */}
      {fullscreenToast &&
        createPortal(
          <div
            className="fixed left-1/2 -translate-x-1/2 z-[250] pointer-events-none px-4 max-w-[92vw] animate-in fade-in slide-in-from-top-2 duration-200"
            style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
          >
            <div className="pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-base-surface/95 backdrop-blur-md border border-base-border2 shadow-2xl text-xs font-semibold text-base-text">
              <CheckCircle2 className="h-4 w-4 text-base-accent shrink-0" />
              <span>{fullscreenToast}</span>
              <button
                type="button"
                onClick={() => setFullscreenToast(null)}
                className="p-0.5 rounded text-base-muted hover:text-base-text cursor-pointer"
                aria-label="Dismiss message"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* iOS Safari / Full-Screen Options Sheet */}
      {isFullscreenGuideOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[260] bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setFullscreenGuideOpen(false)}
          >
            <div
              className="w-full sm:max-w-md bg-base-surface border border-base-border rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
              style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="fullscreen-guide-title"
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-base-border bg-base-surface2 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-base-accent-dim border border-base-accent/30 flex items-center justify-center shrink-0">
                    <Maximize2 className="h-4 w-4 text-base-accent" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="fullscreen-guide-title"
                      className="text-sm font-condensed font-black uppercase tracking-wider text-base-text truncate"
                    >
                      Full Screen Options
                    </h2>
                    <p className="text-[11px] text-base-muted truncate">
                      Maximize workspace on iPhone &amp; iPad
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFullscreenGuideOpen(false)}
                  className="p-2 rounded-lg hover:bg-base-surface3 text-base-muted hover:text-base-text cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center"
                  aria-label="Close full screen options"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 space-y-4 overflow-y-auto flex-1">
                {/* Instant option: Focus Mode */}
                <div className="rounded-xl border border-base-accent/30 bg-base-accent-dim/50 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <PanelTopClose className="h-5 w-5 text-base-accent shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-base-text">
                        Instant Focus Mode (Works Right Now)
                      </p>
                      <p className="text-[11px] text-base-muted leading-relaxed">
                        Hides the app header and sidebar immediately for maximum screen space on this device.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleEnableFocusNow}
                    className="w-full min-h-[44px] rounded-xl bg-base-accent hover:bg-base-accent2 text-base-accent-fg font-condensed font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Maximize2 className="h-4 w-4" />
                    <span>Enable Focus Mode Now</span>
                  </button>
                </div>

                {/* True full screen on iOS Safari via Add to Home Screen */}
                <div className="rounded-xl border border-base-border bg-base-surface2 p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Smartphone className="h-4 w-4 text-base-accent shrink-0" />
                    <p className="text-xs font-bold text-base-text">
                      True Full Screen (Hide Safari Bar)
                    </p>
                  </div>
                  <p className="text-[11px] text-base-muted leading-relaxed">
                    Safari on iPhone &amp; iPad blocks direct full screen for regular tabs. Install it to your Home Screen once to launch without any browser bar:
                  </p>
                  <ol className="space-y-2.5 text-xs text-base-text">
                    <li className="flex items-center gap-3 p-2.5 rounded-lg bg-base-surface border border-base-border">
                      <span className="w-6 h-6 rounded-md bg-base-surface3 font-mono font-bold text-[11px] text-base-accent flex items-center justify-center shrink-0">
                        1
                      </span>
                      <span className="flex-1">
                        Tap the <strong>Share</strong> icon in Safari
                      </span>
                      <Share className="h-4 w-4 text-base-blue shrink-0" />
                    </li>
                    <li className="flex items-center gap-3 p-2.5 rounded-lg bg-base-surface border border-base-border">
                      <span className="w-6 h-6 rounded-md bg-base-surface3 font-mono font-bold text-[11px] text-base-accent flex items-center justify-center shrink-0">
                        2
                      </span>
                      <span className="flex-1">
                        Select <strong>Add to Home Screen</strong>
                      </span>
                      <PlusSquare className="h-4 w-4 text-base-accent shrink-0" />
                    </li>
                    <li className="flex items-center gap-3 p-2.5 rounded-lg bg-base-surface border border-base-border">
                      <span className="w-6 h-6 rounded-md bg-base-surface3 font-mono font-bold text-[11px] text-base-accent flex items-center justify-center shrink-0">
                        3
                      </span>
                      <span className="flex-1">
                        Open the app from your Home Screen icon
                      </span>
                      <CheckCircle2 className="h-4 w-4 text-base-green shrink-0" />
                    </li>
                  </ol>
                </div>
              </div>

              {/* Footer */}
              <div className="px-5 py-3 border-t border-base-border bg-base-surface2 shrink-0">
                <button
                  type="button"
                  onClick={() => setFullscreenGuideOpen(false)}
                  className="w-full min-h-[44px] rounded-xl bg-base-surface border border-base-border hover:bg-base-surface3 text-base-text font-condensed font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
