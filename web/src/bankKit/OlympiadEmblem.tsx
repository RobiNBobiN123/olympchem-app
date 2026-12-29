import { Trophy } from "lucide-react";
import vsoshLogo from "./logos/vsosh.png";
import vsesibLogo from "./logos/vsesib.png";
import moshLogo from "./logos/mosh.png";

const EMBLEM_SRC: Record<string, string> = {
  vsosh_re: vsoshLogo,
  vsosh_ze: vsoshLogo,
  vsesib_ze: vsesibLogo,
  mosh_ze: moshLogo,
};

export function hasOlympiadEmblem(olympiadKey: string): boolean {
  return Boolean(EMBLEM_SRC[olympiadKey]);
}

export function OlympiadEmblem({ olympiadKey }: { olympiadKey: string }) {
  const src = EMBLEM_SRC[olympiadKey];
  if (!src) {
    return <Trophy size={13} strokeWidth={2.2} />;
  }
  return (
    <img
      src={src}
      alt=""
      className="ohb-source-emblem"
      loading="lazy"
      decoding="async"
    />
  );
}
