# Architecture

> Status: phase 0. The diagram is the target; each phase links the code that makes a box real.

```mermaid
flowchart LR
  subgraph Clients
    K[Kiosk /kiosk]
    P[Phone /order]
    POS[POS /pos]
    KDS[Kitchen /kitchen]
    B[Board /board]
    A[Admin /admin]
  end

  H[Amplify Hosting<br/>Next.js static export]

  subgraph Edge
    WAF[AWS WAF + usage plans]
    REST[API Gateway REST]
    EV[AppSync Events]
  end

  subgraph Compute
    API[Lambda api<br/>FastAPI + Mangum]
    PAY[Lambda payments<br/>PayMongo webhook]
    STR[Lambda order_stream]
    PUB[Lambda event_publisher]
    SMS[Lambda sms_sender]
    TOOLS[Lambda agent_tools]
  end

  subgraph AI
    RT[AgentCore Runtime<br/>Strands + Claude]
    MEM[AgentCore Memory]
    GW[AgentCore Gateway<br/>MCP]
    TR[Transcribe streaming]
    TTS[TTS providers<br/>Polly / Google]
  end

  DDB[(DynamoDB single table<br/>+ Streams)]
  EB[EventBridge bus]
  COG[Cognito]
  S3[S3 assets / audio / receipts]

  K & P & POS & KDS & B --> H
  H --> WAF --> REST
  H -. WSS .-> EV
  REST --> API
  REST --> PAY
  REST --> TR
  REST --> TTS
  POS & KDS & A --> COG
  API --> DDB
  API --> S3
  DDB --> STR --> EB
  EB --> PUB --> EV
  EB --> SMS
  API -. chat .-> RT
  RT --> MEM
  RT --> GW --> TOOLS --> DDB
  SMS --> SEM[Semaphore / AWS End User Messaging]
  PAY --> PM[PayMongo]
```

## The three rules

1. **The browser never decides money.** Prices, discounts, VAT and totals come from the server.
2. **Every record carries a branch.** Keys, events, receipts, reports and auth claims are branch-scoped.
3. **The agent is outside the request path.** It calls the same domain services through MCP tools; it
   cannot bypass the state machine or pricing.

## Request flows

### Touch order

1. `GET /v1/menu` returns the published branch menu.
2. Cart lines are added to a server-owned cart bound to a session.
3. `POST /v1/orders` validates the cart against the catalog, prices it, allocates an order number and
   writes the order with an idempotency key.
4. The DynamoDB stream emits the change; `order_stream` publishes `order.placed` to EventBridge.
5. `event_publisher` fans out to AppSync Events; POS, KDS and the board update.

### Agent turn

1. `POST /v1/chat` (or a voice transcript) invokes AgentCore Runtime.
2. Strands calls Claude on Bedrock with a cached system prompt and the MCP tool list.
3. Tool calls go through AgentCore Gateway to `agent_tools`, which validates the session and calls the
   same `CartService`/`OrderService` as the REST API.
4. The cart lives in DynamoDB; AgentCore Memory stores conversation only.
5. Every mutation returns fresh server-priced cart state.

### Payment

1. The POS records a counter tender, or the kiosk/phone creates a PayMongo QR Ph intent.
2. PayMongo calls the webhook; the handler verifies the signature, dedupes the event id, checks the
   amount/currency, and marks the order paid once.
3. `order.paid` flows through EventBridge to the board and SMS consumer.

## Data

One DynamoDB table with branch-scoped keys and four GSIs. The access-pattern table lives in
`PLAN.md` §5 and will be implemented in phase 1.

## Where the decisions live

- ADR index: [`adr/README.md`](./adr/README.md)
- v1 audit and risks: [`audit-v1.md`](./audit-v1.md)
- Phase plan and acceptance criteria: [`../PLAN.md`](../PLAN.md)
