import * as path from "node:path";

import * as cdk from "aws-cdk-lib";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as logs from "aws-cdk-lib/aws-logs";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import type { Construct } from "constructs";

const PAYMENT_SSM_PREFIX = "/kiosk/payments";

export interface KioskStackProps extends cdk.StackProps {
  /** Bedrock model or inference-profile id the ordering agent calls. */
  agentModelId?: string;
  /** Skip the asset directories (unit tests synth without building the web app or the Lambda bundle). */
  skipAssets?: boolean;
  authSecret?: string;
  orderTokenSecret?: string;
}

/**
 * The cheapest real deployment of the serverless track.
 *
 *   browser -> CloudFront -+-> S3            static export of apps/web (the kiosk, POS, board, ...)
 *                          +-> Lambda URL    FastAPI behind Mangum (/v1/*)
 *                                 |-> DynamoDB  single table, on-demand billing
 *                                 `-> Bedrock   Converse tool use (Amazon Nova 2 Lite)
 *
 * Nothing here bills while idle except a few cents of S3 storage. CloudFront serves the site and the
 * API from one origin, so cookies and CORS are not a concern.
 */
/** Refuse to deploy with a guessable signing secret; only unit tests (skipAssets) may omit it. */
function requireSecret(name: string, value: string | undefined, testOnly = false): string {
  if (value && value.length >= 16) return value;
  if (testOnly) return "unit-test-only-not-a-secret";
  throw new Error(`${name} must be set to at least 16 characters, e.g. export ${name}=$(openssl rand -hex 24)`);
}

export class KioskStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: KioskStackProps = {}) {
    super(scope, id, props);
    cdk.Tags.of(this).add("Project", "kiosk");
    cdk.Tags.of(this).add("Environment", this.node.tryGetContext("environment") ?? "demo");

    const modelId = props.agentModelId ?? "global.amazon.nova-2-lite-v1:0";

    const table = new dynamodb.Table(this, "Table", {
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "expiresAt",
      stream: dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    for (const n of [1, 2, 3, 4]) {
      table.addGlobalSecondaryIndex({
        indexName: `GSI${n}`,
        partitionKey: { name: `GSI${n}PK`, type: dynamodb.AttributeType.STRING },
        sortKey: { name: `GSI${n}SK`, type: dynamodb.AttributeType.STRING },
      });
    }

    const api = new lambda.Function(this, "Api", {
      runtime: lambda.Runtime.PYTHON_3_12,
      architecture: lambda.Architecture.ARM_64,
      handler: "kiosk.handlers.api.handler",
      memorySize: 512,
      timeout: cdk.Duration.seconds(29),
      // No reserved concurrency: this account's Lambda quota (10) leaves no room to reserve any.
      logRetention: logs.RetentionDays.ONE_WEEK,
      code: props.skipAssets
        ? lambda.Code.fromInline("def handler(e, c):\n    return {}\n")
        : lambda.Code.fromAsset(path.join(__dirname, "..", "dist", "api")),
      environment: {
        APP_ENV: "prod",
        KIOSK_TABLE_NAME: table.tableName,
        AUTH_REQUIRED: "true",
        SEED_DEMO_STAFF: "true",
        AUTH_SECRET: requireSecret("AUTH_SECRET", props.authSecret, props.skipAssets),
        ORDER_TOKEN_SECRET: requireSecret("ORDER_TOKEN_SECRET", props.orderTokenSecret, props.skipAssets),
        AGENT_PROVIDER: "bedrock",
        AGENT_MODEL_ID: modelId,
        MENU_DATA_PATH: "/var/task/data/menu.json",
        // Payment provider (mock | stripe | paymongo) and its keys live in SSM under this path, so
        // the demo switches provider by writing parameters (no redeploy). See docs/deploy/aws-demo.md.
        PAYMENT_SSM_PREFIX: PAYMENT_SSM_PREFIX,
      },
    });
    table.grantReadWriteData(api);
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          "arn:aws:bedrock:*::foundation-model/amazon.nova-*",
          `arn:aws:bedrock:*:${this.account}:inference-profile/*amazon.nova-*`,
        ],
      }),
    );
    api.addToRolePolicy(
      new iam.PolicyStatement({ actions: ["transcribe:StartStreamTranscription"], resources: ["*"] }),
    );
    api.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ["ssm:GetParametersByPath"],
        resources: [
          `arn:aws:ssm:${this.region}:${this.account}:parameter${PAYMENT_SSM_PREFIX}`,
          `arn:aws:ssm:${this.region}:${this.account}:parameter${PAYMENT_SSM_PREFIX}/*`,
        ],
      }),
    );
    const apiUrl = api.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE });

    const bucket = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const apiOrigin = new origins.FunctionUrlOrigin(apiUrl);
    const noCache = {
      origin: apiOrigin,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
    };
    // The static export writes /kiosk/index.html; S3 itself does not resolve directory URLs.
    const indexRewrite = new cloudfront.Function(this, "IndexRewrite", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        `function handler(event) {
  var r = event.request;
  if (r.uri.endsWith("/")) r.uri += "index.html";
  else if (r.uri.indexOf(".") === -1) r.uri += "/index.html";
  return r;
}`,
      ),
    });
    // Optional custom domain, off by default: -c domain=kiosk.example.com -c certificateArn=<us-east-1 ACM cert>
    // -c hostedZoneId=Z... -c hostedZoneName=example.com
    const domain = this.node.tryGetContext("domain") as string | undefined;
    const certificateArn = this.node.tryGetContext("certificateArn") as string | undefined;
    const hostedZoneId = this.node.tryGetContext("hostedZoneId") as string | undefined;
    const hostedZoneName = this.node.tryGetContext("hostedZoneName") as string | undefined;
    const customDomain = domain && certificateArn;
    const distribution = new cloudfront.Distribution(this, "Cdn", {
      ...(customDomain
        ? { domainNames: [domain], certificate: acm.Certificate.fromCertificateArn(this, "DomainCert", certificateArn) }
        : {}),
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        compress: true,
        functionAssociations: [
          { function: indexRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
        ],
      },
      additionalBehaviors: { "/v1/*": noCache },
      errorResponses: [{ httpStatus: 403, responseHttpStatus: 404, responsePagePath: "/404.html" }],
    });

    if (customDomain && hostedZoneId && hostedZoneName) {
      const zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", { hostedZoneId, zoneName: hostedZoneName });
      const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution));
      new route53.ARecord(this, "AliasA", { zone, recordName: domain, target });
      new route53.AaaaRecord(this, "AliasAaaa", { zone, recordName: domain, target });
      new cdk.CfnOutput(this, "CustomUrl", { value: `https://${domain}` });
    }

    if (!props.skipAssets) {
      new s3deploy.BucketDeployment(this, "SiteFiles", {
        sources: [s3deploy.Source.asset(path.join(__dirname, "..", "..", "apps", "web", "out"))],
        destinationBucket: bucket,
        distribution,
        distributionPaths: ["/*"],
      });
    }

    new cdk.CfnOutput(this, "SiteUrl", { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, "TableName", { value: table.tableName });
    new cdk.CfnOutput(this, "ApiFunction", { value: api.functionName });
  }
}
