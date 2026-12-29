import type { ContactType, LeadStage } from './constants';

export type Contact = {
  id: string;
  name: string;
  type: ContactType;
  email: string;
  phone: string;
  city: string;
  country: string;
  creditLimit: number;
  marketing: 'yes' | 'no';
  /** WhatsApp offers need their own consent (Meta's rule); off unless the customer agreed. */
  waMarketing?: 'yes' | 'no';
  /** An agency that also sells to us: usable as a supplier, with both balances. */
  alsoSupplier?: boolean;
  /** Days we have to pay this supplier's bills (empty: the default in Settings). */
  paymentDays?: number | null;
  tags?: string[];
  portalAccess: 'yes' | 'no';
  notes: string;
  createdAt?: string;
};

export type Lead = {
  id: string;
  requestId?: string;
  bookingId?: string;
  bookingRef?: string;
  title: string;
  contactId: string;
  contactName?: string;
  stage: LeadStage;
  destination: string;
  travelDate: string;
  pax: number;
  budget: number;
  notes: string;
  createdAt?: string;
  /** A date to get back to the customer, with what about. */
  followUpDate?: string; followUpNote?: string;
  /** OPP-0042, on opportunities created from version 10.4 on. */
  ref?: string;
  /** A visa request this opportunity follows (11.1.1). */
  visaRequestId?: string; visaRef?: string;
  /** Where it came from: Website, a partner, WhatsApp, or empty when typed in. */
  source?: string;
  enquiry?: {
    requestId: string; source: string; channel: string; formType: string; subject?: string; message?: string;
    page?: { type: string; name: string; id: string; url: string; price: number; currency: string };
    packageId?: string; packageName?: string; departureDate?: string; returnDate?: string; nights?: number; adults?: number; children?: number;
    departureCity?: string; roomType?: string; rooms?: number; notes?: string; submittedAt?: string; utm?: string; budgetEstimated?: boolean; alsoVia?: string[];
  };
};

export type Activity = { id: string; by: string; text: string; at: string };

export type Company = {
  name: string;
  address: string;
  phone: string;
  email: string;
  financialNo: string;
  vatNo: string;
  commercialReg: string;
};

export type StaffUser = { id: string; name: string; email: string; role: 'admin' | 'staff'; active: boolean; lastLogin?: string; twoStep?: boolean; roleId?: string };

import type { BookingStatus, ServiceType, TripType, ContactType as CT } from './constants';

export type BookingLine = { id: string; type: ServiceType; desc: string; date: string; dateTo: string; supplierId: string; cost: number; markup: number; markupType?: 'percent' | 'amount'; poId?: string;
  /** Set when the service came from the catalogue: its product and, if the product fixes one, its VAT rate. */
  productId?: string; vat?: number;
  /** The product sets its own markup, so changing the customer's channel doesn't reset it. */
  fixedMarkup?: boolean;
  /** Free-cancellation deadline and supplier payment date (from a contract, editable). */
  cancelBy?: string; payBy?: string;
  /** The agency's commission on this line, % of its selling price, earned when the invoice is paid. */
  commissionPct?: number;
  /** The contract that priced the line: its net in USD (cost) and in its currency; the line's own cost may differ. */
  contract?: { id: string; ref: string; version: number; lineId: string; name: string; currency: string; amount: number; fxRate: number; cost: number; breakdown: string };
  /** Set when the service came from the Rates desk: its provider and reservation. Kept by the server, never edited in the form. */
  api?: { provider: string; status: 'quoted' | 'held' | 'confirmed' | 'cancelled'; providerRef?: string; reference?: string; timeLimit?: string; deadline?: string; note?: string; fee?: number; currency?: string; amount?: number } };
export type BookingDoc = {
  /** Uploaded by a customer or supplier in the portal, not by your staff. */
  fromPortal?: boolean; id: string; kind: string; traveller: string; name: string; size: number; type: string; at: string; by: string; shared: 'yes' | 'no' };
export type Booking = {
  id: string;
  ref: string;
  contactId: string;
  contactName?: string;
  contactType?: CT;
  tripType: TripType;
  bookingDate: string;
  origin: string;
  destination: string;
  destinationName: string;
  departDate: string;
  returnDate: string;
  travellers: string;
  status: BookingStatus;
  lines: BookingLine[];
  tripNotes: string;
  notes: string;
  docs: BookingDoc[];
  leadId?: string;
  leadTitle?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  purchases?: { id: string; ref: string; status: string }[];
  createdAt?: string;
};
export type Option = { id: string; name: string };

import type { InvoiceStatus, PurchaseStatus, ExpenseStatus } from './constants';

export type TaxLine = { id: string; type: ServiceType; desc: string; amount: number; vat: number };
/** A payment; method 'credit' is a credit note applied to the document (creditId says which). Cancelled ones stay listed. */
export type Payment = { id: string; ref: string; date: string; amount: number; method: string; accountId: string; by: string; creditId?: string; reconId?: string; cancelled?: { at: string; by: string; reason: string } };
export type Invoice = {
  id: string; number: string | null; contactId: string; contactName?: string; bookingId?: string; bookingRef?: string;
  date: string; dueDate: string; status: InvoiceStatus; lines: TaxLine[]; payments: Payment[]; notes: string; createdAt?: string;
  /** Invoice currency and its rate (units per 1 USD, fixed on the invoice). The books stay in USD. */
  currency: string; rate: number;
  /** Credit notes on this invoice: how much was credited, and how much is still owed to the customer (not refunded or applied). */
  creditSummary?: { credited: number; owed: number; refunded: number };
};
export type CreditNote = {
  id: string; number: string; side: 'customer' | 'supplier'; docId: string; docRef: string; partnerId: string; partnerName?: string;
  date: string; currency: string; rate: number; lines: TaxLine[]; reason: string; theirRef: string;
  total: number; allocated: number; refunded: number; available: number;
  allocations: { docId: string; ref: string; amount: number; date: string }[];
  refunds: Payment[]; createdBy: string; createdAt?: string;
};
export type Purchase = {
  id: string; ref: string; supplierId: string; supplierName?: string; bookingId?: string; bookingRef?: string; orderDate: string;
  billRef: string; billDate: string; /** When the bill is to be paid (from the supplier's terms, editable). */ dueDate?: string; status: PurchaseStatus; lines: TaxLine[]; payments: Payment[]; notes: string; docs: BookingDoc[]; createdAt?: string;
  /** From the supplier portal: their acknowledgement, the conversation, and a bill they uploaded for you to check. */
  supplierAck?: { ref: string; at: string; by: string };
  thread: ThreadMsg[];
  supplierBill?: { ref: string; date: string; amount: number; docId: string; at: string; by: string };
};
export type ThreadMsg = { at: string; by: string; side: 'customer' | 'staff' | 'system'; text: string };
export type Expense = {
  id: string; ref: string; date: string; description: string; categoryId: string; amount: number; vat: number; paidFrom: string;
  supplierId: string; supplierName?: string; reference: string; status: ExpenseStatus; notes: string; docs: BookingDoc[]; createdAt?: string;
};

import type { RequestStatus } from './constants';

export type ReqMessage = { at: string; by: string; side: 'customer' | 'staff' | 'system'; text: string };
export type Request = {
  id: string; ref: string; contactId: string; contactName?: string; createdById: string; createdBy: string; type: ServiceType; title: string;
  destination: string; dateFrom: string; dateTo: string; adults: number; children: number; budget: number; travellers: string; details: string;
  status: RequestStatus; quote: { amount: number; validUntil: string; notes: string; sentAt: string } | null; approvalBy?: string;
  bookingId?: string; bookingRef?: string; leadId?: string; messages: ReqMessage[]; docs: BookingDoc[]; createdAt: string;
};
export type PortalAccountUser = { id: string; contactId: string; name: string; email: string; roleId: string; supplierRoleId?: string; active: boolean; invited: boolean; lastLogin?: string };
