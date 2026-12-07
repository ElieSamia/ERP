import { staffDELETE, staffGET, staffPATCH, staffPOST } from '@/lib/visareqroutes';

export const maxDuration = 60;
type P = { params: Promise<{ a: string, b: string, c: string }> };
const parts = async (params: P['params']) => { const p = await params; return [p.a, p.b, p.c]; };
export async function GET(req: Request, { params }: P) { return staffGET(req, await parts(params)); }
export async function POST(req: Request, { params }: P) { return staffPOST(req, await parts(params)); }
export async function PATCH(req: Request, { params }: P) { return staffPATCH(req, await parts(params)); }
export async function DELETE(req: Request, { params }: P) { return staffDELETE(req, await parts(params)); }
