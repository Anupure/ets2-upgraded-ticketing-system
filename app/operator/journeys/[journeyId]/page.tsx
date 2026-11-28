import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/src/auth";
import { getOperatorDashboard } from "@/src/operator-dashboard-service";
import { prisma } from "@/src/prisma";
import { JourneyControls } from "./journey-controls";
import { OperatorDashboardAutoRefresh } from "./operator-dashboard-auto-refresh";
import { redirectIfProfileIncomplete } from "@/src/profile-gate";

export const dynamic = "force-dynamic";

export default async function OperatorJourneyPage({ params }: { params: Promise<{ journeyId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  await redirectIfProfileIncomplete(session.user.id);
  if (session.user.role !== "OPERATOR" && session.user.role !== "ADMIN") redirect("/");

  const { journeyId } = await params;
  let dashboard;
  try {
    dashboard = await getOperatorDashboard(prisma, session.user.id, journeyId);
  } catch (error) {
    if (error instanceof Error && error.message === "Journey not found.") notFound();
    throw error;
  }

  const { journey, bus, stops, passengerCounts } = dashboard;
  const currentStop = stops.find(stop => stop.sequence === journey.currentStopSequence) ?? null;
  const nextStop = stops.find(stop => stop.sequence > (journey.currentStopSequence ?? 0)) ?? null;
  const progressStops = stops.filter(stop => ["DEPARTED", "ARRIVED", "BOARDING_OPEN"].includes(stop.status)).length;
  const progress = stops.length ? Math.round((progressStops / stops.length) * 100) : 0;
  const pendingTotal = passengerCounts.pendingBoardings + passengerCounts.pendingDisembarkations;

  return (
    <main className="site-shell">
      <header className="topbar"><Link className="brand" href="/">ROGUE<span>RPM</span></Link><nav className="top-actions" aria-label="Operator navigation"><Link href={`/journeys/${journey.id}`}>Passenger view</Link><Link href="/operator/journeys/new">Create journey</Link><Link href="/operator">All journeys</Link></nav></header>
      <section className="content-section operator-section operator-control-room">
        <OperatorDashboardAutoRefresh />
        <div className="control-room-heading">
          <div><p className="eyebrow">OPERATOR CONTROL ROOM · JOURNEY #{journey.journeyNumber}</p><h1>{journey.name}</h1><p className="muted">{journey.status.replaceAll("_", " ")} · {bus.name} · Fare {journey.ticketPrice} RPM</p></div>
          <span className={`control-room-status ${journey.status === "COMPLETED" ? "is-complete" : "is-live"}`}>{journey.status.replaceAll("_", " ")}</span>
        </div>

        <div className="control-room-stats" aria-label="Live journey statistics">
          <article className="control-stat"><span>Passengers / tickets</span><strong>{passengerCounts.totalTickets}</strong></article>
          <article className="control-stat"><span>Currently onboard</span><strong>{passengerCounts.currentLegOccupiedSeats}</strong></article>
          <article className="control-stat"><span>Seats available · {passengerCounts.seatAvailabilityScope === "current-leg" ? "current leg" : "tightest leg"}</span><strong>{passengerCounts.availableSeats}<small> / {bus.bookableSeats}</small></strong></article>
          <article className={`control-stat ${pendingTotal > 0 ? "has-pending" : ""}`}><span>Passenger actions pending</span><strong>{pendingTotal}</strong><small>{passengerCounts.pendingBoardings} board · {passengerCounts.pendingDisembarkations} disembark</small></article>
        </div>

        <div className="control-room-grid">
          <section className="control-panel route-overview">
            <div className="control-panel-heading"><div><p className="eyebrow">ROUTE PROGRESS</p><h2>Journey overview</h2></div><strong className="route-progress-value">{progress}%</strong></div>
            <div className="route-progress-track"><span style={{ width: `${progress}%` }} /></div>
            <div className="current-next-grid">
              <div><small>CURRENT STOP</small><strong>{currentStop?.name ?? "Not started"}</strong><span>{currentStop ? currentStop.status.replaceAll("_", " ") : "Awaiting first stop"}</span></div>
              <div><small>NEXT STOP</small><strong>{nextStop?.name ?? (journey.status === "COMPLETED" ? "Journey complete" : "No further stop")}</strong><span>{nextStop ? `Stop ${nextStop.sequence} of ${stops.length}` : "—"}</span></div>
            </div>
            <ol className="control-route-list">
              {stops.map(stop => <li key={stop.id} className={`control-route-stop status-${stop.status.toLowerCase()}`}>
                <span className="control-route-marker" />
                <div><small>STOP {stop.sequence}</small><strong>{stop.name}</strong></div>
                <span className="control-route-state">{stop.status.replaceAll("_", " ")}</span>
                <Link href={`/operator/journeys/${journey.id}/stops/${stop.id}`}>Manifest</Link>
              </li>)}
            </ol>
          </section>

          <aside className="control-side-column">
            <section className="control-panel operations-panel">
              <p className="eyebrow">LIVE OPERATIONS</p><h2>Passenger resolution</h2>
              {pendingTotal > 0 ? <div className="pending-warning" role="status"><strong>{pendingTotal} action{pendingTotal === 1 ? "" : "s"} need attention</strong><span>{passengerCounts.pendingBoardings} passenger{passengerCounts.pendingBoardings === 1 ? "" : "s"} to board · {passengerCounts.pendingDisembarkations} to disembark</span></div> : <p className="operations-clear">No pending passenger actions at the current stop.</p>}
              {currentStop ? <Link className="button button-secondary button-full" href={`/operator/journeys/${journey.id}/stops/${currentStop.id}`}>Open current stop manifest</Link> : <p className="muted">The manifest will be available when the first stop is reached.</p>}
            </section>
            <section className="control-panel journey-action-panel">
              <p className="eyebrow">JOURNEY ACTIONS</p>
              <JourneyControls journeyId={journey.id} status={journey.status} stops={stops.map(stop => ({ id: stop.id, name: stop.name, sequence: stop.sequence, status: stop.status }))} canComplete={passengerCounts.byStatus.CONFIRMED + passengerCounts.byStatus.CHECKED_IN + passengerCounts.byStatus.BOARDED === 0} />
            </section>
          </aside>
        </div>
        <p className="operator-live-note">Live data refreshes every 5 seconds while this page is visible.</p>
      </section>
    </main>
  );
}
