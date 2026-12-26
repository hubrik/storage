// Light and dark. It follows the phone until someone picks one of the two, which is kept on this phone.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors as lightColors, darkColors, type Colors } from '@storage/ui';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, StyleSheet, useColorScheme } from 'react-native';
import { z } from 'zod';

export const THEME_CHOICES = [
  { key: 'auto', label: 'Automatic' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number]['key'];
const choiceSchema = z.enum(['auto', 'light', 'dark']);
const KEY = 'theme';

type Theme = { colors: Colors; choice: ThemeChoice; choose: (choice: ThemeChoice) => void };
const ThemeContext = createContext<Theme>({
  colors: lightColors,
  choice: 'auto',
  choose: () => undefined,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const phone = useColorScheme();
  const [choice, setChoice] = useState<ThemeChoice>('auto');
  const dark = choice === 'auto' ? phone === 'dark' : choice === 'dark';
  const colors: Colors = dark ? darkColors : lightColors;

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((saved) => {
        const known = choiceSchema.safeParse(saved);
        if (known.success) setChoice(known.data);
      })
      .catch(() => undefined);
  }, []);
  // The keyboard and the phone's own messages go along with it.
  useEffect(() => {
    if (Platform.OS !== 'web') Appearance.setColorScheme(choice);
  }, [choice]);
  // Behind the screens, seen at the edges while one slides in.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.paper).catch(() => undefined);
  }, [colors]);

  const theme = useMemo<Theme>(
    () => ({
      colors,
      choice,
      choose: (next) => {
        setChoice(next);
        AsyncStorage.setItem(KEY, next).catch(() => undefined);
      },
    }),
    [colors, choice],
  );
  return (
    <ThemeContext.Provider value={theme}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
export const useColors = () => useTheme().colors;

type Styles = Parameters<typeof StyleSheet.create>[0];

/** A style sheet for each of the two, made the first time it is needed. Use it for styles with a colour. */
export function themedStyles<S extends Styles>(make: (colors: Colors) => S & Styles) {
  const made = new Map<Colors, Readonly<S>>();
  return function useThemedStyles() {
    const colors = useColors();
    const styles = made.get(colors) ?? StyleSheet.create<S>(make(colors));
    made.set(colors, styles);
    return styles;
  };
}
