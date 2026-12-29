import { contractsDELETE, contractsGET, contractsPATCH, contractsPOST } from '@/lib/contractroutes';

export const maxDuration = 60;
type P = { params: Promise<{ a: string; b: string; c: string; d: string }> };
const parts = async (params: P['params']) => { const p = await params; return [p.a, p.b, p.c, p.d]; };
export async function GET(req: Request, { params }: P) { return contractsGET(req, await parts(params)); }
export async function POST(req: Request, { params }: P) { return contractsPOST(req, await parts(params)); }
export async function PATCH(req: Request, { params }: P) { return contractsPATCH(req, await parts(params)); }
export async function DELETE(req: Request, { params }: P) { return contractsDELETE(req, await parts(params)); }
