import { ThinkingOrb } from 'thinking-orbs';

// thinking-orbs (Libraries.dev, MIT): monochrome, follows the html.dark class, static under reduced motion.
export function LoadingIndicator({ size = 64 }: { size?: 20 | 64 }) {
  return <ThinkingOrb state="working" size={size} />;
}
