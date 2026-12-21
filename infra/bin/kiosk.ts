#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";

import { KioskStack } from "../lib/kiosk-stack";

const app = new cdk.App();

new KioskStack(app, "KioskStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? "ap-southeast-1",
  },
  description: "Kiosk v2 foundations. Data, API, realtime, agent and web stacks land in later phases.",
});
