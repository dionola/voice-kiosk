/** Shared wire types. The Python API and the Drizzle API both return these. */

export type Currency = "PHP";

export interface Option {
  id: string;
  name: string;
  priceDelta: number;
  /** Small photo of the drink, side or variant; the UI falls back to an icon when absent. */
  image?: string | null;
}

export interface OptionGroup {
  id: string;
  name: string;
  kind: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  defaultOptionId: string | null;
  options: Option[];
}

export interface OptionInput {
  id?: string;
  name: string;
  priceDelta: number;
  image?: string | null;
}

export interface OptionGroupPatch {
  name?: string;
  required?: boolean;
  minSelect?: number;
  maxSelect?: number;
  defaultOptionId?: string | null;
  options?: OptionInput[];
}

export interface Category {
  id: string;
  name: string;
  image: string | null;
  sequence: number;
}

export interface AvailabilitySchedule {
  days: number[];
  startMinute: number;
  endMinute: number;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: number;
  image: string | null;
  available: boolean;
  sequence: number;
  optionGroupIds: string[];
  aliases: string[];
  station: string;
  discountEligible: boolean;
  schedule?: AvailabilitySchedule | null;
}

export interface MenuItemPatch {
  name?: string;
  description?: string | null;
  price?: number;
  image?: string | null;
  available?: boolean;
  archived?: boolean;
  optionGroupIds?: string[];
  schedule?: AvailabilitySchedule | null;
}

export interface MenuItemCreateInput {
  categoryId: string;
  name: string;
  price: number;
  description?: string | null;
  image?: string | null;
  available?: boolean;
  sequence?: number;
  optionGroupIds?: string[];
  schedule?: AvailabilitySchedule | null;
}

export interface MenuItemUpdateResult extends MenuItemPatch {
  id: string;
}

export interface Menu {
  version: string;
  currency: Currency;
  categories: Category[];
  optionGroups: Record<string, OptionGroup>;
  items: MenuItem[];
}

export interface PricedLine {
  lineId: string;
  itemId: string;
  name: string;
  image: string | null;
  quantity: number;
  optionIds: string[];
  optionNames: string[];
  notes: string | null;
  unitPrice: number;
  lineTotal: number;
  discountEligible: boolean;
  station: string;
}

export interface PriceBreakdown {
  currency: Currency;
  subtotal: number;
  vatableSale: number;
  vatExemptSale: number;
  zeroRatedSale: number;
  vatAmount: number;
  discount: number;
  total: number;
  lines: PricedLine[];
}

export interface SessionResponse {
  sessionId: string;
  branchId: string;
  expiresAt: string;
}

export interface CartView {
  sessionId: string;
  branchId: string;
  version: number;
  expiresAt: string;
  pricing: PriceBreakdown;
}

export type OrderStatus = "placed" | "preparing" | "ready" | "served" | "completed" | "cancelled";
export type PaymentStatus = "unpaid" | "paid" | "refunded" | "voided";
export type OrderType = "dine-in" | "take-out";
export type OrderSource = "kiosk" | "phone" | "pos" | "agent";
export type OrderEvent =
  | "start_preparing"
  | "mark_ready"
  | "mark_served"
  | "complete"
  | "cancel"
  | "pay"
  | "refund"
  | "void";
export type Role = "cashier" | "kitchen" | "manager" | "system";

export type DiscountType = "senior" | "pwd";
export type PaymentMethod = "cash" | "gcash" | "maya" | "other";

export interface DiscountGrant {
  type: DiscountType;
  idNumber: string;
  name: string;
  covers: number;
  diners: number;
}

export interface PaymentTender {
  method: PaymentMethod;
  amount: number;
  tendered?: number | null;
  reference?: string | null;
}

export interface QrPayment {
  intentId: string;
  provider: "fake" | "paymongo" | "stripe";
  amount: number;
  qrImageUrl: string;
  expiresAt: string;
  /** Hosted checkout page (Stripe or PayMongo); null for the demo QR. */
  checkoutUrl?: string | null;
}

export interface NotificationView {
  id: string;
  channel: "sms";
  toMasked: string;
  status: "sent" | "skipped";
  provider: string;
  message: string;
  sentAt: string;
}

export interface PaymentView {
  id: string;
  method: PaymentMethod;
  amount: number;
  tendered: number;
  change: number;
  reference: string | null;
  createdAt: string;
}

export interface OrderView {
  orderId: string;
  orderNumber: number;
  orderNumberDisplay: string;
  branchId: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  orderType: OrderType;
  source: OrderSource;
  tableId: string | null;
  businessDate: string;
  pricing: PriceBreakdown;
  discount: DiscountGrant | null;
  payments: PaymentView[];
  notifications: NotificationView[];
  customerPhoneMasked: string | null;
  smsConsent: boolean;
  payLaterAllowed: boolean;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface OrderCreatedResponse {
  order: OrderView;
  token: string;
  tokenExpiresAt: string;
}

export const DEMO_BUSINESS = {
  name: "Jollibee (Demo)",
  tin: "000-000-000-000",
  address: "Demo branch · Philippines",
} as const;

export interface PaymentTotal {
  method: string;
  amount: number;
}

export interface ItemTotal {
  itemId: string;
  name: string;
  quantity: number;
  total: number;
}

export interface AuditEntry {
  id: string;
  orderId: string;
  orderNumberDisplay: string | null;
  event: string;
  actorId: string;
  actorRole: string;
  fromStatus: string | null;
  toStatus: string | null;
  reason: string | null;
  occurredAt: string;
}

export type StaffRole = "cashier" | "kitchen" | "manager";

export interface StaffSession {
  staffId: string;
  email: string;
  role: StaffRole;
  branchId: string;
}

export interface StaffMember {
  staffId: string;
  email: string;
  role: StaffRole;
  branchId: string;
}

export interface StaffCreateInput {
  email: string;
  password: string;
  role: StaffRole;
}

export interface StaffUpdateInput {
  role?: StaffRole;
  password?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export type ShiftStatus = "open" | "closed";

export interface Shift {
  id: string;
  branchId: string;
  openedAt: string;
  openedBy: string;
  openingFloat: number;
  closedAt: string | null;
  closedBy: string | null;
  countedCash: number | null;
  expectedCash: number | null;
  variance: number | null;
  status: ShiftStatus;
}

export interface ShiftSummary {
  shift: Shift;
  orderCount: number;
  grossSales: number;
  cashSales: number;
  digitalSales: number;
}

export interface OpenShiftInput {
  openingFloat: number;
  openedBy: string;
}

export interface CloseShiftInput {
  countedCash: number;
  closedBy: string;
}

export interface AgentChatInput {
  sessionId: string;
  message: string;
  confirm?: boolean;
  preview?: boolean;
  orderId?: string | null;
}

export interface AgentPreviewItem {
  action: "add" | "remove" | "change";
  itemId: string;
  name: string;
  quantity: number;
  notes: string | null;
  /** Human-readable modifiers, e.g. "Spicy Chickenjoy", "Regular Fries". */
  options?: string[];
}

export interface AgentReply {
  message: string;
  cart: CartView;
  mutations: string[];
  clarification: MenuItem[];
  needsConfirmation: boolean;
  order: OrderView | null;
  orderToken: string | null;
  preview?: AgentPreviewItem[];
}

export interface DailyReport {
  businessDate: string;
  orderCount: number;
  cancelledCount: number;
  grossSales: number;
  discounts: number;
  vat: number;
  total: number;
  refunds: number;
  payments: PaymentTotal[];
  items: ItemTotal[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details: unknown;
    requestId: string;
  };
}

export interface AddLineInput {
  itemId: string;
  quantity: number;
  optionIds?: string[];
  notes?: string | null;
}

export interface UpdateLineInput {
  quantity?: number;
  optionIds?: string[];
  notes?: string | null;
}

export interface CreateOrderInput {
  sessionId: string;
  orderType: OrderType;
  source?: OrderSource;
  tableId?: string | null;
  discount?: DiscountGrant | null;
  customerPhone?: string | null;
  smsConsent?: boolean;
}

export interface BoardOrder {
  orderId: string;
  orderNumber: number;
  orderNumberDisplay: string;
  status: "preparing" | "ready";
  updatedAt: string;
}
