import { bookingTermsGET } from '@/lib/contractroutes';

export async function GET(req: Request) { return bookingTermsGET(req); }
