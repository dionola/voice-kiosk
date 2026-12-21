#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";

import { KioskStack } from "../lib/kiosk-stack";

const app = new cdk.App();

new KioskStack(app, process.env.KIOSK_STACK_NAME ?? "KioskStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? "ap-southeast-1",
  },
  description: "Kiosk demo: CloudFront, S3, Lambda (FastAPI), DynamoDB, Bedrock.",
  agentModelId: process.env.AGENT_MODEL_ID,
  authSecret: process.env.AUTH_SECRET,
  orderTokenSecret: process.env.ORDER_TOKEN_SECRET,
});
