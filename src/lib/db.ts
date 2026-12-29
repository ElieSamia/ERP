import { MongoClient, type Db } from 'mongodb';

declare global {
  // Reused across hot reloads in development and across invocations of a warm serverless function.
  // eslint-disable-next-line no-var
  var _mongoClient: Promise<MongoClient> | undefined;
  // eslint-disable-next-line no-var
  var _mongoIndexes: Promise<void> | undefined;
}

function getClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set. Add it in Vercel, Settings, Environment Variables.');
  if (!global._mongoClient) {
    global._mongoClient = new MongoClient(uri, { appName: 'travel-erp', maxIdleTimeMS: 5000 }).connect();
  }
  return global._mongoClient;
}

/** Indexes are created once per server start, so new phases get theirs without a manual step. */
async function ensureIndexes(d: Db) {
  await Promise.all([
    d.collection('users').createIndex({ email: 1 }, { unique: true }),
    d.collection('contacts').createIndex({ name: 1 }),
    d.collection('contacts').createIndex({ type: 1 }),
    d.collection('leads').createIndex({ stage: 1 }),
    d.collection('leads').createIndex({ contactId: 1 }),
    d.collection('activity').createIndex({ model: 1, recordId: 1, at: -1 }),
    d.collection('bookings').createIndex({ ref: 1 }, { unique: true }),
    d.collection('bookings').createIndex({ contactId: 1, status: 1 }),
    d.collection('bookings').createIndex({ status: 1, createdAt: -1 }),
    d.collection('invoices').createIndex({ contactId: 1, status: 1 }),
    d.collection('invoices').createIndex({ bookingId: 1 }),
    d.collection('invoices').createIndex({ number: 1 }, { unique: true, partialFilterExpression: { number: { $type: 'string' } } }),
    d.collection('purchases').createIndex({ ref: 1 }, { unique: true }),
    d.collection('purchases').createIndex({ bookingId: 1 }),
    d.collection('purchases').createIndex({ supplierId: 1, status: 1 }),
    d.collection('expenses').createIndex({ date: -1 }),
    // Share links delete themselves once they expire.
    d.collection('shares').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    d.collection('moves').createIndex({ key: 1 }, { unique: true, partialFilterExpression: { key: { $type: 'string' } } }),
    d.collection('moves').createIndex({ status: 1, date: 1 }),
    // Rates desk: search results expire after 3 hours, provider call logs after 30 days.
    d.collection('offers').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    d.collection('ratelog').createIndex({ at: 1 }, { expireAfterSeconds: 30 * 86400 }),
    d.collection('ratelog').createIndex({ connectionId: 1, at: -1 }),
    d.collection('wamessages').createIndex({ phone: 1, at: -1 }),
    d.collection('enqlimits').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    d.collection('enqlog').createIndex({ at: 1 }, { expireAfterSeconds: 30 * 86400 }),
    d.collection('audit').createIndex({ at: 1 }, { expireAfterSeconds: 366 * 86400 }),
    d.collection('imports').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    d.collection('audit').createIndex({ kind: 1, at: -1 }),
    d.collection('enqlog').createIndex({ sourceId: 1, at: -1 }),
    d.collection('enqsources').createIndex({ keyHash: 1 }, { unique: true }),
    d.collection('leads').createIndex({ 'enquiry.sourceId': 1, 'enquiry.requestId': 1 }, { unique: true, partialFilterExpression: { 'enquiry.requestId': { $type: 'string' } } }),
    d.collection('wamessages').createIndex({ waId: 1 }, { unique: true, partialFilterExpression: { waId: { $type: 'string' } } }),
    d.collection('portalUsers').createIndex({ email: 1 }, { unique: true }),
    d.collection('portalUsers').createIndex({ contactId: 1 }),
    d.collection('portalUsers').createIndex({ inviteHash: 1 }, { sparse: true }),
    d.collection('requests').createIndex({ contactId: 1, createdAt: -1 }),
    d.collection('requests').createIndex({ status: 1, createdAt: -1 }),
    d.collection('moves').createIndex({ 'lines.account': 1, date: 1 }),
    d.collection('agreements').createIndex({ contactId: 1 }, { unique: true }),
    d.collection('contracts').createIndex({ status: 1, providerId: 1 }),
    d.collection('bookings').createIndex({ 'lines.contract.id': 1 }, { sparse: true }),
  ]);
}

export async function db(): Promise<Db> {
  const client = await getClient();
  const d = client.db(process.env.MONGODB_DB || 'travel_erp');
  if (!global._mongoIndexes) {
    global._mongoIndexes = ensureIndexes(d).catch((e) => {
      console.error('Index creation failed', e);
      global._mongoIndexes = undefined;
    });
  }
  return d;
}
