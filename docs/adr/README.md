# Architecture Decision Records

An ADR is written when a decision is expensive to reverse, surprising to a reviewer, or likely to be
asked about in an interview. Keep it short: context, decision, alternatives, consequences.

| ADR | Title | Phase |
|---|---|---|
| 0001 | One modular API Lambda, not one Lambda per endpoint | 1 |
| 0002 | DynamoDB single-table design and access patterns | 1 |
| 0003 | Split fulfilment status from payment status | 1 |
| 0004 | Integer centavos and the PH senior/PWD VAT formula | 1 |
| 0005 | AppSync Events over API Gateway WebSocket | 2 |
| 0006 | Static Next.js export on Amplify Hosting | 2 |
| 0007 | Cognito groups + public-surface rate limits | 2 |
| 0008 | PayMongo QR Ph payment flow | 3 |
| 0009 | Receipts, discounts and X/Z readings | 3 |
| 0010 | AgentCore Runtime + Gateway + Memory | 4 |
| 0011 | Agent tool contract and prompt guardrails | 4 |
| 0012 | Eval methodology and CI gates | 4 |
| 0013 | TTS provider: Polly has no Filipino voice | 5 |
| 0014 | Transcribe language and vocabulary strategy | 5 |
| 0015 | SMS provider for PH numbers | 6 |
| 0016 | Offline POS queue and conflict handling | 6 |

Use [`0000-template.md`](./0000-template.md).
