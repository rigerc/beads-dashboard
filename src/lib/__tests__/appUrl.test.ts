import { describe, expect, it } from "vitest";

import { formatAppLocation, parseAppLocation } from "../appUrl";

describe("app location", () => {
  it("reads an empty address as the dashboard", () => {
    expect(parseAppLocation("")).toMatchObject({ view: "dashboard", project: null, issue: null, layout: null });
    expect(formatAppLocation(parseAppLocation(""))).toBe("");
  });

  it("round-trips a filtered list with an open issue", () => {
    const search =
      "?view=issues&project=alpha&status=ready&q=web+socket&label=ui&label=a%2Cb&type=bug&sort=due&layout=kanban&issue=A-1";
    const location = parseAppLocation(search);

    expect(location).toEqual({
      view: "issues",
      project: "alpha",
      filters: { status: "ready", search: "web socket", labels: ["ui", "a,b"], types: ["bug"], sort: "due" },
      layout: "kanban",
      issue: { project: "alpha", id: "A-1" },
    });
    expect(formatAppLocation(location)).toBe(search);
  });

  it("names the project of an issue opened outside its own list", () => {
    const location = parseAppLocation("?issue=A-1&issueProject=alpha");
    expect(location.issue).toEqual({ project: "alpha", id: "A-1" });
    expect(formatAppLocation(location)).toBe("?issue=A-1&issueProject=alpha");
  });

  it("ignores unknown values and keeps parameters it does not own", () => {
    const location = parseAppLocation("?id=story&view=issues&status=nope&sort=nope&layout=nope");
    expect(location.filters).toMatchObject({ status: "all", sort: "default" });
    expect(formatAppLocation(location, "?id=story&status=nope")).toBe("?id=story&view=issues");
  });
});
