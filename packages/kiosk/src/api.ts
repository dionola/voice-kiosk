import type {
  AddLineInput,
  AgentChatInput,
  AgentReply,
  CartView,
  CreateOrderInput,
  Menu,
  OrderCreatedResponse,
  UpdateLineInput,
} from "@kiosk/contracts";

export interface KioskApi {
  getMenu(): Promise<Menu>;
  createSession(): Promise<CartView>;
  addLine(sessionId: string, input: AddLineInput): Promise<CartView>;
  updateLine(sessionId: string, lineId: string, input: UpdateLineInput): Promise<CartView>;
  removeLine(sessionId: string, lineId: string): Promise<CartView>;
  clearCart(sessionId: string): Promise<CartView>;
  createOrder(input: CreateOrderInput): Promise<OrderCreatedResponse>;
  agentChat(input: AgentChatInput): Promise<AgentReply>;
}
