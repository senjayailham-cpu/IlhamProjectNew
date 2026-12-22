import React from 'react';
import { useAppStore } from '../../store';

export interface BrandLogoProps {
  variant?: 'sidebar' | 'collapsed' | 'mobile' | 'login';
  className?: string;
}

const AUSTIN_LOGO_LIGHT = '/assets/aistudio/austin-logo-light.png';
const AUSTIN_LOGO_DARK = '/assets/aistudio/austin-logo-dark.png';
const AUSTIN_MARK_LIGHT = '/assets/aistudio/austin-mark-light.png';
const AUSTIN_MARK_DARK = '/assets/aistudio/austin-mark-dark.png';

export const BrandMarkSvg: React.FC<{ className?: string; alt?: string }> = ({
  className = 'w-8 h-8',
  alt = 'Austin',
}) => (
  <>
    <img
      src={AUSTIN_MARK_LIGHT}
      alt={alt}
      className={`object-contain select-none dark:hidden ${className}`}
      draggable={false}
    />
    <img
      src={AUSTIN_MARK_DARK}
      alt={alt}
      className={`object-contain select-none hidden dark:block ${className}`}
      draggable={false}
    />
  </>
);

const BrandWordmarkImg: React.FC<{ className?: string; alt: string }> = ({
  className = 'h-7 w-auto',
  alt,
}) => (
  <>
    <img
      src={AUSTIN_LOGO_LIGHT}
      alt={alt}
      className={`object-contain object-left select-none dark:hidden ${className}`}
      draggable={false}
    />
    <img
      src={AUSTIN_LOGO_DARK}
      alt={alt}
      className={`object-contain object-left select-none hidden dark:block ${className}`}
      draggable={false}
    />
  </>
);

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'sidebar',
  className = '',
}) => {
  const orgSettings = useAppStore((s) => s.orgSettings);
  const companyName = (orgSettings?.companyName || '').trim() || 'Austin';

  if (variant === 'collapsed') {
    return (
      <div
        className={`flex items-center justify-center ${className}`}
        title={companyName}
      >
        <BrandMarkSvg className="w-9 h-9 shrink-0" alt={companyName} />
      </div>
    );
  }

  if (variant === 'login') {
    return (
      <div className={`flex flex-col items-center text-center select-none ${className}`}>
        <div className="mb-3 px-3 py-2 flex items-center justify-center">
          <BrandWordmarkImg
            className="h-12 sm:h-14 w-auto max-w-[260px] object-center"
            alt={companyName}
          />
        </div>
      </div>
    );
  }

  if (variant === 'mobile') {
    return (
      <div className={`flex items-center min-w-0 select-none ${className}`}>
        <BrandWordmarkImg className="h-6 w-auto max-w-[138px]" alt={companyName} />
      </div>
    );
  }

  // Default: 'sidebar'
  return (
    <div className={`flex flex-col justify-center min-w-0 select-none ${className}`}>
      <BrandWordmarkImg className="h-7 w-auto max-w-[160px]" alt={companyName} />
      <span className="text-[9px] font-condensed font-bold uppercase tracking-[0.16em] text-base-muted mt-0.5 whitespace-nowrap truncate">
        Operations Console
      </span>
    </div>
  );
};

export default BrandLogo;
