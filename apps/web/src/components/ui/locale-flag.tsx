import { Globe } from "lucide-react";
import {
  AR,
  BG,
  BR,
  CN,
  CZ,
  DE,
  DK,
  ES,
  FI,
  FR,
  GB,
  GR,
  HR,
  HU,
  ID,
  IL,
  IN,
  IT,
  JP,
  KR,
  NL,
  NO,
  PH,
  PL,
  PT,
  RO,
  RU,
  SA,
  SE,
  TH,
  TR,
  TW,
  UA,
  VN,
} from "country-flag-icons/react/3x2";
import { localeInfo } from "@/i18n/routing";
import { cn } from "@/lib/utils";

const FLAGS = {
  AR,
  BG,
  BR,
  CN,
  CZ,
  DE,
  DK,
  ES,
  FI,
  FR,
  GB,
  GR,
  HR,
  HU,
  ID,
  IL,
  IN,
  IT,
  JP,
  KR,
  NL,
  NO,
  PH,
  PL,
  PT,
  RO,
  RU,
  SA,
  SE,
  TH,
  TR,
  TW,
  UA,
  VN,
} as const;

type Props = { locale: string; className?: string };

/** Flag of a locale, with a globe when the country has no flag. Decorative: the name is always shown next to it. */
export function LocaleFlag({ locale, className }: Props) {
  const { country } = localeInfo(locale);
  const Flag = FLAGS[country as keyof typeof FLAGS];
  const shared = "inline-block h-4 w-6 shrink-0 rounded-[3px]";

  if (!Flag) {
    return <Globe className={cn(shared, "p-0.5 text-current", className)} aria-hidden="true" />;
  }
  return <Flag className={cn(shared, "object-cover", className)} aria-hidden="true" />;
}
