import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import { KioskStack } from "../lib/kiosk-stack";

const template = () =>
  Template.fromStack(
    new KioskStack(new App(), "TestStack", {
      env: { account: "123456789012", region: "ap-southeast-1" },
      skipAssets: true,
    }),
  );

describe("KioskStack", () => {
  it("bills nothing while idle: on-demand table, no NAT, no always-on compute", () => {
    const t = template();
    t.hasResourceProperties("AWS::DynamoDB::Table", { BillingMode: "PAY_PER_REQUEST" });
    expect(Object.keys(t.findResources("AWS::EC2::NatGateway"))).toHaveLength(0);
    expect(Object.keys(t.findResources("AWS::RDS::DBCluster"))).toHaveLength(0);
  });

  it("serves the API under /v1 from the same CloudFront origin as the site", () => {
    template().hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: { CacheBehaviors: [{ PathPattern: "/v1/*" }] },
    });
  });

  it("refuses to synthesize without signing secrets", () => {
    expect(
      () =>
        new KioskStack(new App(), "NoSecrets", {
          env: { account: "123456789012", region: "ap-southeast-1" },
        }),
    ).toThrow(/AUTH_SECRET must be set/);
  });
});
