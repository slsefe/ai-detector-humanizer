import { Newsreader, Public_Sans } from "next/font/google";

// The approved type system: Public Sans carries the body and every control,
// Newsreader carries headings. Self-hosted at build time; the variables are
// consumed by app/globals.css and applied on components/site/SiteChrome.tsx's
// frame, which wraps the whole page body.
export const sans = Public_Sans({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sans-body",
});

export const serif = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-serif-head",
});
