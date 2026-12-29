import { bookingContractsGET, bookingContractsPOST } from '@/lib/contractroutes';

export async function GET() { return bookingContractsGET(); }
export async function POST(req: Request) { return bookingContractsPOST(req); }
