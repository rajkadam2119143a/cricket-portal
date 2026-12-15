import { describe, expect, it } from "vitest";
import { strongEtag } from "../server/storage";

describe("strongEtag", () => {
  it("turns the weak ETag Blob returns on reads into the strong form conditional writes accept", () => {
    expect(strongEtag('W/"ff7137c95e8d51a096926b4753cc74bc"')).toBe('"ff7137c95e8d51a096926b4753cc74bc"');
  });
  it("leaves strong and empty ETags alone", () => {
    expect(strongEtag('"abc"')).toBe('"abc"');
    expect(strongEtag("abc")).toBe("abc");
    expect(strongEtag(null)).toBeNull();
    expect(strongEtag("")).toBeNull();
  });
});
