export type StandardPosition = 'Welder' | 'Fitter' | 'Grinder' | 'Coordinator' | 'Others';

export const POSITION_CATEGORIES: Record<StandardPosition, string[]> = {
  Welder: [
    'Full Weld (Root–Cap)',
    'Root Pass',
    'Hot Pass',
    'Filler Pass',
    'Capping',
    'Repair / Rework',
    'Cleaning',
    'Others',
  ],
  Fitter: [
    'Fit-Up',
    'Layout & Cutting',
    'Bevel & Prep',
    'Repair / Rework',
    'Cleaning',
    'Others',
  ],
  Grinder: [
    'Cleaning',
    'Bevel & Prep',
    'Interpass / Backgouge',
    'Weld Finishing',
    'Repair Prep',
    'Others',
  ],
  Coordinator: ['Monitoring', 'Others'],
  Others: ['Cleaning', 'Monitoring', 'Others']
};

/**
 * Detects the standard position group based on employee position string.
 */
export function detectPositionGroup(position?: string): StandardPosition {
  const p = (position || '').toLowerCase().trim();
  if (p.includes('weld')) return 'Welder';
  if (p.includes('fit')) return 'Fitter';
  if (p.includes('grind')) return 'Grinder';
  if (p.includes('coord')) return 'Coordinator';
  return 'Others';
}

/**
 * Returns available job categories for a given position string.
 */
export function getCategoriesForPosition(position?: string): string[] {
  const group = detectPositionGroup(position);
  return POSITION_CATEGORIES[group] || POSITION_CATEGORIES.Others;
}

/**
 * Returns the default job category for a given position string.
 */
export function getDefaultCategoryForPosition(position?: string): string {
  const group = detectPositionGroup(position);
  switch (group) {
    case 'Welder': return 'Full Weld (Root–Cap)';
    case 'Fitter': return 'Fit-Up';
    case 'Grinder': return 'Cleaning';
    case 'Coordinator': return 'Monitoring';
    default: return 'Others';
  }
}

/**
 * Return styling classes for category badges.
 */
export function getCategoryBadgeClass(category?: string): string {
  switch (category) {
    case 'Full Weld (Root–Cap)':
      return 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30';
    case 'Hot Pass':
      return 'bg-amber-500/15 text-amber-500 border border-amber-500/30';
    case 'Root Pass':
      return 'bg-rose-500/15 text-rose-500 border border-rose-500/30';
    case 'Filler Pass':
      return 'bg-orange-500/15 text-orange-500 border border-orange-500/30';
    case 'Capping':
      return 'bg-cyan-500/15 text-cyan-500 border border-cyan-500/30';
    case 'Repair / Rework':
      return 'bg-red-500/15 text-red-500 border border-red-500/30';
    case 'Fit-Up':
      return 'bg-indigo-500/15 text-indigo-500 border border-indigo-500/30';
    case 'Layout & Cutting':
      return 'bg-violet-500/15 text-violet-500 border border-violet-500/30';
    case 'Bevel & Prep':
      return 'bg-yellow-500/15 text-yellow-600 dark:text-yellow-400 border border-yellow-500/30';
    case 'Interpass / Backgouge':
      return 'bg-lime-500/15 text-lime-600 dark:text-lime-400 border border-lime-500/30';
    case 'Weld Finishing':
      return 'bg-blue-500/15 text-blue-500 border border-blue-500/30';
    case 'Repair Prep':
      return 'bg-pink-500/15 text-pink-500 border border-pink-500/30';
    case 'Cleaning':
      return 'bg-teal-500/15 text-teal-500 border border-teal-500/30';
    case 'Monitoring':
      return 'bg-sky-500/15 text-sky-500 border border-sky-500/30';
    case 'Others':
    default:
      return 'bg-slate-500/15 text-slate-400 border border-slate-500/30';
  }
}
