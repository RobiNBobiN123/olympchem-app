import {
  Atom,
  BookOpen,
  Box,
  ChartSpline,
  Dna,
  FlaskConical,
  Hexagon,
} from "lucide-react";

interface SectionIconProps {
  sectionId: string;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function SectionIcon({
  sectionId,
  size = 24,
  strokeWidth = 1.9,
  className,
}: SectionIconProps) {
  switch (sectionId) {
    case "general":
      return <FlaskConical size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case "inorganic":
      return <Box size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case "physical":
      return <Atom size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case "organic":
      return <Hexagon size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case "analytical":
      return <ChartSpline size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    case "biochem_polymers":
      return <Dna size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
    default:
      return <BookOpen size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />;
  }
}
