import Link from "next/link";
import { auth, signOut } from "@/src/auth";
import { prisma } from "@/src/prisma";
import { WalletBadge } from "@/app/wallet-badge";
import { redirectIfProfileIncomplete } from "@/src/profile-gate";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [session, journey] = await Promise.all([
    auth(),
    prisma.journey.findFirst({
      where: { status: { in: ["BOOKING_OPEN", "BOARDING", "IN_PROGRESS", "PAUSED"] } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, journeyNumber: true, name: true, description: true, status: true,
        ticketPrice: true, currentStopSequence: true,
        stops: { orderBy: { sequence: "asc" }, select: { id: true, sequence: true, name: true, status: true } },
      },
    }),
  ]);
  await redirectIfProfileIncomplete(session?.user?.id);
  const [wallet, passengerProfile] = await Promise.all([
    session?.user?.id ? prisma.wallet.findUnique({ where: { userId: session.user.id }, select: { balance: true } }) : Promise.resolve(null),
    session?.user?.id ? prisma.user.findUnique({
      where: { id: session.user.id },
      select: { username: true, avatar: { select: { imageUrl: true, name: true } } },
    }) : Promise.resolve(null),
  ]);
  const isOperator = session?.user?.role === "OPERATOR" || session?.user?.role === "ADMIN";

  return (
    <main className="site-shell">
      <header className="topbar">
        <Link className="brand" href="/">ROGUE<span>RPM</span></Link>
        <nav className="top-actions" aria-label="Main navigation">
          <Link href="#active-journey">Journeys</Link>
          {isOperator ? <Link href="/operator">Operator dashboard</Link> : null}
          {session?.user ? (
            <>
              <WalletBadge initialBalance={wallet?.balance.toString() ?? null} /> 
              <Link className="profile-user-chip" href="/profile">
                {passengerProfile?.avatar?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={passengerProfile.avatar.imageUrl} alt="" />
                ) : null}
                <span>{passengerProfile?.username || session.user.name || "Passenger"}</span>
              </Link>
              <form action={async () => { "use server"; await signOut({ redirectTo: "/" }); }}>
                <button className="button button-quiet" type="submit">Sign out</button>
              </form>
            </>
          ) : <Link className="button button-primary" href="/sign-in">Sign in</Link>}
        </nav>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">EURO TRUCK SIMULATOR 2 · LIVE COMMUNITY JOURNEYS</p>
          <h1>Your seat.<br /><span>Your journey.</span></h1>
          <p className="hero-lede">Ride along with the stream. Book a seat, follow every stop and be part of the convoy.</p>
          <div className="hero-actions">
            <a className="button button-primary" href="#active-journey">Explore the journey</a>
            {session?.user ? <span className="signed-in-note">Signed in as {passengerProfile?.username || session.user.name || "Passenger"}</span> : <Link className="button button-secondary" href="/sign-in">Join the ride</Link>}
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="route-orbit orbit-one" />
          <div className="route-orbit orbit-two" />
          <div className="hero-number">42<span>SEATS</span></div>
          <div className="hero-caption">ONE COMMUNITY<br />ONE CONVOY</div>
        </div>
      </section>

      <section className="content-section" aria-labelledby="quick-access-title">
        <div className="section-heading">
          <div><p className="eyebrow">QUICK ACCESS</p><h2 id="quick-access-title">Where would you like to go?</h2></div>
        </div>
        <div className="feature-grid">
          <article className="feature-card">
            <span className="feature-index">01 · PASSENGER</span>
            <h3>Find a journey</h3>
            <p>Explore the currently active journey, choose your route segment and book a seat.</p>
            {journey ? <Link className="manifest-link" href={`/journeys/${journey.id}`}>Open active journey →</Link> : <a className="manifest-link" href="#active-journey">View journey status →</a>}
          </article>
          {isOperator ? (
            <article className="feature-card">
              <span className="feature-index">03 · OPERATOR</span>
              <h3>Control room</h3>
              <p>Manage journeys, monitor passenger operations and open stop manifests.</p>
              <Link className="manifest-link" href="/operator">Open operator dashboard →</Link>
            </article>
          ) : null}
        </div>
      </section>

      <section id="active-journey" className="content-section">
        <div className="section-heading">
          <div><p className="eyebrow">LIVE BOARD</p><h2>Active journey</h2></div>
          <span className={journey ? "status-pill status-live" : "status-pill"}>{journey ? journey.status.replaceAll("_", " ") : "NO ACTIVE JOURNEY"}</span>
        </div>
        {journey ? (
          <article className="journey-card">
            <div className="journey-card-main">
              <p className="eyebrow">JOURNEY #{journey.journeyNumber.toString()}</p>
              <h3>{journey.name}</h3>
              <p className="muted">{journey.description || "A community drive on the open road."}</p>
              <div className="stop-list" aria-label="Journey stops">
                <div className="stop-track">
                  {journey.stops.map((stop) => (
                    <div className="stop-item" key={stop.id}>
                      <span className={stop.sequence === journey.currentStopSequence ? "stop-dot stop-current" : "stop-dot"} aria-hidden="true" />
                      <span className="stop-name">{stop.name}</span>
                      <small>{stop.status.replaceAll("_", " ")}</small>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <aside className="journey-aside">
              <span className="metric-label">TICKET PRICE</span>
              <strong>{journey.ticketPrice.toString()} <small>TOKENS</small></strong>
              <p className="muted">Choose your route segment and seat when booking opens.</p>
              {session?.user ? <Link className="button button-primary button-full" href={`/journeys/${journey.id}`}>View journey</Link> : <Link className="button button-primary button-full" href="/sign-in">Sign in to book</Link>}
            </aside>
          </article>
        ) : (
          <div className="empty-state"><span className="empty-icon">⌁</span><h3>No active journey right now</h3><p>The next convoy will appear here when the operator opens ticketing.</p></div>
        )}
      </section>

      <section className="feature-grid" aria-label="How it works">
        <article className="feature-card"><span className="feature-index">01</span><h3>Pick your seat</h3><p>Choose your boarding and drop-off stops, then reserve an available seat.</p></article>
        <article className="feature-card"><span className="feature-index">02</span><h3>Join the convoy</h3><p>Check in when boarding opens. The operator confirms you are physically onboard.</p></article>
        <article className="feature-card"><span className="feature-index">03</span><h3>Ride together</h3><p>Follow the journey and enjoy the stream with the rest of the community.</p></article>
      </section>
      <footer className="footer"><span>ROGUE<span className="brand-accent">RPM</span></span><span>Built for the road. Driven by the community.</span></footer>
    </main>
  );
}
