import { useId } from "react";

/**
 * Flat geometric illustration from Valent-Control/reference/ui/hero.svg
 * with unique useId()-prefixed SVG IDs per instance.
 */
export function ControlHeroArt({ className = "vc-hero-art" }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  const shineId = `vc-shine-${uid}`;
  const gemId = `vc-gem-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      viewBox="0 0 400 230"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <path
          id={shineId}
          d="M0 -12Q1 -1 9 0Q1 1 0 12Q-1 1 -9 0Q-1 -1 0 -12"
          fill="#fffdf2"
        />
        <g id={gemId} stroke="#ae6025" strokeWidth="2.8" strokeLinejoin="round">
          <path fill="#fcb344" d="M-19 -5L-22 -62 -7 -92 17 -69 21 -10 0 2Z" />
          <path d="M-22 -62L-2 -51 17 -69M-2 -51L0 2" fill="none" />
          <path d="M-20 -63L-7 -89 -3 -54Z" stroke="none" fill="#fff6ae" />
          <path d="M-19 -59L-4 -50 -2 -1 -17 -7Z" stroke="none" fill="#ffda54" />
          <path d="M0 -49L15 -64 19 -11 2 -1Z" stroke="none" fill="#f89435" />
        </g>
      </defs>
      <ellipse cx="227" cy="205" rx="157" ry="13" fill="#eab558" opacity=".48" />
      <g stroke="#905e39" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M107 163H317Q302 181 317 201H107Q87 182 107 163" fill="#fff9dc" />
        <path d="M230 173H305M207 188H304" stroke="#e9cfa1" strokeWidth="2" />
        <path d="M323 163H110C85 163 85 201 110 201H323" stroke="#845634" strokeWidth="12" fill="none" />
        <path d="M323 163H110C85 163 85 201 110 201H323" stroke="#f59a4d" strokeWidth="5" fill="none" />
        <path d="M138 161H108C84 161 84 203 108 203H138Z" fill="#ec8844" />
        <path d="M159 180H180V213L170 205 159 213Z" fill="#66c8b3" stroke="#316963" strokeWidth="3" />
        <g transform="rotate(-5 195 151)" stroke="#376c6b">
          <path d="M80 119H248Q274 137 247 155H80Q94 137 80 119" fill="#fffced" />
          <path d="M90 128H159M90 142H182" stroke="#e3d7b6" strokeWidth="2" />
          <path d="M74 119H249C273 119 273 155 249 155H74" fill="none" strokeWidth="11" />
          <path d="M74 119H249C273 119 273 155 249 155H74" fill="none" stroke="#7ed6bc" strokeWidth="5" />
          <path d="M229 118H250C274 118 274 156 250 156H229Z" fill="#58b79f" />
        </g>
      </g>
      <use href={`#${gemId}`} transform="translate(304 193) rotate(24) scale(1.16)" />
      <use href={`#${gemId}`} transform="translate(316 204) rotate(55) scale(.8)" />
      <use href={`#${gemId}`} transform="translate(285 199) rotate(-8) scale(.84)" />
      <g transform="translate(146 16) rotate(-5 50 50)" stroke="#405a6b" strokeWidth="4" strokeLinejoin="round">
        <path fill="#e6f9fa" d="M35 9V35L4 88Q-2 100 13 100H91Q104 100 97 88L66 35V9Z" />
        <path fill="#b9e3eb" stroke="none" d="M52 11H64V36L94 88Q100 98 88 98H66Q79 94 74 85L52 37Z" />
        <path fill="#ffb227" stroke="none" d="M24 61Q37 56 50 62T77 60L93 89Q96 96 87 96H14Q7 96 10 89Z" />
        <path fill="#ffda43" stroke="none" d="M25 60Q40 56 60 65L70 85Q76 96 61 96H14Q7 96 10 89Z" />
        <rect x="28" y="0" width="45" height="13" rx="6" fill="#bde7ef" />
        <path stroke="white" strokeWidth="5" strokeLinecap="round" d="M43 21V36L18 82M36 5H49" />
        <path d="M68 55h6M72 66h9M77 77h10" strokeWidth="3" />
        <g stroke="none" fill="#fff8b6">
          <circle cx="41" cy="70" r="5" />
          <circle cx="57" cy="82" r="3" />
          <circle cx="35" cy="87" r="3" />
        </g>
      </g>
      <g fill="#fff6be" stroke="#d39024" strokeWidth="2.5">
        <circle className="vc-hero-float" cx="176" cy="9" r="5" />
        <circle cx="162" cy="31" r="4" />
        <circle cx="310" cy="61" r="5" />
      </g>
      <use href={`#${shineId}`} x="125" y="51" />
      <use href={`#${shineId}`} x="330" y="126" />
      <use href={`#${shineId}`} x="70" y="88" />
      <use href={`#${shineId}`} x="271" y="19" />
      <use href={`#${shineId}`} x="307" y="151" />
      <g transform="translate(77 191) rotate(17)">
        <use href={`#${gemId}`} transform="scale(.56)" />
        <use href={`#${gemId}`} transform="translate(-12 9) rotate(-57) scale(.45)" />
        <use href={`#${gemId}`} transform="translate(9 11) rotate(39) scale(.4)" />
      </g>
      <g transform="translate(281 67) rotate(24)" stroke="#d58d28" strokeWidth="2.6" fill="none">
        <ellipse rx="39" ry="13" />
        <ellipse rx="39" ry="13" transform="rotate(60)" />
        <ellipse rx="39" ry="13" transform="rotate(-60)" />
        <circle r="5" fill="#dd9224" />
      </g>
    </svg>
  );
}
