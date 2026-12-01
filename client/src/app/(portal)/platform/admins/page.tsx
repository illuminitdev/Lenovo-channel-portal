import { redirect } from 'next/navigation';

export default function PlatformAdminsRedirectPage() {
  redirect('/platform/tenants');
}
