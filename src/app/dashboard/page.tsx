import DashboardClient from './DashboardClient';
import { resolveDataPlaneBaseUrl } from '@/lib/dataPlaneConfig';

export const dynamic = 'force-dynamic';

export default function DashboardPage() {
  const resolved = resolveDataPlaneBaseUrl();
  return (
    <DashboardClient
      dataPlaneUrl={resolved.ok ? resolved.url : ''}
      dataPlaneConfigError={resolved.ok ? null : resolved.error}
    />
  );
}
