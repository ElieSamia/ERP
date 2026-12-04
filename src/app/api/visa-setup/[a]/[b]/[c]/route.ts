import { visaDELETE, visaGET, visaPATCH, visaPOST } from '@/lib/visaroutes';

export const maxDuration = 60;
type P = { params: Promise<{ a: string, b: string, c: string }> };
const parts = async (params: P['params']) => { const p = await params; return [p.a, p.b, p.c]; };
export async function GET(req: Request, { params }: P) { return visaGET(req, await parts(params)); }
export async function POST(req: Request, { params }: P) { return visaPOST(req, await parts(params)); }
export async function PATCH(req: Request, { params }: P) { return visaPATCH(req, await parts(params)); }
export async function DELETE(req: Request, { params }: P) { return visaDELETE(req, await parts(params)); }
