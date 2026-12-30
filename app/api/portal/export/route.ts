import { checkOfficer, jsonError } from '@/lib/portal/access';
import { toPacific } from '@/lib/portal/data/csv';
import { exportApplications } from '@/lib/portal/data/export';

/** CSV of the submitted applications of one cycle: `?cycle=<id>`. Officers only. */
export async function GET(request: Request): Promise<Response> {
  const { viewer, response } = await checkOfficer(request);
  if (response) return response;

  const cycleId = new URL(request.url).searchParams.get('cycle');
  if (!cycleId) return jsonError(400, 'Choose a cycle to export.');

  const day = toPacific(new Date()).slice(0, 10);
  return new Response(await exportApplications(viewer, cycleId), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="applications-${day}.csv"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
