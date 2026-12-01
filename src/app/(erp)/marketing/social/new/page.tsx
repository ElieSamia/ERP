import Link from 'next/link';
import { SocialPostEditor } from '@/components/SocialPostEditor';
import { getSocialSettings } from '@/lib/social';

export default async function NewSocialPost() {
  return (
    <>
      <div className="cp"><div className="crumbs"><Link className="crumb" href="/marketing?tab=social">Social posts</Link><span className="sep">/</span><span>New post</span></div></div>
      <SocialPostEditor settings={await getSocialSettings()} />
    </>
  );
}
