import * as cdk from "aws-cdk-lib";
import type { Construct } from "constructs";

/**
 * Phase 0 placeholder. The real stacks are split by bounded context in phase 1+:
 * Data, API, Realtime, Agent, Web, Observability.
 */
export class KioskStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);
    cdk.Tags.of(this).add("Project", "kiosk");
    cdk.Tags.of(this).add("Environment", this.node.tryGetContext("environment") ?? "dev");
  }
}
