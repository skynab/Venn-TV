import { describe, expect, it } from "vitest";

import { groupKeyForProvider, isTrackedGroup } from "./provider-groups";

describe("groupKeyForProvider", () => {
  it("folds Netflix aliases into one subscription", () => {
    expect(groupKeyForProvider("Netflix")).toBe("netflix");
    expect(groupKeyForProvider("Netflix basic with Ads")).toBe("netflix");
    expect(groupKeyForProvider("Netflix Kids")).toBe("netflix");
  });

  // The distinction the whole file exists for: conflating these two makes the
  // catalog look far bigger than what Prime actually includes.
  it("keeps Prime Video separate from the Amazon rent/buy store", () => {
    expect(groupKeyForProvider("Amazon Prime Video")).toBe("prime-video");
    expect(groupKeyForProvider("Amazon Prime Video with Ads")).toBe(
      "prime-video",
    );
    expect(groupKeyForProvider("Amazon Video")).toBe("amazon-video");
  });

  it("keeps Apple TV+ separate from the Apple TV rent/buy store", () => {
    expect(groupKeyForProvider("Apple TV+")).toBe("apple-tv-plus");
    expect(groupKeyForProvider("Apple TV Plus")).toBe("apple-tv-plus");
    expect(groupKeyForProvider("Apple TV")).toBe("apple-tv");
  });

  it("folds reseller channels into their parent service", () => {
    expect(groupKeyForProvider("Starz Amazon Channel")).toBe("starz");
    expect(groupKeyForProvider("Max Amazon Channel")).toBe("max");
    expect(groupKeyForProvider("Paramount+ Amazon Channel")).toBe(
      "paramount-plus",
    );
    expect(groupKeyForProvider("Apple TV+ Amazon Channel")).toBe(
      "apple-tv-plus",
    );
  });

  it("survives the HBO Max rename in both directions", () => {
    expect(groupKeyForProvider("Max")).toBe("max");
    expect(groupKeyForProvider("HBO Max")).toBe("max");
  });

  it("does not mistake linear networks for streaming subscriptions", () => {
    expect(groupKeyForProvider("Paramount Network")).not.toBe(
      "paramount-plus",
    );
    expect(groupKeyForProvider("AMC")).not.toBe("amc-plus");
    expect(groupKeyForProvider("Paramount Plus")).toBe("paramount-plus");
    expect(groupKeyForProvider("AMC+")).toBe("amc-plus");
  });

  it("folds Peacock tiers together", () => {
    expect(groupKeyForProvider("Peacock Premium")).toBe("peacock");
    expect(groupKeyForProvider("Peacock Premium Plus")).toBe("peacock");
  });

  it("slugifies unknown providers rather than dropping them", () => {
    expect(groupKeyForProvider("Some New Service")).toBe("some-new-service");
    expect(isTrackedGroup("some-new-service")).toBe(false);
  });

  it("marks headline services as tracked", () => {
    expect(isTrackedGroup("netflix")).toBe(true);
    expect(isTrackedGroup("max")).toBe(true);
    // Rent/buy storefronts are known but not surfaced as filter chips.
    expect(isTrackedGroup("amazon-video")).toBe(false);
  });
});
