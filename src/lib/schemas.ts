import { z } from 'zod';

const text = z.string().trim().default('');

export const contactSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.'),
  type: z.enum(['customer', 'agency', 'corporate', 'supplier']),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Enter a valid email address.')]).default(''),
  phone: text,
  city: text,
  country: text,
  creditLimit: z.coerce.number().min(0, 'The credit limit can’t be negative.').default(0),
  marketing: z.enum(['yes', 'no']).default('yes'),
  waMarketing: z.enum(['yes', 'no']).default('no'),
  alsoSupplier: z.boolean().default(false),
  paymentDays: z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().int('Use whole days.').min(0, 'Use 0 or more days.').max(365, 'Up to 365 days.').nullable()).default(null),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).default([]).transform((t) => [...new Set(t.map((x) => x.replace(/\s+/g, ' ')))]),
  portalAccess: z.enum(['yes', 'no']).default('no'),
  notes: text,
});

export const quickContactSchema = contactSchema.pick({ name: true, type: true, email: true, phone: true, city: true }).extend({
  country: text.default('Lebanon'),
});

export const leadSchema = z.object({
  title: z.string().trim().min(1, 'Give the opportunity a title.'),
  contactId: z.string().min(1, 'Choose or create a customer.'),
  stage: z.enum(['new', 'qualified', 'quoted', 'won', 'lost']).default('new'),
  destination: text,
  travelDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.')]).default(''),
  pax: z.coerce.number().int().min(0).default(1),
  budget: z.coerce.number().min(0, 'The budget can’t be negative.').default(0),
  notes: text,
  followUpDate: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.')]).default(''),
  followUpNote: z.string().trim().max(300).default(''),
});

export const companySchema = z.object({
  name: z.string().trim().min(1, 'Enter the company name.'),
  address: text,
  phone: text,
  email: z.union([z.literal(''), z.string().trim().email('Enter a valid email address.')]).default(''),
  financialNo: text,
  vatNo: text,
  commercialReg: text,
});

export const newUserSchema = z.object({
  name: z.string().trim().min(1, 'Enter the person’s name.'),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  role: z.enum(['admin', 'staff']),
  roleId: z.string().max(60).default('staff-full'),
  password: z.string().min(10, 'Use a temporary password of at least 10 characters.'),
});

/* ---------- Bookings ---------- */
const dateOrEmpty = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.')]).default('');
const code = z.string().trim().toUpperCase().max(3, 'Airport codes have 3 letters.').default('');

export const bookingLineSchema = z.object({
  id: z.string().min(1).max(60),
  type: z.enum(['flight', 'hotel', 'transfer', 'visa', 'package', 'insurance', 'other']),
  desc: z.string().trim().max(500).default(''),
  date: dateOrEmpty,
  dateTo: dateOrEmpty,
  supplierId: z.string().default(''),
  cost: z.coerce.number().min(0, 'Costs can’t be negative.'),
  markup: z.coerce.number().min(0, 'Markups can’t be negative.').max(10000000),
  markupType: z.enum(['percent', 'amount']).default('percent'),
  poId: z.string().max(40).optional(),
  productId: z.string().max(40).optional(),
  fixedMarkup: z.boolean().optional(),
  api: z.any().optional(),
  /** Free-cancellation deadline and supplier payment date: filled from a contract, editable on the line. */
  /** The agency's commission on this line, % of its selling price (paid back once the invoice is paid). */
  commissionPct: z.coerce.number().min(0).max(100).optional(),
  cancelBy: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  payBy: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  /** The contract that priced the line, and what it gave (the line itself stays editable). */
  contract: z.object({
    id: z.string().max(40), ref: z.string().max(20), version: z.coerce.number().default(1), lineId: z.string().max(40), name: z.string().max(300).default(''),
    currency: z.string().max(3).default('USD'), amount: z.coerce.number().default(0), fxRate: z.coerce.number().default(1), cost: z.coerce.number().min(0),
    breakdown: z.string().max(2000).default(''),
  }).optional(),
  vat: z.coerce.number().refine((v) => v === 0 || v === 11, 'VAT is 0% or 11%.').optional(),
}).refine((l) => l.markupType === 'amount' || l.markup <= 1000, { message: 'A percentage markup can’t be above 1000%.' });

export const bookingSchema = z.object({
  contactId: z.string().min(1, 'Choose or create a customer.'),
  tripType: z.enum(['return', 'oneway', 'service']).default('return'),
  bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Set the booking date.'),
  origin: code,
  destination: code,
  destinationName: text,
  departDate: dateOrEmpty,
  returnDate: dateOrEmpty,
  travellers: z.string().max(4000).default(''),
  tripNotes: z.string().max(8000).default(''),
  notes: z.string().max(8000).default(''),
  lines: z.array(bookingLineSchema).max(100, 'A booking can have up to 100 services.').default([]),
}).superRefine((b, ctx) => {
  if (b.tripType === 'return' && b.departDate && b.returnDate && b.returnDate < b.departDate)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['returnDate'], message: 'The return date can’t be before the departure date.' });
  b.lines.forEach((l, i) => {
    if (l.date && l.dateTo && l.dateTo < l.date)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['lines', i, 'dateTo'], message: `Service ${i + 1}${l.desc ? ` (${l.desc})` : ''} ends before it starts. Check its From and To dates.` });
  });
});

const markupMode = z.enum(['percent', 'amount']);
export const pricingSchema = z.object({
  B2C: z.coerce.number().min(0, 'Markups can’t be negative.').max(100000),
  B2B: z.coerce.number().min(0, 'Markups can’t be negative.').max(100000),
  Corporate: z.coerce.number().min(0, 'Markups can’t be negative.').max(100000),
  modes: z.object({ B2C: markupMode, B2B: markupMode, Corporate: markupMode }).default({ B2C: 'percent', B2B: 'percent', Corporate: 'percent' }),
  activeDays: z.coerce.number().int('Use whole days.').min(0, 'Use 0 or more days.').max(365, 'Up to 365 days.').default(3),
}).refine((p) => (['B2C', 'B2B', 'Corporate'] as const).every((k) => p.modes[k] === 'amount' || p[k] <= 1000), { message: 'A percentage markup can’t be above 1000%.' });

/* ---------- Invoicing, purchasing and expenses ---------- */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.');
const serviceType = z.enum(['flight', 'hotel', 'transfer', 'visa', 'package', 'insurance', 'other']);

export const taxLineSchema = z.object({
  id: z.string().min(1).max(60),
  type: serviceType,
  desc: z.string().trim().max(500).default(''),
  amount: z.coerce.number().min(0, 'Amounts can’t be negative.'),
  vat: z.coerce.number().refine((v) => v === 0 || v === 11, 'VAT must be 0% or 11%.'),
});

export const invoiceEditSchema = z.object({
  date: isoDate,
  dueDate: isoDate,
  lines: z.array(taxLineSchema).max(100),
  notes: z.string().max(4000).default(''),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Choose a currency.').default('USD'),
  rate: z.coerce.number().positive('The exchange rate must be above zero.').default(1),
});
export const creditSchema = z.object({
  date: isoDate,
  lines: z.array(taxLineSchema).min(1, 'Add at least one line.').max(100),
  reason: z.string().trim().min(2, 'Say why (for example: trip cancelled by the customer).').max(500),
  theirRef: z.string().trim().max(60).default(''),
});
export const refundSchema = z.object({
  date: isoDate,
  amount: z.coerce.number().positive('Enter an amount above zero.'),
  method: z.enum(['transfer', 'cash', 'card', 'cheque', 'wallet']).default('transfer'),
  accountId: z.string().min(1, 'Choose the account.'),
});
export const cancelSchema = z.object({ reason: z.string().trim().min(3, 'Say why it’s cancelled.').max(300) });

export const paymentSchema = z.object({
  date: isoDate,
  amount: z.coerce.number().positive('Enter an amount above zero.'),
  method: z.enum(['transfer', 'cash', 'card', 'cheque', 'wallet']).default('transfer'),
  accountId: z.string().min(1, 'Choose the account.'),
});

export const purchaseSchema = z.object({
  supplierId: z.string().min(1, 'Choose a supplier.'),
  orderDate: isoDate,
  billRef: z.string().trim().max(80).default(''),
  billDate: z.union([z.literal(''), isoDate]).default(''),
  lines: z.array(taxLineSchema).max(100),
  notes: z.string().max(4000).default(''),
});

export const expenseSchema = z.object({
  date: isoDate,
  description: z.string().trim().min(1, 'Add a description.').max(300),
  categoryId: z.string().min(1, 'Choose a category.'),
  amount: z.coerce.number().min(0, 'The amount can’t be negative.'),
  vat: z.coerce.number().refine((v) => v === 0 || v === 11, 'VAT must be 0% or 11%.'),
  paidFrom: z.string().min(1, 'Choose how it was paid.'),
  supplierId: z.string().default(''),
  reference: z.string().trim().max(80).default(''),
  notes: z.string().max(4000).default(''),
});

const idName = z.object({ id: z.string().trim().min(1).max(40), name: z.string().trim().min(1, 'Every entry needs a name.').max(80) });
export const financeSchema = z.object({
  terms: z.object({ customer: z.coerce.number().int().min(0).max(365), agency: z.coerce.number().int().min(0).max(365), corporate: z.coerce.number().int().min(0).max(365) }),
  supplierTerms: z.coerce.number().int().min(0).max(365),
  vat: z.object({ flight: z.coerce.number(), hotel: z.coerce.number(), transfer: z.coerce.number(), visa: z.coerce.number(), package: z.coerce.number(), insurance: z.coerce.number(), other: z.coerce.number() }),
  accounts: z.array(idName.extend({ type: z.enum(['bank', 'cash', 'wallet', 'gateway']) })).min(1, 'Keep at least one bank or cash account.').max(30),
  categories: z.array(idName).min(1, 'Keep at least one expense category.').max(60),
  autoPO: z.enum(['yes', 'no']),
});

/* ---------- Accounting ---------- */
export const moveLineSchema = z.object({
  id: z.string().min(1).max(60),
  account: z.string().max(10).default(''),
  partnerId: z.string().default(''),
  label: z.string().trim().max(200).default(''),
  debit: z.coerce.number().min(0, 'Amounts can’t be negative.').default(0),
  credit: z.coerce.number().min(0, 'Amounts can’t be negative.').default(0),
});
export const moveSchema = z.object({
  journal: z.string().min(1).max(20),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Set the accounting date.'),
  label: z.string().trim().max(200).default(''),
  partnerId: z.string().default(''),
  lines: z.array(moveLineSchema).max(200),
});
export const accountSchema = z.object({
  code: z.string().trim().regex(/^[1-7]\d{1,5}$/, 'Use a code of 2 to 6 digits that starts with a class from 1 to 7.'),
  name: z.string().trim().min(1, 'Name the account.').max(100),
  type: z.enum(['asset', 'receivable', 'bank', 'cash', 'liability', 'payable', 'tax', 'equity', 'income', 'expense']),
});
const accCode = z.string().regex(/^\d{2,6}$/);
export const accSettingsSchema = z.object({
  rev: z.record(accCode), cost: z.record(accCode), expense: z.record(accCode), payment: z.record(accCode),
  receivable: accCode, payable: accCode, vatOut: accCode, vatIn: accCode, openingOffset: accCode,
  currencies: z.array(z.object({ code: z.string().regex(/^[A-Z]{3}$/, 'Use 3-letter currency codes, like EUR.'), name: z.string().trim().min(1).max(40), rate: z.coerce.number().positive('Rates must be above zero.') })).min(1).max(30),
  ratesUpdated: z.string().default(''),
});

export const productSchema = z.object({
  code: z.string().trim().max(30).default(''),
  name: z.string().trim().min(1, 'Name the product.').max(120),
  type: z.enum(['flight', 'hotel', 'transfer', 'visa', 'package', 'insurance', 'other']),
  desc: z.string().trim().max(500).default(''),
  supplierId: z.string().default(''),
  cost: z.coerce.number().min(0, 'Costs can’t be negative.'),
  pricing: z.enum(['channel', 'percent', 'amount']),
  markup: z.coerce.number().min(0, 'Markups can’t be negative.').max(10000000).default(0),
  vat: z.enum(['default', '0', '11']).default('default'),
  active: z.boolean().default(true),
  notes: z.string().trim().max(2000).default(''),
}).refine((p) => p.pricing !== 'percent' || p.markup <= 1000, { message: 'A percentage markup can’t be above 1000%.' });

export const reminderSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.'),
  time: z.string().regex(/^(\d{2}:\d{2})?$/, 'Use a time like 09:30.').default(''),
  title: z.string().trim().min(1, 'Write what to remember.').max(160),
  note: z.string().trim().max(2000).default(''),
});

/* ---------- Marketing ---------- */
export const filterSchema = z.object({
  types: z.array(z.enum(['customer', 'agency', 'corporate'])).default([]),
  country: z.string().trim().max(80).default(''), city: z.string().trim().max(80).default(''), destination: z.string().trim().max(80).default(''),
  booked: z.enum(['', 'within', 'not-within']).default(''), months: z.coerce.number().int().min(1).max(120).default(12),
  minSpent: z.coerce.number().min(0).default(0), portal: z.enum(['', 'yes', 'no']).default(''),
  tags: z.array(z.string().trim().max(30)).max(20).default([]), includeIds: z.array(z.string().max(40)).max(5000).default([]), onlyPicked: z.boolean().default(false),
}).refine((f) => f.onlyPicked || f.types.length > 0, { message: 'Choose at least one type of contact.' });
export const audienceSchema = z.object({ name: z.string().trim().min(1, 'Name the audience.').max(100), desc: z.string().trim().max(300).default(''), filter: filterSchema });

export const campaignSchema = z.object({
  name: z.string().trim().min(1, 'Name the campaign.').max(120),
  subject: z.string().trim().max(150).default(''),
  preheader: z.string().trim().max(150).default(''),
  heading: z.string().trim().max(150).default(''),
  body: z.string().trim().max(20000).default(''),
  imageUrl: z.string().trim().max(500).refine((v) => !v || /^https:\/\//.test(v), 'Use an image address starting with https://').default(''),
  buttonText: z.string().trim().max(60).default(''),
  buttonUrl: z.string().trim().max(500).refine((v) => !v || /^https?:\/\//.test(v), 'Use a link starting with https://').default(''),
  audienceId: z.string().max(40).default(''),
  channel: z.enum(['email', 'whatsapp']).default('email'),
  waTemplate: z.string().max(512).default(''), waLanguage: z.string().max(20).default(''),
  waParams: z.array(z.string().max(1000)).max(10).default([]), waButton: z.string().max(300).default(''),
});

/* ---------- Rates desk ---------- */
export const connectionSchema = z.object({
  provider: z.string(), name: z.string().trim().min(1, 'Name the connection.').max(80),
  kinds: z.array(z.enum(['flight', 'hotel', 'transfer', 'insurance'])).min(1, 'Choose what it sells.'),
  mode: z.enum(['test', 'live']), supplierId: z.string().max(40).default(''), active: z.boolean().default(true),
  credentials: z.record(z.string().max(2000)).default({}),
});

