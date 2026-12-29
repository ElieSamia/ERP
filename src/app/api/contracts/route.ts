import { contractsGET, contractsPOST } from '@/lib/contractroutes';

export async function GET(req: Request) { return contractsGET(req, []); }
export async function POST(req: Request) { return contractsPOST(req, []); }
