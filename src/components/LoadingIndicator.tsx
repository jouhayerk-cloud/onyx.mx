import { ThinkingOrb } from 'thinking-orbs';
import { tr } from '../lib/i18n';

// thinking-orbs (Libraries.dev, MIT): monochrome, follows data-theme on html, static under reduced motion.
export function LoadingIndicator({ size = 64 }: { size?: 20 | 64 }) {
  return <ThinkingOrb state="working" size={size} aria-label={tr('Loading')} />;
}
