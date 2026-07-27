/**
 * TMDB splits a single real subscription across many provider ids. "Netflix",
 * "Netflix basic with Ads" and "Netflix Kids" are three ids for one thing a
 * user thinks of as "I have Netflix". Filtering on raw provider id therefore
 * silently drops titles.
 *
 * Everything here maps a TMDB provider name onto a canonical `groupKey`.
 *
 * Two distinctions are load-bearing and easy to get wrong:
 *
 *   - "Amazon Prime Video" is the subscription; "Amazon Video" is the
 *     rent/buy storefront. Merging them makes the catalog look far larger
 *     than what is actually included with Prime.
 *   - "Apple TV+" is the subscription; "Apple TV" is the rent/buy storefront.
 *
 * "<Service> Amazon Channel" / "<Service> Apple TV Channel" variants ARE folded
 * into their parent service: a title on "Starz Amazon Channel" genuinely is on
 * Starz, just billed through someone else.
 */

export interface ProviderGroup {
  key: string;
  label: string;
  /** Surfaced as a filter chip in the UI. */
  tracked: boolean;
}

export const PROVIDER_GROUPS: ProviderGroup[] = [
  { key: "netflix", label: "Netflix", tracked: true },
  { key: "prime-video", label: "Prime Video", tracked: true },
  { key: "disney-plus", label: "Disney+", tracked: true },
  { key: "max", label: "HBO Max", tracked: true },
  { key: "hulu", label: "Hulu", tracked: true },
  { key: "apple-tv-plus", label: "Apple TV+", tracked: true },
  { key: "paramount-plus", label: "Paramount+", tracked: true },
  { key: "peacock", label: "Peacock", tracked: true },
  { key: "starz", label: "Starz", tracked: true },
  { key: "amc-plus", label: "AMC+", tracked: true },
  { key: "showtime", label: "Showtime", tracked: true },
  { key: "tubi", label: "Tubi", tracked: true },
  { key: "pluto-tv", label: "Pluto TV", tracked: true },
  { key: "roku-channel", label: "The Roku Channel", tracked: true },

  // Rent/buy storefronts — kept separate from any subscription.
  { key: "amazon-video", label: "Amazon Video (rent/buy)", tracked: false },
  { key: "apple-tv", label: "Apple TV (rent/buy)", tracked: false },
];

const TRACKED_KEYS = new Set(
  PROVIDER_GROUPS.filter((g) => g.tracked).map((g) => g.key),
);

/**
 * Ordered, most-specific-first. The first matching rule wins, which is what
 * keeps "Amazon Prime Video" from being captured by the "Amazon Video" rule.
 */
const RULES: Array<{ key: string; match: RegExp }> = [
  // Must precede the generic Amazon/Apple storefront rules. The `+`/`plus`
  // suffix is REQUIRED here — without it these would also swallow the bare
  // "Amazon Video" and "Apple TV" rent/buy storefronts.
  { key: "prime-video", match: /^amazon prime video/ },
  { key: "apple-tv-plus", match: /^apple tv\s*(\+|plus)/ },

  { key: "netflix", match: /^netflix/ },
  { key: "disney-plus", match: /^disney\s*(\+|plus)/ },
  { key: "max", match: /^(hbo\s*)?max/ },
  { key: "hulu", match: /^hulu/ },
  // Requires the +/plus so the linear "Paramount Network" and "AMC" channels
  // are not mistaken for the streaming subscriptions.
  { key: "paramount-plus", match: /^paramount\s*(\+|plus)/ },
  { key: "peacock", match: /^peacock/ },
  { key: "starz", match: /^starz/ },
  { key: "amc-plus", match: /^amc\s*(\+|plus)/ },
  { key: "showtime", match: /^showtime/ },
  { key: "tubi", match: /^tubi/ },
  { key: "pluto-tv", match: /^pluto\s*tv/ },
  { key: "roku-channel", match: /^(the\s+)?roku channel/ },

  // Storefronts last: these only match what the subscription rules did not.
  { key: "amazon-video", match: /^amazon video/ },
  { key: "apple-tv", match: /^apple tv/ },
];

/**
 * Maps a TMDB provider name onto its canonical group key. Unrecognised
 * providers get a slug of their own name, so they are still coherent to filter
 * on — they just are not surfaced as a headline service.
 */
export function groupKeyForProvider(providerName: string): string {
  const normalized = providerName.trim().toLowerCase();
  for (const rule of RULES) {
    if (rule.match.test(normalized)) return rule.key;
  }
  return slugify(normalized);
}

export function isTrackedGroup(groupKey: string): boolean {
  return TRACKED_KEYS.has(groupKey);
}

export function groupLabel(groupKey: string): string {
  return PROVIDER_GROUPS.find((g) => g.key === groupKey)?.label ?? groupKey;
}

function slugify(value: string): string {
  return value
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
