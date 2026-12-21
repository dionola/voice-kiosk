import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import { KioskStack } from "../lib/kiosk-stack";

describe("KioskStack", () => {
  it("synthesizes with no resources before phase 1", () => {
    const app = new App();
    const stack = new KioskStack(app, "TestStack", {
      env: { account: "123456789012", region: "ap-southeast-1" },
    });
    const template = Template.fromStack(stack).toJSON();
    expect(Object.keys(template.Resources ?? {})).toHaveLength(0);
  });
});
