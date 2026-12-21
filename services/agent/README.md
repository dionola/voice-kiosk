# Agent runtime

Phase 4 lands the Strands agent here: `app.py`, a Dockerfile for AgentCore Runtime, the MCP client for
AgentCore Gateway, and the AgentCore Memory session manager.

The agent does not own the cart. It calls the same domain services as the REST API through Gateway
tools; prices and mutations are validated server-side. See `PLAN.md` §7.
