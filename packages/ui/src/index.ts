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
  /** A block that is dark in light mode too, like the bill, and what is on it. */
  panel: '#1B1F1D',
  onPanel: '#FFFFFF',
  mutedOnPanel: '#C9CEC9',
  greenOnPanel: '#7FD1A8',
  trackOnPanel: '#3A403C',
  /** Over a screen that is under a menu or a sheet. */
  shade: 'rgba(27, 31, 29, 0.45)',
  /** The letters of the logo. */
  logo: '#012416',
} as const;

export type Colors = Record<keyof typeof colors, string>;

/**
 * Dark mode for the phone apps. The names keep their role, not their shade: "white" is the surface of a
 * card and the text on a filled button, "ink" the text and that button. The same shades as the website's
 * (apps/web/src/app/globals.css); keep them in step.
 */
export const darkColors: Colors = {
  green: '#7ADBA9',
  greenDark: '#A6E8C6',
  greenLight: '#17694A',
  greenTint: '#0B4A2F',
  greenWash: '#083F29',
  ink: '#FAEDD2',
  inkSoft: '#D9D3BD',
  muted: '#AEBCAE',
  paper: '#012416',
  white: '#0B3525',
  border: '#1F4A38',
  borderStrong: '#2F5F4A',
  borderField: '#7C9A8A',
  saleOrange: '#FF9A61',
  saleTint: '#45250B',
  saleWash: '#33220F',
  storedBlue: '#A6C2FF',
  storedTint: '#17345C',
  soldGrey: '#D9D3BD',
  soldTint: '#1F4A38',
  danger: '#FFA3A8',
  dangerTint: '#4A1D20',
  panel: '#0B4A2F',
  onPanel: '#FAEDD2',
  mutedOnPanel: '#C9D3C4',
  greenOnPanel: '#7ADBA9',
  trackOnPanel: '#012416',
  shade: 'rgba(0, 0, 0, 0.6)',
  logo: '#FAEDD2',
};

/** On and around a photo or the camera, which look the same in light and dark. */
export const photoColors = {
  back: '#1B1F1D',
  text: '#FFFFFF',
  button: '#FFFFFF',
  onButton: '#1B1F1D',
  target: '#7FD1A8',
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
export const statusColorsOf = (c: Colors) =>
  ({
    stored: { fg: c.storedBlue, bg: c.storedTint },
    for_sale: { fg: c.saleOrange, bg: c.saleTint },
    coming_home: { fg: c.green, bg: c.greenTint },
    sold: { fg: c.soldGrey, bg: c.soldTint },
    other: { fg: c.muted, bg: c.soldTint },
  }) as const;

export const statusColors = statusColorsOf(colors);
