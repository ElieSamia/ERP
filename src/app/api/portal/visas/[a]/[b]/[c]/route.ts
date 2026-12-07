import { portalDELETE, portalGET, portalPATCH, portalPOST } from '@/lib/visareqroutes';

export const maxDuration = 60;
type P = { params: Promise<{ a: string, b: string, c: string }> };
const parts = async (params: P['params']) => { const p = await params; return [p.a, p.b, p.c]; };
export async function GET(req: Request, { params }: P) { return portalGET(req, await parts(params)); }
export async function POST(req: Request, { params }: P) { return portalPOST(req, await parts(params)); }
export async function PATCH(req: Request, { params }: P) { return portalPATCH(req, await parts(params)); }
export async function DELETE(req: Request, { params }: P) { return portalDELETE(req, await parts(params)); }
