import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SocialPostEditor } from '@/components/SocialPostEditor';
import { getPost, getSocialSettings } from '@/lib/social';

export default async function SocialPostPage({ params }: { params: Promise<{ id: string }> }) {
  const p = await getPost((await params).id);
  if (!p) notFound();
  return (
    <>
      <div className="cp"><div className="crumbs"><Link className="crumb" href="/marketing?tab=social">Social posts</Link><span className="sep">/</span><span>{(p.text || 'Post').slice(0, 40)}</span></div></div>
      <SocialPostEditor key={p.id} initial={p} settings={await getSocialSettings()} />
    </>
  );
}
