export { APP_NAME, cubeIcon, logo, logoColors } from './logo';

/** Design tokens from the customer mockup. Framework-free so web and native share them. */
export const colors = {
  green: '#1F6F54',
  greenDark: '#174F3C',
  greenLight: '#7FD1A8',
  greenTint: '#DDEFE5',
  greenWash: '#EEF6F1',
  ink: '#1B1F1D',
  inkSoft: '#3A403C',
  muted: '#5C625E',
  mutedOnInk: '#C9CEC9',
  paper: '#F6F5F1',
  white: '#FFFFFF',
  border: '#E3E0D8',
  borderStrong: '#D9D6CE',
  /** Outlines of fields and controls: dark enough to see (3 to 1 on white and paper). */
  borderField: '#85827A',
  saleOrange: '#9A4A12',
  saleTint: '#FBEADB',
  saleWash: '#FBF3EC',
  storedBlue: '#2F4B6E',
  storedTint: '#E6ECF3',
  soldGrey: '#4A4F4C',
  soldTint: '#ECEBE6',
  danger: '#A3271F',
  dangerTint: '#FBE9E7',
} as const;

export const fonts = {
  heading: 'Space Grotesk',
  body: 'Inter',
} as const;

export const radii = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 32 } as const;

/** Minimum touch target; the staff app uses the larger one for gloves. */
export const touch = { min: 44, staff: 64 } as const;

/** Colours per customer-facing group, from the mockup. */
export const statusColors = {
  stored: { fg: colors.storedBlue, bg: colors.storedTint },
  for_sale: { fg: colors.saleOrange, bg: colors.saleTint },
  coming_home: { fg: colors.green, bg: colors.greenTint },
  sold: { fg: colors.soldGrey, bg: colors.soldTint },
  other: { fg: colors.muted, bg: colors.soldTint },
} as const;
