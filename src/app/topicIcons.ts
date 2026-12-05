import {
  BookHeart,
  BookOpen,
  Briefcase,
  Clapperboard,
  Dumbbell,
  Gamepad2,
  GraduationCap,
  HandHeart,
  Hash,
  Heart,
  HeartPulse,
  House,
  Laptop,
  Music,
  Palette,
  Plane,
  Shirt,
  Smile,
  Sparkles,
  Sprout,
  Trophy,
  Utensils,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

/**
 * One icon per topic (SP-UX-003), shared by the composer's topic sheet and
 * Discover. Keys are the 22 tx-0.2 interest ids (content-taxonomy.v0.2.json
 * `interests`) without their "int." prefix, which are also the 17 legacy
 * social.topics slugs where one exists.
 */
const ICONS: Record<string, LucideIcon> = {
  food: Utensils,
  money: Wallet,
  tech: Laptop,
  learning: GraduationCap,
  music: Music,
  film: Clapperboard,
  comedy: Smile,
  gaming: Gamepad2,
  art: Palette,
  style: Shirt,
  books: BookOpen,
  fitness: Dumbbell,
  sports: Trophy,
  wellness: HeartPulse,
  faith: Sparkles,
  travel: Plane,
  family: House,
  relationships: Heart,
  career: Briefcase,
  growth: Sprout,
  community: HandHeart,
  stories: BookHeart,
}

/** The icon for a topic, by interest id ("int.food") or legacy slug ("food"); Hash for anything else. */
export function topicIcon(idOrSlug: string): LucideIcon {
  const key = idOrSlug.trim().toLowerCase().replace(/^int\./, '')
  return ICONS[key] ?? Hash
}
