import { useTheme } from '../../contexts/ThemeContext';
import { BRAND } from './palette';

/**
 * Tokens de estilo "vidro roxo só no escuro".
 * - `accent`: cor de realce (roxo no dark, verde no claro).
 * - `card`: estilo de superfície (translúcido+borda roxa no dark; sólido no claro).
 * - `header`: variante mais sutil para cabeçalhos.
 * No claro tudo cai no visual original.
 */
export function useGlass() {
  const { isDarkMode, theme } = useTheme();

  const accent = isDarkMode ? BRAND.glow : theme.primary;

  const card = isDarkMode
    ? {
        backgroundColor: 'rgba(255,255,255,0.07)',
        borderWidth: 1,
        borderColor: 'rgba(168,85,247,0.28)',
      }
    : { backgroundColor: theme.card };

  const header = isDarkMode
    ? { backgroundColor: 'rgba(255,255,255,0.06)' }
    : { backgroundColor: theme.card };

  return { isDarkMode, accent, card, header };
}
